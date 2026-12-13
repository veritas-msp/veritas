import { Icon } from "@iconify/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { UiKitCrmListToolbar, UiKitEmptyState, UiKitScrollFadeShell } from "../UiKit";
import { cycleSortState } from "../Misc/SortableHeader/cycleSortState";
import SmartTooltip from "../SmartTooltip";
import { formatPageInfo } from "../../i18n/commonI18n";
import { interpolate } from "../../i18n/translate";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { useCommonCopy } from "../../hooks/useCommonCopy";
import { useDefaultPageSize } from "../../hooks/useDefaultPageSize";
import { SUPERVISION_FAMILIES } from "./supervisionAlertRulesConfig";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";
import SupervisionAlertSparkline from "./SupervisionAlertSparkline";
import styles from "./SupervisionOpsQueue.module.css";
import { ChevronLeftIcon, ChevronRightIcon } from "../Misc/Icons/AppIcons";
import { SkeletonBone } from "../Misc/Skeleton/PageSkeleton";
import { initials, primaryAction, runPrimaryAction } from "./supervisionAlertActions";
import { alertAgeMinutes, formatAge, isHandledBy } from "./supervisionViews";

const FAMILY_BY_KEY = new Map(SUPERVISION_FAMILIES.map((f) => [f.key, f]));

/** Durées des animations de la file (en phase avec SupervisionOpsQueue.module.css). */
const ROW_ENTER_MS = 4200;
const ROW_LEAVE_MS = 650;

/** Clés `copy.coverage.families` (i18n) pour les familles du centre. */
const FAMILY_COVERAGE_KEY = {
  ordinateurs: "Ordinateurs",
  servers: "Serveurs",
  stockage: "Stockage",
  firewall: "Firewalls",
  switch: "Switch",
  wifi: "BorneWifi",
  routeur: "Routeur",
  internet: "Internet",
  toip: "TOIP",
  alimentation: "Alimentation",
};

function toneClass(tone, severity) {
  if (tone === "bad" || severity === "critical") return styles.sevCritical;
  if (tone === "warn" || severity === "warning") return styles.sevWarning;
  return styles.sevInfo;
}

const DOMAIN_ICONS = {
  devices: "mdi:radar",
  backups: "mdi:backup-restore",
  contracts: "mdi:file-document-alert-outline",
  rmm: "mdi:laptop-off",
};

function alertRowIcon(item) {
  const domain = String(item?.domain || "").toLowerCase();
  const severity = String(item?.severity || "").toLowerCase();
  if (domain === "backups") return DOMAIN_ICONS.backups;
  if (domain === "contracts") return DOMAIN_ICONS.contracts;
  if (domain === "rmm") return DOMAIN_ICONS.rmm;
  if (severity === "critical") return "mdi:alert-octagon";
  if (severity === "warning") return "mdi:alert";
  if (severity === "info") return "mdi:information-outline";
  return DOMAIN_ICONS.devices;
}

function resolveDeviceName(item) {
  return (
    item?.equipment?.name ||
    item?.alertState?.meta?.equipmentName ||
    item?.hostName ||
    item?.alertState?.meta?.hostName ||
    null
  );
}

function resolveFamilyMeta(item) {
  const key = String(item?.family || item?.alertState?.meta?.family || "")
    .trim()
    .toLowerCase();
  if (!key) return null;
  return FAMILY_BY_KEY.get(key) || null;
}

function formatWhen(value, localeTag) {
  if (!value) return "—";
  try {
    const date = typeof value === "number" ? new Date(value) : new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleString(localeTag || undefined, {
      dateStyle: "short",
      timeStyle: "short",
    });
  } catch {
    return "—";
  }
}

function SortableHeader({ column, label, sortKey, sortDir, onSort, sortAria, labelIcon }) {
  const active = sortKey === column;
  const ariaSort = active ? (sortDir === "asc" ? "ascending" : "descending") : "none";
  return (
    <th aria-sort={ariaSort}>
      <button
        type="button"
        className={styles.sortBtn}
        onClick={() => onSort?.(column)}
        aria-label={sortAria || label}
        title={labelIcon ? label : undefined}
      >
        {labelIcon ? <Icon icon={labelIcon} aria-hidden /> : <span>{label}</span>}
        <Icon
          icon={
            active
              ? sortDir === "asc"
                ? "mdi:arrow-up"
                : "mdi:arrow-down"
              : "mdi:unfold-more-horizontal"
          }
          aria-hidden
        />
      </button>
    </th>
  );
}

