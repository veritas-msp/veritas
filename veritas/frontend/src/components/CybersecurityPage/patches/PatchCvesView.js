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
import { SEVERITY_TONE, affectedDevicesForCve, filterCves, sortCves } from "./patchUtils";
import { Chip, PatchPagination, dayValue, useFittedPageSize, usePaged } from "./patchTableKit";

export const MSRC_CVE_URL = "https://msrc.microsoft.com/update-guide/vulnerability/";

const FILTERS = ["all", "exploited", "critical"];

export function CveExploitChips({ copy, cve, formatDate }) {
  return (
    <span className={s.chips}>
      {cve.kev ? (
        <SmartTooltip content={fmt(copy.cves.kevDue, { date: formatDate(dayValue(cve.kevDue)) })}>
          <span>
            <Chip styles={msp} tone="bad">
              {copy.cves.kev}
            </Chip>
          </span>
        </SmartTooltip>
      ) : cve.exploited ? (
        <Chip styles={msp} tone="bad">
          {copy.cves.exploited}
        </Chip>
      ) : null}
      {cve.kevRansomware ? (
        <Chip styles={msp} tone="bad">
          {copy.cves.ransomware}
        </Chip>
      ) : null}
      {cve.publiclyDisclosed && !cve.exploited && !cve.kev ? (
        <Chip styles={msp} tone="warn">
          {copy.cves.disclosed}
        </Chip>
      ) : null}
    </span>
  );
}

