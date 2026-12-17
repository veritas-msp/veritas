import { useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { UiKitCrmListToolbar, UiKitEmptyState, UiKitScrollFadeShell } from "../../UiKit";
import SortableHeader from "../../Misc/SortableHeader/SortableHeader";
import { cycleSortState } from "../../Misc/SortableHeader/cycleSortState";
import SmartTooltip from "../../SmartTooltip";
import layout from "../../EnterprisesPage/EnterprisesPage.module.css";
import msp from "../AntivirusMspDashboard.module.css";
import s from "./Patches.module.css";
import { fmt } from "./patchesI18n";
import { DEVICE_STATUSES, STATUS_TONE, filterDevices, sortDevices } from "./patchUtils";
import { Chip, PatchPagination, useFittedPageSize, usePaged } from "./patchTableKit";

function osLabel(os) {
  const name = String(os?.name || "Windows")
    .replace(/^Microsoft\s+/i, "")
    .replace(
      /\s+(Professionnel|Professional|Pro|Entreprise|Enterprise|Famille|Home|Education|Standard|Datacenter)\b.*$/i,
      "",
    );
  return os?.displayVersion ? `${name} ${os.displayVersion}` : name;
}

function osVersion(os) {
  if (os?.build == null) return os?.version || "—";
  return os.ubr != null ? `${os.build}.${os.ubr}` : String(os.build);
}

export default function PatchDevicesView({
  copy,
  devices,
  loading,
  canAct,
  statusFilter,
  onStatusFilter,
  selected,
  onSelectedChange,
  onOpenDevice,
  onOpenEquipment,
  formatDateTime,
}) {
  const [search, setSearch] = useState("");
  const [clientId, setClientId] = useState("");
  const [sort, setSort] = useState({ sortBy: "exposure", sortDirection: "asc" });
  const fitRef = useRef(null);

  const clients = useMemo(() => {
    const map = new Map();
    for (const d of devices)
      if (d.clientId != null) map.set(String(d.clientId), d.clientName || "—");
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [devices]);

  const rows = useMemo(
    () =>
      sortDevices(
        filterDevices(devices, { q: search, clientId, status: statusFilter }),
        sort.sortBy,
        sort.sortDirection,
      ),
    [devices, search, clientId, statusFilter, sort],
  );
  const pageSize = useFittedPageSize(fitRef, [rows.length > 0, loading]);
  const { page, totalPages, setPage, pageRows } = usePaged(
    rows,
    pageSize,
    `${search}|${clientId}|${statusFilter}|${sort.sortBy}|${sort.sortDirection}`,
  );

  const handleSort = (column) =>
    setSort((prev) =>
      cycleSortState({
        column,
        sortBy: prev.sortBy,
        sortDirection: prev.sortDirection,
        defaultSortBy: "exposure",
        getFirstDirection: (c) => (["cves", "pending", "scan"].includes(c) ? "desc" : "asc"),
      }),
    );

  const pageKeys = pageRows.map((d) => d.key);
  const allOnPage = pageKeys.length > 0 && pageKeys.every((k) => selected.has(k));
  const togglePage = () => {
    const next = new Set(selected);
    if (allOnPage) pageKeys.forEach((k) => next.delete(k));
    else pageKeys.forEach((k) => next.add(k));
    onSelectedChange(next);
  };
  const toggleOne = (key) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onSelectedChange(next);
  };

  const filters = (
    <div className={s.toolbarFilters}>
      {clients.length > 1 ? (
        <select
          className={s.select}
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          aria-label={copy.devices.colCompany}
        >
          <option value="">{copy.filters.allCompanies}</option>
          {clients.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      ) : null}
      <select
        className={s.select}
        value={statusFilter || ""}
        onChange={(e) => onStatusFilter(e.target.value || null)}
        aria-label={copy.filters.status}
      >
        <option value="">{copy.filters.allStatuses}</option>
        {DEVICE_STATUSES.map((st) => (
          <option key={st} value={st}>
            {copy.status[st]}
          </option>
        ))}
        <option value="exploited">{copy.kpis.exploited}</option>
      </select>
    </div>
  );

  const header = (column, label) => (
    <SortableHeader
      buttonClassName={msp.thBtn}
      column={column}
      label={label}
      sortBy={sort.sortBy}
      sortDirection={sort.sortDirection}
      onSort={handleSort}
    />
  );

  const empty = !loading && rows.length === 0;
  return (
    <div className={layout.panelCard}>
      <UiKitCrmListToolbar
        searchVariant="embedded"
        searchValue={search}
        onSearchChange={setSearch}
        onSearchClear={() => setSearch("")}
        searchPlaceholder={copy.search.devices}
        searchAriaLabel={copy.search.devices}
        clearSearchLabel={copy.search.clear}
        filters={filters}
      />
      {empty ? (
        <div className={layout.emptyStateInCard}>
          <UiKitEmptyState
            bare
            icon={devices.length ? "mdi:magnify" : "mdi:microsoft-windows"}
            title={devices.length ? copy.empty.noResultsTitle : copy.empty.devicesTitle}
            text={devices.length ? copy.empty.noResultsText : copy.empty.devicesText}
          />
        </div>
      ) : (
        <>
          <div className={s.fitBox} ref={fitRef}>
            <UiKitScrollFadeShell
              className={`${layout.dataTableWrap} ${msp.tableScroll}`}
              deps={[pageRows.length, page]}
            >
              <table className={`${msp.table} ${s.fitTable}`} aria-busy={loading || undefined}>
                <colgroup>
                  {canAct ? <col style={{ width: 42 }} /> : null}
                  <col style={{ width: "22%" }} />
                  <col style={{ width: "14%" }} />
                  <col style={{ width: "11%" }} />
                  <col style={{ width: "14%" }} />
                  <col style={{ width: "13%" }} />
                  <col style={{ width: "11%" }} />
                  <col style={{ width: "15%" }} />
                  <col style={{ width: 52 }} />
                </colgroup>
                <thead>
                  <tr>
                    {canAct ? (
                      <th className={msp.checkboxCell}>
                        <input
                          type="checkbox"
                          className={msp.rowCheckbox}
                          checked={allOnPage}
                          onChange={togglePage}
                          aria-label={copy.devices.selectAll}
                        />
                      </th>
                    ) : null}
                    {header("name", copy.devices.colDevice)}
                    {header("client", copy.devices.colCompany)}
                    <th>{copy.devices.colStatus}</th>
                    {header("cves", copy.devices.colCves)}
                    <th>{copy.devices.colFix}</th>
                    {header("pending", copy.devices.colPending)}
                    {header("scan", copy.devices.colScan)}
                    <th aria-hidden />
                  </tr>
                </thead>
                <tbody>
                  {loading && !devices.length
                    ? Array.from({ length: 6 }, (_, i) => (
                        <tr key={`sk-${i}`}>
                          <td colSpan={canAct ? 9 : 8}>
                            <span className={s.skeleton} />
                          </td>
                        </tr>
                      ))
                    : pageRows.map((d) => (
                        <DeviceRow
                          key={d.key}
                          copy={copy}
                          device={d}
                          canAct={canAct}
                          selected={selected.has(d.key)}
                          onToggle={() => toggleOne(d.key)}
                          onOpen={() => onOpenDevice(d)}
                          onOpenEquipment={() => onOpenEquipment(d)}
                          formatDateTime={formatDateTime}
                        />
                      ))}
                </tbody>
              </table>
            </UiKitScrollFadeShell>
          </div>
          <PatchPagination
            copy={copy}
            page={page}
            totalPages={totalPages}
            summary={fmt(copy.counts.devices, { n: rows.length })}
            onPage={setPage}
          />
        </>
      )}
    </div>
  );
}

function DeviceRow({
  copy,
  device: d,
  canAct,
  selected,
  onToggle,
  onOpen,
  onOpenEquipment,
  formatDateTime,
}) {
  const ex = d.exposure || {};
  const status = ex.status || "unknown";
  const reason = ex.reason ? copy.reasons[ex.reason] : null;
  const pendingSecurity = d.pending?.security || 0;
  const pendingTotal = d.pending?.total || 0;
  const showFix = status === "vulnerable" && ex.latestKb;
  return (
    <tr
      className={`${msp.tableRow} ${s.rowClickable} ${selected ? msp.selectedRow : ""}`}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      tabIndex={0}
      aria-label={`${copy.devices.showCves} — ${d.name}`}
    >
      {canAct ? (
        <td className={msp.checkboxCell} onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            className={msp.rowCheckbox}
            checked={selected}
            onChange={onToggle}
            aria-label={fmt(copy.devices.selectRow, { name: d.name })}
          />
        </td>
      ) : null}
      <td>
        <div className={s.cellStack}>
          <span className={s.cellMain} title={d.name}>
            {d.name}
          </span>
          <span className={s.cellSub} title={osLabel(d.os)}>
            {[
              d.family === "serveurs" ? copy.devices.server : d.os?.displayVersion || osLabel(d.os),
              osVersion(d.os),
              d.online ? null : copy.devices.offline,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
      </td>
      <td>
        <span className={s.cellMain} title={d.clientName || ""}>
          {d.clientName || "—"}
        </span>
      </td>
      <td>
        {reason ? (
          <SmartTooltip content={reason}>
            <span>
              <Chip styles={msp} tone={STATUS_TONE[status]}>
                {copy.status[status]}
              </Chip>
            </span>
          </SmartTooltip>
        ) : (
          <Chip styles={msp} tone={STATUS_TONE[status]}>
            {copy.status[status]}
          </Chip>
        )}
      </td>
      <td>
        {ex.cves > 0 ? (
          <div className={s.cellStack}>
            <span className={`${s.cellMain} ${s.num}`}>{ex.cves}</span>
            <span className={s.cellSub}>
              {ex.exploited > 0 ? (
                <span className={s.textBad}>
                  {fmt(copy.devices.exploited, { n: ex.exploited })}
                </span>
              ) : null}
              {ex.exploited > 0 && ex.critical > 0 ? " · " : null}
              {ex.critical > 0 ? (
                <span className={s.textWarn}>{fmt(copy.devices.critical, { n: ex.critical })}</span>
              ) : null}
            </span>
          </div>
        ) : (
          <span className={s.cellSub}>{status === "ok" ? "0" : "—"}</span>
        )}
      </td>
      <td>
        {showFix ? (
          <div className={s.cellStack}>
            <span className={`${s.cellMain} ${s.mono}`}>{ex.latestKb}</span>
            <span className={`${s.cellSub} ${s.mono}`}>
              {fmt(copy.devices.upTo, { version: `${d.os.build}.${ex.latestUbr}` })}
            </span>
          </div>
        ) : (
          <span className={s.cellSub}>—</span>
        )}
      </td>
      <td>
        <div className={s.cellStack}>
          <span className={s.cellMain}>
            {pendingTotal > 0
              ? fmt(copy.devices.pending, { security: pendingSecurity, total: pendingTotal })
              : copy.devices.noPending}
          </span>
          {d.rebootRequired ? (
            <span className={s.cellSub}>{copy.deployments.rebootRequired}</span>
          ) : null}
        </div>
      </td>
      <td>
        <div className={s.cellStack}>
          <span className={s.cellMain}>
            {d.scan?.lastScanAt ? formatDateTime(d.scan.lastScanAt) : copy.devices.never}
          </span>
          {d.scan?.lastScanAt && !d.scan.fresh ? (
            <span className={s.cellSub}>{copy.devices.staleScan}</span>
          ) : null}
        </div>
      </td>
      <td className={s.actionsCell} onClick={(e) => e.stopPropagation()}>
        <SmartTooltip content={copy.devices.openDevice}>
          <button
            type="button"
            className={s.iconAction}
            onClick={onOpenEquipment}
            aria-label={`${copy.devices.openDevice} — ${d.name}`}
          >
            <Icon icon="mdi:open-in-new" aria-hidden />
          </button>
        </SmartTooltip>
      </td>
    </tr>
  );
}