function stabilizeMergeGroups(list = []) {
  const items = Array.isArray(list) ? list : [];
  if (items.length < 2) return items;
  const alertIdsInList = new Set(items.map((item) => String(item.alertId || "")).filter(Boolean));
  const childrenByParent = new Map();
  const roots = [];
  for (const item of items) {
    const parentId = String(item.parentAlertId || "").trim();
    if (parentId && alertIdsInList.has(parentId)) {
      if (!childrenByParent.has(parentId)) childrenByParent.set(parentId, []);
      childrenByParent.get(parentId).push(item);
    } else {
      roots.push(item);
    }
  }
  const out = [];
  const seen = new Set();
  for (const root of roots) {
    out.push(root);
    seen.add(root.id);
    const kids = childrenByParent.get(String(root.alertId || "")) || [];
    kids.forEach((child) => {
      out.push(child);
      seen.add(child.id);
    });
  }
  items.forEach((item) => {
    if (!seen.has(item.id)) out.push(item);
  });
  return out;
}

function chunkPreservingMergeGroups(items = [], pageSize = 25) {
  const groups = [];
  let bucket = [];
  const flush = () => {
    if (bucket.length) groups.push(bucket);
    bucket = [];
  };
  for (const item of items) {
    const continues =
      item?.isMergeChild &&
      bucket.length > 0 &&
      String(item.parentAlertId || "") === String(bucket[0]?.alertId || "");
    if (!continues && bucket.length) flush();
    bucket.push(item);
  }
  flush();

  const pages = [];
  let page = [];
  let count = 0;
  for (const group of groups) {
    if (count > 0 && count + group.length > pageSize) {
      pages.push(page);
      page = [];
      count = 0;
    }
    page.push(...group);
    count += group.length;
    if (count >= pageSize) {
      pages.push(page);
      page = [];
      count = 0;
    }
  }
  if (page.length) pages.push(page);
  return pages.length ? pages : [[]];
}

/**
 * Second line of an alert row: the monitoring message when the service name is already
 * in the title ("Warning - Memory" → "Page tables: 13.5%…"), else the service name.
 */