export default function PatchCvesView({
  copy,
  cves,
  truncated,
  loading,
  catalogReady,
  devices,
  canAct,
  onDeploy,
  formatDate,
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState({ sortBy: "risk", sortDirection: "asc" });
  const fitRef = useRef(null);

  const rows = useMemo(
    () => sortCves(filterCves(cves, { q: search, filter }), sort.sortBy, sort.sortDirection),
    [cves, search, filter, sort],
  );
  const pageSize = useFittedPageSize(fitRef, [rows.length > 0, loading]);
  const { page, totalPages, setPage, pageRows } = usePaged(
    rows,
    pageSize,
    `${search}|${filter}|${sort.sortBy}|${sort.sortDirection}`,
  );

  const handleSort = (column) =>
    setSort((prev) =>
      cycleSortState({
        column,
        sortBy: prev.sortBy,
        sortDirection: prev.sortDirection,
        defaultSortBy: "risk",
        getFirstDirection: (c) => (c === "cve" ? "asc" : "desc"),
      }),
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

  const filterButtons = (
    <div className={msp.viewSwitch} role="group" aria-label={copy.filters.status}>
      {FILTERS.map((f) => (
        <button
          key={f}
          type="button"
          className={`${msp.viewSwitchBtn} ${filter === f ? msp.viewSwitchBtnActive : ""}`}
          aria-pressed={filter === f}
          onClick={() => setFilter(f)}
        >
          {copy.filters[f]}
        </button>
      ))}
    </div>
  );

  let emptyState = null;
  if (!loading && !catalogReady) {
    emptyState = {
      icon: "mdi:database-sync-outline",
      title: copy.empty.catalogTitle,
      text: copy.empty.catalogText,
    };
  } else if (!loading && !cves.length) {
    emptyState = {
      icon: "mdi:shield-check-outline",
      title: copy.empty.cvesTitle,
      text: copy.empty.cvesText,
    };
  } else if (!loading && !rows.length) {
    emptyState = {
      icon: "mdi:magnify",
      title: copy.empty.noResultsTitle,
      text: copy.empty.noResultsText,
    };
  }

  return (
    <div className={layout.panelCard}>
      <UiKitCrmListToolbar
        searchVariant="embedded"
        searchValue={search}
        onSearchChange={setSearch}
        onSearchClear={() => setSearch("")}
        searchPlaceholder={copy.search.cves}
        searchAriaLabel={copy.search.cves}
        clearSearchLabel={copy.search.clear}
        filters={filterButtons}
      />
      {emptyState ? (
        <div className={layout.emptyStateInCard}>
          <UiKitEmptyState
            bare
            icon={emptyState.icon}
            title={emptyState.title}
            text={emptyState.text}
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
                  <col style={{ width: "15%" }} />
                  <col style={{ width: "28%" }} />
                  <col style={{ width: "9%" }} />
                  <col style={{ width: "6%" }} />
                  <col style={{ width: "11%" }} />
                  <col style={{ width: "11%" }} />
                  <col style={{ width: "8%" }} />
                  <col style={{ width: "12%" }} />
                  {canAct ? <col style={{ width: 52 }} /> : null}
                </colgroup>
                <thead>
                  <tr>
                    {header("cve", copy.cves.colCve)}
                    <th>{copy.cves.colTitle}</th>
                    {header("severity", copy.cves.colSeverity)}
                    {header("cvss", copy.cves.colCvss)}
                    <th>{copy.cves.colExploit}</th>
                    {header("released", copy.cves.colReleased)}
                    {header("devices", copy.cves.colDevices)}
                    <th>{copy.cves.colFix}</th>
                    {canAct ? <th aria-hidden /> : null}
                  </tr>
                </thead>
                <tbody>
                  {loading && !cves.length
                    ? Array.from({ length: 6 }, (_, i) => (
                        <tr key={`sk-${i}`}>
                          <td colSpan={canAct ? 9 : 8}>
                            <span className={s.skeleton} />
                          </td>
                        </tr>
                      ))
                    : pageRows.map((cve) => (
                        <CveRow
                          key={cve.cveId}
                          copy={copy}
                          cve={cve}
                          devices={devices}
                          canAct={canAct}
                          onDeploy={onDeploy}
                          formatDate={formatDate}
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
            summary={
              truncated
                ? `${fmt(copy.counts.cves, { n: rows.length })} · ${fmt(copy.cves.truncated, { n: cves.length })}`
                : fmt(copy.counts.cves, { n: rows.length })
            }
            onPage={setPage}
          />
        </>
      )}
    </div>
  );
}

function CveRow({ copy, cve, devices, canAct, onDeploy, formatDate }) {
  const affected = useMemo(() => affectedDevicesForCve(cve, devices), [cve, devices]);
  const kbs = cve.kbs || [];
  return (
    <tr className={msp.tableRow}>
      <td>
        <a
          className={`${s.extLink} ${s.mono}`}
          href={`${MSRC_CVE_URL}${encodeURIComponent(cve.cveId)}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={fmt(copy.cves.openMsrc, { cve: cve.cveId })}
        >
          {cve.cveId}
        </a>
      </td>
      <td className={s.titleCell}>
        <div className={s.cellStack}>
          <span className={s.cellMain} title={cve.title || ""}>
            {cve.title || "—"}
          </span>
          {cve.impact ? <span className={s.cellSub}>{cve.impact}</span> : null}
        </div>
      </td>
      <td>
        {cve.severity ? (
          <Chip styles={msp} tone={SEVERITY_TONE[cve.severity] || "neutral"}>
            {copy.severity[cve.severity] || cve.severity}
          </Chip>
        ) : (
          <span className={s.cellSub}>—</span>
        )}
      </td>
      <td>
        <span className={s.num}>{cve.cvss != null ? cve.cvss.toFixed(1) : "—"}</span>
      </td>
      <td>
        <CveExploitChips copy={copy} cve={cve} formatDate={formatDate} />
      </td>
      <td>
        <span className={s.cellMain}>{cve.releasedAt ? formatDate(cve.releasedAt) : "—"}</span>
      </td>
      <td>
        <span className={s.num}>{cve.devices || affected.length}</span>
      </td>
      <td>
        <span className={`${s.cellMain} ${s.mono}`} title={kbs.join(", ")}>
          {kbs.slice(0, 2).join(", ")}
          {kbs.length > 2 ? ` +${kbs.length - 2}` : ""}
        </span>
      </td>
      {canAct ? (
        <td className={s.actionsCell}>
          <SmartTooltip content={fmt(copy.cves.deployTo, { n: affected.length })}>
            <button
              type="button"
              className={s.iconAction}
              disabled={!affected.length}
              onClick={() => onDeploy(affected.map((d) => d.key))}
              aria-label={fmt(copy.cves.deployTo, { n: affected.length })}
            >
              <Icon icon="mdi:rocket-launch-outline" aria-hidden />
            </button>
          </SmartTooltip>
        </td>
      ) : null}
    </tr>
  );
}