function alertDetailLine(item) {
  const service = String(item.serviceName || "").trim();
  const output = String(item.pluginOutput || "")
    .replace(/\((!!?|\?)\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const title = String(item.title || "").toLowerCase();
  const serviceInTitle = Boolean(service) && title.includes(service.toLowerCase());
  if (output && (!service || serviceInTitle)) return output;
  // Sans message, le nom du service déjà présent dans le titre n'apporte rien.
  if (serviceInTitle) return null;
  return service || output || null;
}

/** La sévérité est portée par l'icône : on retire « Warning - », « Critical - »… du titre. */
const SEVERITY_TITLE_PREFIX =
  /^\s*(warning|warn|critical|crit|unknown|unkn|info|avertissement|critique|inconnu)\s*[-–:]\s*/i;

function displayTitle(item) {
  const raw = String(item?.title || "");
  const stripped = raw.replace(SEVERITY_TITLE_PREFIX, "").trim();
  return stripped || raw;
}

/** Lignes skeleton dessinées avec les classes réelles des cellules de la file. */
function QueueSkeletonRows({ count = 8 }) {
  return Array.from({ length: count }, (_, index) => (
    <tr key={`skeleton-${index}`} className={styles.dataRow} aria-hidden>
      <td className={styles.severityCell}>
        <SkeletonBone style={{ width: "1.75rem", height: "1.75rem", borderRadius: "8px" }} />
      </td>
      <td className={styles.alertCell}>
        <div className={styles.alertBody}>
          <div className={styles.alertBodyMain}>
            <span className={styles.rowTitleRow}>
              <span className={styles.rowTitle}>
                <SkeletonBone
                  style={{
                    display: "inline-block",
                    verticalAlign: "middle",
                    width: `${[11, 14, 9, 12.5][index % 4]}rem`,
                    height: "0.8rem",
                  }}
                />
                {"\u200b"}
              </span>
            </span>
            <span className={styles.alertWhere}>
              <span className={styles.familyIcon}>
                <SkeletonBone
                  style={{ width: "1.05rem", height: "1.05rem", borderRadius: "5px" }}
                />
              </span>
              <SkeletonBone style={{ width: `${[5.5, 7, 6][index % 3]}rem`, height: "0.65rem" }} />
            </span>
          </div>
        </div>
      </td>
      <td className={styles.trendCell}>
        <SkeletonBone
          style={{ width: "100%", maxWidth: "7rem", height: "1.4rem", borderRadius: "6px" }}
        />
      </td>
      <td className={styles.whenCell}>
        <SkeletonBone style={{ width: "2.2rem", height: "0.7rem" }} />
      </td>
      <td>
        <SkeletonBone style={{ width: "4.5rem", height: "0.7rem" }} />
      </td>
      <td className={styles.actionsCol}>
        <div className={styles.rowActions}>
          <SkeletonBone style={{ width: "1.875rem", height: "1.875rem", borderRadius: "8px" }} />
        </div>
      </td>
    </tr>
  ));
}

export default function SupervisionOpsQueue({
  items = [],
  /** File complète (hors filtre) : une ligne n'« arrive » que si elle est nouvelle dans toute la file. */
  selectionItems = null,
  kpi = {},
  severityFilter = "all",
  view = "all",
  viewCounts = {},
  /** Filtre « Les miennes » (une seule liste sinon, les alertes à prendre en tête). */
  mineOnly = false,
  onToggleMine,
  /** Onglets du centre (Alertes · Suites · Historique), en tête de la barre. */
  leading = null,
  /** Panneau latéral ouvert : moins de place, la colonne Tendance s'efface. */
  compact = false,
  maintenanceCount = 0,
  maintenanceOpen = false,
  onToggleMaintenance,
  selectedId = null,
  onSelectItem,
  currentUserId = null,
  n2 = {},
  searchQuery = "",
  onSeverityFilter,
  onSearchChange,
  onOpenItem,
  /** Ouvre la fiche de l'entreprise de l'alerte. */
  onOpenClient,
  onOpenTicket,
  onOpenHistory,
  onAck,
  /** Ouvre la fenêtre « Suivi » de l'alerte (notes, actions). */
  onOpenFollow,
  onMaintenance,
  busyId = null,
  localeTag,
  copy,
  animateNewRows = false,
  toolbarActions = null,
  /** Entrées du menu ⋯ de la barre (alerte test, règles, sons…). */
  toolbarMenuItems = [],
  /** Premier chargement : vraie toolbar + en-têtes, lignes en skeleton. */
  loading = false,
}) {
  const columns = copy.columns || {};
  const mergeCopy = copy.merge || {};
  const common = useCommonCopy();
  const locale = useAppLocale();
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState("asc");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useDefaultPageSize();
  const knownIdsRef = useRef(new Set());
  const primedRef = useRef(false);
  const [enteringIds, setEnteringIds] = useState(() => new Set());
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const enterTimersRef = useRef(new Map());

  // Une ligne « arrive » seulement si l'alerte est nouvelle dans toute la file, pas quand
  // on change de vue ou de filtre (sinon chaque clic rejouerait l'animation).
  const universe = Array.isArray(selectionItems) && selectionItems.length ? selectionItems : items;
  useEffect(() => {
    const universeIds = (Array.isArray(universe) ? universe : [])
      .map((item) => item?.id)
      .filter(Boolean);
    if (!primedRef.current) {
      knownIdsRef.current = new Set(universeIds);
      primedRef.current = true;
      return undefined;
    }
    if (!animateNewRows) {
      knownIdsRef.current = new Set(universeIds);
      return undefined;
    }
    const fresh = universeIds.filter((id) => !knownIdsRef.current.has(id));
    knownIdsRef.current = new Set(universeIds);
    if (!fresh.length) return undefined;
    setEnteringIds((prev) => {
      const merged = new Set(prev);
      fresh.forEach((id) => merged.add(id));
      return merged;
    });
    fresh.forEach((id) => {
      const existing = enterTimersRef.current.get(id);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        setEnteringIds((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        enterTimersRef.current.delete(id);
      }, ROW_ENTER_MS);
      enterTimersRef.current.set(id, timer);
    });
    return undefined;
  }, [universe, animateNewRows]);

  useEffect(
    () => () => {
      enterTimersRef.current.forEach((timer) => clearTimeout(timer));
      enterTimersRef.current.clear();
    },
    [],
  );
  const handleSort = (column) => {
    const next = cycleSortState({
      column,
      sortBy: sortKey,
      sortDirection: sortDir,
      defaultSortBy: null,
      defaultSortDirection: "asc",
      getFirstDirection: (col) => (col === "when" ? "desc" : "asc"),
    });
    setSortKey(next.sortBy);
    setSortDir(next.sortDirection);
  };
  const sortedItems = useMemo(() => {
    const whenMs = (item) => {
      const raw =
        item.notifiedAt ||
        item.alertAt ||
        item.alertState?.meta?.checkmkAlertAt ||
        item.alertState?.createdAt;
      if (raw == null || raw === "") return 0;
      const ms = typeof raw === "number" ? raw : new Date(raw).getTime();
      return Number.isNaN(ms) ? 0 : ms;
    };
    // Par défaut : la plus récente en haut (les alertes fusionnées suivent leur principale).
    if (!sortKey) {
      return stabilizeMergeGroups([...items].sort((a, b) => whenMs(b) - whenMs(a)));
    }
    const factor = sortDir === "asc" ? 1 : -1;
    const severityRank = {
      critical: 0,
      warning: 1,
      info: 2,
    };
    const statusRank = {
      open: 0,
      acked: 1,
      linked: 2,
    };
    const text = (value) => String(value || "").toLowerCase();
    const sorted = [...items].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "alert":
          cmp = text(a.title || a.label).localeCompare(text(b.title || b.label), undefined, {
            sensitivity: "base",
          });
          break;
        case "company":
          cmp = text(a.clientName).localeCompare(text(b.clientName), undefined, {
            sensitivity: "base",
          });
          break;
        case "device":
          cmp = text(resolveDeviceName(a)).localeCompare(text(resolveDeviceName(b)), undefined, {
            sensitivity: "base",
          });
          break;
        case "domain":
          cmp = text(a.domain).localeCompare(text(b.domain), undefined, {
            sensitivity: "base",
          });
          break;
        case "severity":
          cmp = (severityRank[a.severity] ?? 9) - (severityRank[b.severity] ?? 9);
          break;
        case "status":
          cmp =
            (statusRank[a.workflowStatus || "open"] ?? 9) -
            (statusRank[b.workflowStatus || "open"] ?? 9);
          break;
        case "when":
          cmp = whenMs(a) - whenMs(b);
          break;
        default:
          cmp = 0;
      }
      return cmp * factor;
    });
    return stabilizeMergeGroups(sorted);
  }, [items, sortKey, sortDir]);
  const mergePages = useMemo(
    () => chunkPreservingMergeGroups(sortedItems, pageSize),
    [sortedItems, pageSize],
  );
  const totalPages = Math.max(1, mergePages.length || 1);
  const pagedItems = useMemo(
    () => mergePages[currentPage - 1] || mergePages[0] || [],
    [mergePages, currentPage],
  );

  // Une alerte qui disparaît de la file (retour OK, pause, résolue ailleurs) s'efface en
  // douceur à sa place au lieu de sauter. Pas pour un simple changement de vue ou de filtre.
  const [leavingRows, setLeavingRows] = useState([]);
  const prevPagedRef = useRef([]);
  useEffect(() => {
    const prev = prevPagedRef.current;
    prevPagedRef.current = pagedItems;
    if (!animateNewRows || !prev.length) return undefined;
    const inUniverse = new Set(
      (Array.isArray(universe) ? universe : []).map((item) => String(item?.id)),
    );
    const gone = prev
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item && !inUniverse.has(String(item.id)));
    if (!gone.length) return undefined;
    const at = Date.now();
    setLeavingRows((rows) => [...rows, ...gone.map((row) => ({ ...row, at }))]);
    // Minuteur hors du cycle de l'effet : une mise à jour rapprochée ne doit pas l'annuler.
    enterTimersRef.current.set(
      `leave:${at}`,
      setTimeout(() => {
        setLeavingRows((rows) => rows.filter((row) => row.at !== at));
        enterTimersRef.current.delete(`leave:${at}`);
      }, ROW_LEAVE_MS),
    );
    return undefined;
  }, [pagedItems, universe, animateNewRows]);
  const displayRows = useMemo(() => {
    if (!leavingRows.length) return pagedItems;
    const present = new Set(pagedItems.map((item) => String(item.id)));
    const out = [...pagedItems];
    leavingRows
      .filter((row) => !present.has(String(row.item.id)))
      .sort((a, b) => a.index - b.index)
      .forEach((row) => {
        out.splice(Math.min(row.index, out.length), 0, { ...row.item, __leaving: true });
      });
    return out;
  }, [pagedItems, leavingRows]);
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, severityFilter, view, sortKey, sortDir, pageSize]);
  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);
  const sortAriaFor = (label) =>
    interpolate(copy.sortBy || "Trier par {label}", {
      label,
    });
  const n2Views = n2.views || {};
  const severityChips = [
    {
      id: "critical",
      label: n2.severity?.critical || copy?.kpi?.critical || "Critical",
      count: kpi.critical || 0,
      icon: "mdi:alert-octagon",
      kpiTone: "red",
    },
    {
      id: "warning",
      label: n2.severity?.warning || copy?.kpi?.warning || "Warning",
      count: kpi.warning || 0,
      icon: "mdi:alert",
      kpiTone: "amber",
    },
  ];
  const menuHandlers = {
    onSelect: onSelectItem,
    onAck,
    onOpenFollow,
    onOpenTicket: (item) => {
      const ticketId = item.linkedTicketId || item.alertState?.linkedTicketId;
      if (!ticketId) return;
      onOpenTicket?.(item, {
        ticketId,
        ticketNumber:
          item.linkedTicketNumber ||
          item.alertState?.linkedTicketNumber ||
          item.alertState?.meta?.linkedTicketNumber ||
          null,
        kind: item.linkedTicketKind || item.alertState?.linkedTicketKind || null,
      });
    },
    onOpenDevice: (item) => onOpenItem?.(item),
    onOpenHistory,
    onMaintenance,
  };
  const emptyCopy = n2.empty?.[view] || n2.empty?.all || [copy.emptyTitle, copy.emptyText];

  return (
    <>
      <div className={`${layout.panelCard} ${styles.root}`} data-guide="supervision-queue">
        {/*
          Une seule ligne : recherche · vues (segmentées, avec compteurs) · filtres compacts
          (sévérité, échéances, pause) · actions de la page (historique, synchro, son) · menu ⋯.
        */}
        <div data-guide="supervision-filters">
          <UiKitCrmListToolbar
            className={styles.oneLineToolbar}
            leading={leading}
            searchValue={searchQuery}
            onSearchChange={(value) => onSearchChange?.(value)}
            onSearchClear={() => onSearchChange?.("")}
            searchPlaceholder={copy.searchPlaceholder}
            searchAriaLabel={copy.searchPlaceholder}
            clearSearchLabel={copy.clearSearch || "Effacer"}
            filtersAriaLabel={n2Views.aria}
            filters={
              <div className={styles.filtersRow} data-guide="supervision-kpis">
                <SmartTooltip content={n2Views.mineHint || n2Views.mine}>
                  <button
                    type="button"
                    className={`${styles.miniChip} ${mineOnly ? styles.miniChipActive : ""}`}
                    aria-pressed={mineOnly}
                    aria-label={`${n2Views.mine} (${viewCounts.mine || 0})`}
                    onClick={() => onToggleMine?.()}
                  >
                    <Icon icon="mdi:account-outline" aria-hidden />
                    <span>{n2Views.mine}</span>
                    <span>{viewCounts.mine || 0}</span>
                  </button>
                </SmartTooltip>
                <span className={styles.filtersSep} aria-hidden />
                {severityChips.map((chip) => (
                  <SmartTooltip key={chip.id} content={chip.label}>
                    <button
                      type="button"
                      className={`${styles.miniChip} ${styles[`miniChip_${chip.id}`]} ${severityFilter === chip.id ? styles.miniChipActive : ""}`}
                      aria-pressed={severityFilter === chip.id}
                      aria-label={`${chip.label} (${chip.count})`}
                      onClick={() =>
                        onSeverityFilter?.(severityFilter === chip.id ? "all" : chip.id)
                      }
                    >
                      <Icon icon={chip.icon} aria-hidden />
                      <span>{chip.count}</span>
                    </button>
                  </SmartTooltip>
                ))}
                <SmartTooltip content={n2Views.maintenance}>
                  <button
                    type="button"
                    className={`${styles.miniChip} ${maintenanceOpen ? styles.miniChipActive : ""}`}
                    aria-pressed={maintenanceOpen}
                    aria-label={`${n2Views.maintenance} (${maintenanceCount || 0})`}
                    onClick={() => onToggleMaintenance?.()}
                  >
                    <Icon icon="mdi:traffic-cone" aria-hidden />
                    <span>{maintenanceCount || 0}</span>
                  </button>
                </SmartTooltip>
              </div>
            }
            extraActions={toolbarActions}
            moreActionsLabel={n2.toolbar?.more || "Plus d'actions"}
            moreMenuItems={toolbarMenuItems}
          />
        </div>

        {!loading && items.length === 0 ? (
          <div className={styles.emptyWrap} data-guide="supervision-queue">
            <UiKitEmptyState
              bare
              className={styles.emptyStateFill}
              icon="mdi:sleep"
              title={emptyCopy[0]}
              text={emptyCopy[1]}
            />
          </div>
        ) : (
          <>
            <UiKitScrollFadeShell
              className={styles.tableWrap}
              deps={[pagedItems.length, sortKey, sortDir, view, severityFilter, searchQuery]}
            >
              <table className={`${styles.table} ${compact ? styles.tableCompact : ""}`}>
                <colgroup>
                  <col className={styles.colSeverity} />
                  <col className={styles.colAlert} />
                  <col className={styles.colTrend} />
                  <col className={styles.colWhen} />
                  <col className={styles.colOwner} />
                  <col className={styles.colActions} />
                </colgroup>
                <thead>
                  <tr>
                    <SortableHeader
                      column="severity"
                      label={n2.columns?.severity}
                      sortKey={sortKey}
                      sortDir={sortDir}
                      onSort={handleSort}
                      sortAria={sortAriaFor(n2.columns?.severity)}
                      labelIcon="mdi:alert-circle-outline"
                    />
                    <SortableHeader
                      column="alert"
                      label={n2.columns?.alert}
                      sortKey={sortKey}
                      sortDir={sortDir}
                      onSort={handleSort}
                      sortAria={sortAriaFor(n2.columns?.alert)}
                    />
                    <th className={styles.trendHead}>{n2.columns?.trend || "Trend"}</th>
                    <SortableHeader
                      column="when"
                      label={n2.columns?.since}
                      sortKey={sortKey}
                      sortDir={sortDir}
                      onSort={handleSort}
                      sortAria={sortAriaFor(n2.columns?.since)}
                    />
                    <SortableHeader
                      column="status"
                      label={n2.columns?.owner}
                      sortKey={sortKey}
                      sortDir={sortDir}
                      onSort={handleSort}
                      sortAria={sortAriaFor(n2.columns?.owner)}
                    />
                    <th className={styles.actionsCol}>
                      <span className={layout.srOnly}>{columns.actions || "Actions"}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? <QueueSkeletonRows /> : null}
                  {!loading &&
                    displayRows.map((item, index) => {
                      const wf = item.workflowStatus || "open";
                      const busy = busyId === item.id;
                      const severityLabel =
                        n2.severity?.[item.severity] || copy.severityLabels?.[item.severity] || "";
                      const whenRaw =
                        item.notifiedAt ||
                        item.alertAt ||
                        item.alertState?.meta?.checkmkAlertAt ||
                        item.alertState?.createdAt;
                      const age = formatAge(alertAgeMinutes(item, nowMs), n2.age);
                      const ownerName = item.handledByName || item.alertState?.ackedByName || null;
                      const ownerIsMe = isHandledBy(item, currentUserId);
                      const deviceName = resolveDeviceName(item);
                      const familyMeta = resolveFamilyMeta(item);
                      const coverageKey = familyMeta ? FAMILY_COVERAGE_KEY[familyMeta.key] : null;
                      const familyLabel =
                        (coverageKey && copy.coverage?.families?.[coverageKey]) ||
                        familyMeta?.label ||
                        null;
                      const detailLine = alertDetailLine(item);
                      const linkedTicketId =
                        item.linkedTicketId || item.alertState?.linkedTicketId || null;
                      const linkedTicketNumber =
                        item.linkedTicketNumber ||
                        item.alertState?.linkedTicketNumber ||
                        item.alertState?.meta?.linkedTicketNumber ||
                        null;
                      const canOpenDevice = Boolean(
                        item.equipment || item.equipmentId || item.alertState?.equipmentId,
                      );
                      const isChild = Boolean(item.isMergeChild);
                      const isParent = Boolean(item.isMergeParent) || Number(item.childCount) > 0;
                      const nextItem = displayRows[index + 1];
                      const nextIsOwnChild = Boolean(
                        nextItem?.isMergeChild &&
                        String(nextItem.parentAlertId || "") === String(item.alertId || ""),
                      );
                      const childContinues = Boolean(
                        isChild &&
                        nextItem?.isMergeChild &&
                        String(nextItem.parentAlertId || "") === String(item.parentAlertId || ""),
                      );
                      const prevItem = displayRows[index - 1];
                      const continuesFromPrev = Boolean(
                        isChild &&
                        prevItem &&
                        ((!prevItem.isMergeChild &&
                          String(prevItem.alertId || "") === String(item.parentAlertId || "")) ||
                          (prevItem.isMergeChild &&
                            String(prevItem.parentAlertId || "") ===
                              String(item.parentAlertId || ""))),
                      );
                      const showParentRail = isParent && nextIsOwnChild;
                      const showChildRail = isChild;
                      const inMergeBlock = showParentRail || showChildRail;
                      const mergeBlockStart =
                        showParentRail || (showChildRail && !continuesFromPrev);
                      const mergeBlockEnd = showChildRail && !childContinues;
                      const primary = primaryAction(item, n2, { canTake: Boolean(onAck) });
                      const isOpenInPanel =
                        selectedId != null && String(selectedId) === String(item.id);
                      const runPrimary = () =>
                        runPrimaryAction(primary, item, {
                          onAck,
                          onOpenFollow,
                          onSelect: onSelectItem,
                        });
                      return (
                        <tr
                          key={item.id}
                          style={{ "--row-i": Math.min(index, 14) }}
                          className={`${styles.dataRow} ${styles.dataRowFade} ${styles.dataRowClickable} ${wf !== "open" ? styles.rowHandled : ""} ${enteringIds.has(item.id) ? `${styles.rowEnter}` : ""} ${item.__leaving ? styles.rowLeave : ""} ${isOpenInPanel ? styles.dataRowOpen : ""} ${isChild ? styles.rowMergeChild : ""} ${isParent ? styles.rowMergeParent : ""} ${inMergeBlock ? styles.rowMergeBlock : ""} ${mergeBlockStart ? styles.rowMergeStart : ""} ${mergeBlockEnd ? styles.rowMergeEnd : ""}`.trim()}
                          onClick={
                            item.__leaving || item.isTest ? undefined : () => onSelectItem?.(item)
                          }
                          aria-hidden={item.__leaving || undefined}
                          aria-selected={isOpenInPanel}
                        >
                          <td className={styles.severityCell}>
                            <span
                              className={`${styles.sevTile} ${toneClass(item.tone, item.severity)}`}
                              title={severityLabel || undefined}
                              role="img"
                              aria-label={severityLabel || undefined}
                            >
                              <Icon icon={alertRowIcon(item)} aria-hidden />
                            </span>
                          </td>
                          <td className={styles.alertCell}>
                            <div
                              className={`${styles.alertBody} ${isChild ? styles.alertBodyChild : ""}`.trim()}
                            >
                              {showChildRail || showParentRail ? (
                                <span
                                  className={`${styles.branch} ${showChildRail ? styles.branchChild : styles.branchParent} ${showChildRail && !childContinues ? styles.branchLast : ""}`.trim()}
                                  aria-hidden
                                />
                              ) : null}
                              <div className={styles.alertBodyMain}>
                                <span className={styles.rowTitleRow}>
                                  <span className={styles.rowTitle} title={item.title || undefined}>
                                    {displayTitle(item)}
                                  </span>
                                  {item.isTest ? (
                                    <span className={styles.testBadge}>
                                      {n2.testAlert?.badge || "TEST"}
                                    </span>
                                  ) : null}
                                  {isParent ? (
                                    <span
                                      className={styles.mergeBadge}
                                      title={mergeCopy.parentBadgeHint || ""}
                                    >
                                      <Icon
                                        icon="mdi:source-branch"
                                        width={12}
                                        height={12}
                                        aria-hidden
                                      />
                                      {interpolate(n2.merged || "+{count}", {
                                        count: String(item.childCount || 0),
                                      })}
                                    </span>
                                  ) : null}
                                  {isChild ? (
                                    <span
                                      className={styles.mergeChildBadge}
                                      title={item.parentTitle || ""}
                                    >
                                      {n2.mergedChild}
                                    </span>
                                  ) : null}
                                  {item.recoveringSince ? (
                                    <span
                                      className={`${styles.freshBadge} ${styles.recoveringBadge}`}
                                      title={n2.recoveringHint || ""}
                                    >
                                      <Icon
                                        icon="mdi:timer-sand"
                                        width={12}
                                        height={12}
                                        aria-hidden
                                      />
                                      {n2.recovering || "En observation"}
                                    </span>
                                  ) : null}
                                  {item.occurrences > 1 ? (
                                    <span
                                      className={styles.mergeChildBadge}
                                      title={interpolate(n2.occurrencesHint || "{count}", {
                                        count: String(item.occurrences),
                                      })}
                                    >
                                      ×{item.occurrences}
                                    </span>
                                  ) : null}
                                  {item.stale && item.domain !== "contracts" ? (
                                    <span
                                      className={`${styles.freshBadge} ${styles.freshBadgeStale}`}
                                    >
                                      {n2.stale}
                                    </span>
                                  ) : null}
                                  {item.muted ? (
                                    <span className={styles.muteBadge}>
                                      {item.muteStatus === "disabled"
                                        ? copy.mute?.disabledBadge
                                        : item.muteStatus === "client_suspended"
                                          ? copy.mute?.client
                                          : copy.mute?.muted}
                                    </span>
                                  ) : null}
                                </span>
                                {detailLine && detailLine !== item.title ? (
                                  <span
                                    className={styles.alertDetail}
                                    title={item.pluginOutput || detailLine}
                                  >
                                    {detailLine}
                                  </span>
                                ) : null}
                                <span className={styles.alertWhere}>
                                  <span
                                    className={styles.familyIcon}
                                    title={familyLabel || undefined}
                                    aria-hidden
                                  >
                                    <Icon icon={familyMeta?.icon || alertRowIcon(item)} />
                                  </span>
                                  {canOpenDevice && deviceName ? (
                                    <button
                                      type="button"
                                      className={styles.deviceLink}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenItem?.(item);
                                      }}
                                      onAuxClick={(e) => {
                                        if (e.button !== 1) return;
                                        e.preventDefault();
                                        e.stopPropagation();
                                        onOpenItem?.(item, { background: true });
                                      }}
                                    >
                                      {deviceName}
                                    </button>
                                  ) : deviceName ? (
                                    <span className={styles.deviceName}>{deviceName}</span>
                                  ) : null}
                                  {item.clientName && item.clientId && onOpenClient ? (
                                    <>
                                      <span className={styles.whereSep} aria-hidden>
                                        ·
                                      </span>
                                      <button
                                        type="button"
                                        className={`${styles.deviceLink} ${styles.clientLink}`}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onOpenClient(item);
                                        }}
                                        onAuxClick={(e) => {
                                          if (e.button !== 1) return;
                                          e.preventDefault();
                                          e.stopPropagation();
                                          onOpenClient(item, { background: true });
                                        }}
                                      >
                                        {item.clientName}
                                      </button>
                                    </>
                                  ) : item.clientName ? (
                                    <>
                                      <span className={styles.whereSep} aria-hidden>
                                        ·
                                      </span>
                                      <span className={styles.alertClient}>{item.clientName}</span>
                                    </>
                                  ) : null}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className={styles.trendCell}>
                            {!isChild &&
                            ((item.hostName && item.serviceName) ||
                              /^pve:\d+:[^:]+:storage-/.test(String(item.queueItemId || ""))) ? (
                              <SupervisionAlertSparkline
                                hostName={item.hostName}
                                serviceName={item.serviceName}
                                queueItemId={item.queueItemId}
                                label={item.serviceName}
                                fallback={<span className={styles.trendNone}>—</span>}
                              />
                            ) : isChild ? null : (
                              <span className={styles.trendNone}>—</span>
                            )}
                          </td>
                          <td className={styles.whenCell}>
                            <time
                              dateTime={whenRaw || undefined}
                              title={interpolate(n2.sinceTitle || "{date}", {
                                date: formatWhen(whenRaw, localeTag),
                              })}
                            >
                              {age}
                            </time>
                          </td>
                          <td className={styles.ownerCell}>
                            {ownerName ? (
                              <span className={styles.owner}>
                                <span
                                  className={`${styles.ownerAvatar} ${ownerIsMe ? styles.ownerAvatarMe : ""}`}
                                  aria-hidden
                                >
                                  {initials(ownerName)}
                                </span>
                                <span className={styles.ownerName}>
                                  {ownerIsMe ? n2.me : ownerName}
                                </span>
                              </span>
                            ) : (
                              <span className={styles.ownerNone}>—</span>
                            )}
                          </td>
                          <td className={styles.actionsCol} onClick={(e) => e.stopPropagation()}>
                            <div
                              className={styles.rowActions}
                              role="group"
                              aria-label={copy.actionsAria || "Actions"}
                            >
                              {item.__leaving || isChild ? null : item.intervention ? (
                                // Suivi en cours : il remplace le bouton « Créer un suivi ».
                                <SmartTooltip
                                  content={
                                    item.intervention.lastEntry ||
                                    interpolate(n2.followOpen || "#{number}", {
                                      number: String(item.intervention.number ?? ""),
                                    })
                                  }
                                >
                                  <button
                                    type="button"
                                    className={`${styles.iconAction} ${styles.followBadgeBtn} ${item.intervention.status === "waiting" ? styles.followWaiting : ""}`}
                                    aria-label={interpolate(n2.followCountAria || "{count}", {
                                      count: String(item.intervention.entryCount || 0),
                                    })}
                                    onClick={() => onOpenFollow?.(item)}
                                  >
                                    <Icon icon="mdi:clipboard-text-outline" aria-hidden />
                                    {item.intervention.entryCount > 0 ? (
                                      <span className={styles.followBadge}>
                                        {item.intervention.entryCount > 99
                                          ? "99+"
                                          : item.intervention.entryCount}
                                      </span>
                                    ) : null}
                                  </button>
                                </SmartTooltip>
                              ) : primary?.kind === "take" ? (
                                <SmartTooltip content={primary.label}>
                                  <button
                                    type="button"
                                    className={`${styles.iconAction} ${styles.iconActionTake}`}
                                    disabled={busy}
                                    aria-label={primary.label}
                                    onClick={runPrimary}
                                  >
                                    <Icon icon={busy ? "mdi:loading" : primary.icon} aria-hidden />
                                  </button>
                                </SmartTooltip>
                              ) : null}
                              {!item.__leaving && linkedTicketId ? (
                                <SmartTooltip
                                  content={
                                    linkedTicketNumber
                                      ? `${n2.menu?.openTicket || "Ticket"} #${linkedTicketNumber}`
                                      : n2.menu?.openTicket
                                  }
                                >
                                  <button
                                    type="button"
                                    className={styles.iconAction}
                                    aria-label={n2.menu?.openTicket}
                                    onClick={() => menuHandlers.onOpenTicket(item)}
                                  >
                                    <Icon icon="mdi:ticket-outline" aria-hidden />
                                  </button>
                                </SmartTooltip>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </UiKitScrollFadeShell>
            {loading || sortedItems.length > 0 ? (
              <div className={`${layout.pagination} ${styles.paginationBar}`}>
                <div className={layout.paginationLeft}>
                  <span className={layout.paginationLabel}>{common.perPage}</span>
                  <select
                    className={layout.paginationSelect}
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                  >
                    <option value={10}>10</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>
                <div className={layout.paginationRight}>
                  <SmartTooltip content={common.prevPage}>
                    <button
                      type="button"
                      className={layout.pageBtn}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      disabled={loading || currentPage <= 1}
                      aria-label={common.prevPage}
                    >
                      <ChevronLeftIcon />
                    </button>
                  </SmartTooltip>
                  <span className={layout.paginationInfo}>
                    {loading ? "—" : formatPageInfo(locale, currentPage, totalPages)}
                  </span>
                  <SmartTooltip content={common.nextPage}>
                    <button
                      type="button"
                      className={layout.pageBtn}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      disabled={loading || currentPage >= totalPages}
                      aria-label={common.nextPage}
                    >
                      <ChevronRightIcon />
                    </button>
                  </SmartTooltip>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
