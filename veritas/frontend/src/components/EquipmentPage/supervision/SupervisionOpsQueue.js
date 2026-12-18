import { Icon } from "@iconify/react";
import { usePersistedUiState } from "../../../utils/persistedUiState";
import { useEffect, useMemo, useRef, useState } from "react";

import { UiKitCrmListToolbar, UiKitEmptyState, UiKitScrollFadeShell } from "../../UiKit";
import { cycleSortState } from "../../Misc/SortableHeader/cycleSortState";
import SmartTooltip from "../../SmartTooltip";
import { formatPageInfo } from "../../../i18n/commonI18n";
import { interpolate } from "../../../i18n/translate";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { useCommonCopy } from "../../../hooks/useCommonCopy";
import { useDefaultPageSize } from "../../../hooks/useDefaultPageSize";
import { SUPERVISION_FAMILIES } from "./supervisionAlertRulesConfig";
import layout from "../../EnterprisesPage/EnterprisesPage.module.css";
import SupervisionAlertSparkline from "./SupervisionAlertSparkline";
import SupervisionAlertSource, { SupervisionAlertSourceGroup } from "./SupervisionAlertSource";
import { getAlertSourceCopy } from "./supervisionAlertProvenance";
import styles from "./SupervisionOpsQueue.module.css";
import { ChevronLeftIcon, ChevronRightIcon } from "../../Misc/Icons/AppIcons";
import { SkeletonBone } from "../../Misc/Skeleton/PageSkeleton";
import {
  initials,
  isMonitoringAlert,
  isProjectLink,
  primaryAction,
  runPrimaryAction,
} from "./supervisionAlertActions";
import { alertAgeMinutes, formatAge, isHandledBy } from "./supervisionViews";
import {
  buildQueueEntries,
  chunkEntries,
  clientGroupKey,
  equipmentGroupKey,
  summarizeClient,
  summarizeGroup,
} from "./supervisionAlertGroups";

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

/** Badge « client prioritaire » : le motif, la consigne au survol. */
function PriorityBadge({ priority, n2 }) {
  if (!priority) return null;
  const copy = n2?.priority || {};
  const label = priority.reason
    ? `${copy.badge || "Prioritaire"} · ${priority.reason}`
    : copy.badge || "Prioritaire";
  const hint = [
    label,
    priority.instructions ? `${copy.instructions || "Consigne"} : ${priority.instructions}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <span className={styles.priorityBadge} title={hint}>
      <Icon icon="mdi:flag-variant" width={12} height={12} aria-hidden />
      {label}
    </span>
  );
}

function displayTitle(item) {
  const raw = String(item?.title || "");
  const stripped = raw.replace(SEVERITY_TITLE_PREFIX, "").trim();
  return stripped || raw;
}

/** Lignes skeleton dessinées avec les classes réelles des cellules de la file. */
function QueueSkeletonRows({ count = 8, sourceLogoOnly = false }) {
  return Array.from({ length: count }, (_, index) => (
    <tr key={`skeleton-${index}`} className={styles.dataRow} aria-hidden>
      <td className={styles.severityCell}>
        <SkeletonBone style={{ width: "1.6rem", height: "1.6rem", borderRadius: "8px" }} />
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
            <span className={styles.alertSub}>
              <span className={styles.alertWhere}>
                <span className={styles.familyIcon}>
                  <SkeletonBone
                    style={{ width: "1.05rem", height: "1.05rem", borderRadius: "5px" }}
                  />
                </span>
                <SkeletonBone
                  style={{ width: `${[5.5, 7, 6][index % 3]}rem`, height: "0.65rem" }}
                />
              </span>
              <span className={styles.alertDetail}>
                <SkeletonBone
                  style={{
                    display: "inline-block",
                    verticalAlign: "middle",
                    width: `${[16, 12, 18, 10][index % 4]}rem`,
                    height: "0.65rem",
                  }}
                />
              </span>
            </span>
          </div>
        </div>
      </td>
      <td className={styles.sourceCell}>
        <span className={styles.sourceSkeleton}>
          <SkeletonBone style={{ width: "1.45rem", height: "1.45rem", borderRadius: "6px" }} />
          {sourceLogoOnly ? null : (
            <SkeletonBone style={{ width: `${[4.5, 3.5, 5][index % 3]}rem`, height: "0.65rem" }} />
          )}
        </span>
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

/** Même clé que le centre de supervision : un seul état d'écran par utilisateur. */
const UI_SCOPE = "supervision_center";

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
  /** Relit l'équipement de l'alerte dans Checkmk (icône sur les lignes « Données périmées »). */
  onRefresh,
  busyId = null,
  localeTag,
  copy,
  animateNewRows = false,
  toolbarActions = null,
  /** Entrées du menu ⋯ de la barre (alerte test, règles, sons…). */
  toolbarMenuItems = [],
  /** Premier chargement : vraie toolbar + en-têtes, lignes en skeleton. */
  loading = false,
  /**
   * Mode TV : pas de barre ni de pagination, gros caractères. Écran tactile : une ligne touchée
   * ouvre son volet, la colonne de droite garde le suivi (et sa pastille) ou « Créer un suivi ».
   */
  tvMode = false,
  /**
   * Une entreprise à partir de trois lignes passe sur une seule (panne de site) ; pas
   * pendant une recherche, qui vise déjà des alertes précises.
   */
  groupByClient = true,
}) {
  const columns = copy.columns || {};
  const mergeCopy = copy.merge || {};
  const common = useCommonCopy();
  const locale = useAppLocale();
  const sourceCopy = getAlertSourceCopy(locale);
  // File étroite (panneau de détail ouvert) : le logo seul, le détail est dans le panneau.
  const sourceVariant = compact && !tvMode ? "logo" : "stack";
  // Tri et page conservés par utilisateur : retour sur le centre au même endroit.
  const [sortKey, setSortKey] = usePersistedUiState(UI_SCOPE, currentUserId, "queueSortKey", null);
  const [sortDir, setSortDir] = usePersistedUiState(
    UI_SCOPE,
    currentUserId,
    "queueSortDir",
    "asc",
    (v) => v === "asc" || v === "desc",
  );
  const [currentPage, setCurrentPage] = usePersistedUiState(
    UI_SCOPE,
    currentUserId,
    "queuePage",
    1,
    (v) => Number.isInteger(v) && v >= 1,
  );
  const filtersKeyRef = useRef(null);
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
    // Par défaut : clients en période de priorité d'abord, puis la plus récente en haut
    // (les alertes fusionnées suivent leur principale).
    if (!sortKey) {
      const boost = (item) => (item.clientPriority ? 0 : 1);
      return stabilizeMergeGroups(
        [...items].sort((a, b) => boost(a) - boost(b) || whenMs(b) - whenMs(a)),
      );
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
  // Une ligne par équipement quand il a plusieurs alertes, une par entreprise quand elle en
  // remplirait plusieurs (panne de site) ; un groupe compte pour une ligne.
  const groupClients = groupByClient && !String(searchQuery || "").trim();
  const entries = useMemo(
    () => buildQueueEntries(sortedItems, { groupClients }),
    [sortedItems, groupClients],
  );
  // En mode TV, tout tient sur une page : l'écran défile seul.
  const entryPages = useMemo(
    () => chunkEntries(entries, tvMode ? Number.MAX_SAFE_INTEGER : pageSize),
    [entries, pageSize, tvMode],
  );
  const totalPages = Math.max(1, entryPages.length || 1);
  const pageEntries = useMemo(
    () => entryPages[currentPage - 1] || entryPages[0] || [],
    [entryPages, currentPage],
  );
  const pagedItems = useMemo(() => pageEntries.flatMap((entry) => entry.items), [pageEntries]);
  // Groupe d'équipement et entreprise repliée de chaque alerte de la page.
  const { groupKeyById, clientKeyById } = useMemo(() => {
    const groups = new Map();
    const clients = new Map();
    const markGroup = (entry) => {
      if (entry.kind === "group")
        entry.items.forEach((item) => groups.set(String(item.id), entry.key));
    };
    pageEntries.forEach((entry) => {
      if (entry.kind === "client") {
        entry.items.forEach((item) => clients.set(String(item.id), entry.key));
        entry.entries.forEach(markGroup);
      } else markGroup(entry);
    });
    return { groupKeyById: groups, clientKeyById: clients };
  }, [pageEntries]);
  const [expandedGroups, setExpandedGroups] = useState(() => new Set());
  const toggleGroup = (key) =>
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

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
  // Lignes à dessiner : l'entreprise repliée, puis ses équipements si elle est dépliée ;
  // l'équipement, puis ses alertes s'il est déplié (ou si l'une d'elles est ouverte dans
  // le volet). `depth` : 0 en tête de file, 1 dans une entreprise ou un équipement, 2 dans
  // un équipement d'une entreprise.
  const renderRows = useMemo(() => {
    // Une alerte qui s'en va reste à l'intérieur de son groupe le temps de s'effacer.
    const keyResolver = (byId, ownKey) => {
      const known = new Set(byId.values());
      return (item) => {
        const key = byId.get(String(item.id));
        if (key) return key;
        const own = item.__leaving ? ownKey(item) : null;
        return own && known.has(own) ? own : null;
      };
    };
    const groupOf = keyResolver(groupKeyById, equipmentGroupKey);
    const clientOf = keyResolver(clientKeyById, clientGroupKey);
    const isOpen = (key, members) =>
      expandedGroups.has(key) ||
      (selectedId != null && members.some((m) => String(m.item.id) === String(selectedId)));
    // Rassemble les membres d'une même clé au rang du premier, dans l'ordre de la file.
    const bucket = (list, keyOf) => {
      const out = [];
      const byKey = new Map();
      list.forEach((member) => {
        const key = keyOf(member.item);
        if (!key) {
          out.push({ key: null, members: [member] });
          return;
        }
        if (!byKey.has(key)) {
          const slot = { key, members: [] };
          byKey.set(key, slot);
          out.push(slot);
        }
        byKey.get(key).members.push(member);
      });
      return out;
    };
    const rows = [];
    const pushEquipment = (list, depth) => {
      bucket(list, groupOf).forEach(({ key, members }) => {
        if (!key) {
          members.forEach(({ item, index }) =>
            rows.push({ kind: "item", item, index, depth, inGroup: false, inClient: depth > 0 }),
          );
          return;
        }
        const open = isOpen(key, members);
        rows.push({ kind: "group", key, items: members.map((m) => m.item), open, depth });
        if (!open) return;
        members.forEach(({ item, index }) =>
          rows.push({ kind: "item", item, index, depth: depth + 1, inGroup: true }),
        );
      });
    };
    const all = displayRows.map((item, index) => ({ item, index }));
    // En tête de file : une entreprise repliée, ou un équipement (une entreprise rassemble
    // toujours toutes les alertes de ses équipements).
    const topKey = (item) => {
      const client = clientOf(item);
      if (client) return `c|${client}`;
      const group = groupOf(item);
      return group ? `g|${group}` : null;
    };
    bucket(all, topKey).forEach(({ key, members }) => {
      if (!key || key.startsWith("g|")) {
        pushEquipment(members, 0);
        return;
      }
      const clientKey = key.slice(2);
      const open = isOpen(clientKey, members);
      rows.push({ kind: "client", key: clientKey, items: members.map((m) => m.item), open });
      if (open) pushEquipment(members, 1);
    });
    return rows;
  }, [displayRows, groupKeyById, clientKeyById, expandedGroups, selectedId]);
  useEffect(() => {
    // Premier rendu : on garde la page retrouvée ; ensuite, tout changement de filtre y revient.
    const key = JSON.stringify([searchQuery, severityFilter, view, sortKey, sortDir, pageSize]);
    const previous = filtersKeyRef.current;
    filtersKeyRef.current = key;
    if (previous == null || previous === key) return;
    setCurrentPage(1);
  }, [searchQuery, severityFilter, view, sortKey, sortDir, pageSize, setCurrentPage]);
  useEffect(() => {
    // File pas encore chargée : la page retrouvée attend les lignes avant d'être bornée.
    if (loading) return;
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [loading, currentPage, totalPages, setCurrentPage]);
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
  const groupCopy = n2.group || {};

  /** Intervenant d'une ligne repliée : le seul, « N intervenants » ou personne. */
  const renderGroupOwnerCell = (summary) => {
    const owner = summary.owners.length === 1 ? summary.owners[0] : null;
    return (
      <td className={styles.ownerCell}>
        {owner ? (
          <span className={styles.owner}>
            <span
              className={`${styles.ownerAvatar} ${owner.mine ? styles.ownerAvatarMe : ""}`}
              aria-hidden
            >
              {initials(owner.name)}
            </span>
            <span className={styles.ownerName}>{owner.mine ? n2.me : owner.name}</span>
          </span>
        ) : summary.owners.length > 1 ? (
          <span className={styles.ownerName}>
            {interpolate(groupCopy.owners || "{count} intervenants", {
              count: String(summary.owners.length),
            })}
          </span>
        ) : (
          <span className={styles.ownerNone}>—</span>
        )}
      </td>
    );
  };

  /** Chevron qui déplie ou replie une ligne de groupe. */
  const renderGroupToggleCell = (row, toggleLabel, name) => (
    <td className={styles.actionsCol} onClick={(e) => e.stopPropagation()}>
      <div className={styles.rowActions}>
        <SmartTooltip content={toggleLabel}>
          <button
            type="button"
            className={`${styles.iconAction} ${styles.groupToggle}`}
            aria-expanded={row.open}
            aria-label={`${toggleLabel} · ${name}`}
            onClick={() => toggleGroup(row.key)}
          >
            <Icon icon="mdi:chevron-down" aria-hidden />
          </button>
        </SmartTooltip>
      </div>
    </td>
  );

  /** Ligne d'un équipement à plusieurs alertes : un clic la déplie. */
  const renderGroupRow = (row, renderIndex) => {
    const summary = summarizeGroup(row.items, {
      isMine: (item) => isHandledBy(item, currentUserId),
    });
    const lead = summary.lead;
    if (!lead) return null;
    const worst = summary.worst || lead;
    const deviceName = resolveDeviceName(lead) || lead.title;
    const familyMeta = resolveFamilyMeta(lead);
    const canOpenDevice = Boolean(
      lead.equipment || lead.equipmentId || lead.alertState?.equipmentId,
    );
    const live = row.items.filter((item) => !item.__leaving && !item.isMergeChild);
    const titles = [...new Set(live.map((item) => displayTitle(item)))];
    const oldestAge = Math.max(0, ...live.map((item) => alertAgeMinutes(item, nowMs) || 0));
    const severityLabel =
      n2.severity?.[worst.severity] || copy.severityLabels?.[worst.severity] || "";
    const entering = !row.open && row.items.some((item) => enteringIds.has(item.id));
    const countLabel = interpolate(groupCopy.count || "{count} alertes", {
      count: String(summary.count),
    });
    const toggleLabel = row.open ? groupCopy.collapse || "Replier" : groupCopy.expand || "Déplier";
    // Dans une entreprise dépliée : l'entreprise et sa priorité sont déjà sur sa ligne.
    const nested = row.depth > 0;
    return (
      <tr
        key={`group:${row.key}`}
        style={{ "--row-i": Math.min(renderIndex, 14) }}
        className={`${styles.dataRow} ${styles.dataRowFade} ${styles.dataRowClickable} ${styles.groupRow} ${nested ? styles.rowInGroup : ""} ${row.open ? styles.groupRowOpen : ""} ${entering ? styles.rowEnter : ""}`.trim()}
        onClick={() => toggleGroup(row.key)}
        aria-expanded={row.open}
      >
        <td className={styles.severityCell}>
          <span
            className={`${styles.sevTile} ${toneClass(worst.tone, worst.severity)}`}
            title={severityLabel || undefined}
            role="img"
            aria-label={severityLabel || undefined}
          >
            <Icon icon={alertRowIcon(worst)} aria-hidden />
          </span>
        </td>
        <td className={styles.alertCell}>
          <div className={styles.alertBody}>
            <div className={styles.alertBodyMain}>
              <span className={styles.rowTitleRow}>
                {canOpenDevice && onOpenItem ? (
                  <button
                    type="button"
                    className={`${styles.deviceLink} ${styles.groupDevice}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenItem?.(lead);
                    }}
                    onAuxClick={(e) => {
                      if (e.button !== 1) return;
                      e.preventDefault();
                      e.stopPropagation();
                      onOpenItem?.(lead, { background: true });
                    }}
                  >
                    {deviceName}
                  </button>
                ) : (
                  <span className={styles.rowTitle}>{deviceName}</span>
                )}
                <span className={styles.groupCount}>{countLabel}</span>
                {nested ? null : (
                  <PriorityBadge
                    priority={row.items.find((item) => item.clientPriority)?.clientPriority}
                    n2={n2}
                  />
                )}
              </span>
              <span className={styles.alertSub}>
                <span
                  className={`${styles.alertWhere} ${nested ? styles.alertWhereIconOnly : ""}`.trim()}
                >
                  <span className={styles.familyIcon} aria-hidden>
                    <Icon icon={familyMeta?.icon || alertRowIcon(lead)} />
                  </span>
                  {nested ? null : lead.clientName && lead.clientId && onOpenClient ? (
                    <button
                      type="button"
                      className={`${styles.deviceLink} ${styles.clientLink}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenClient(lead);
                      }}
                      onAuxClick={(e) => {
                        if (e.button !== 1) return;
                        e.preventDefault();
                        e.stopPropagation();
                        onOpenClient(lead, { background: true });
                      }}
                    >
                      {lead.clientName}
                    </button>
                  ) : lead.clientName ? (
                    <span className={styles.alertClient}>{lead.clientName}</span>
                  ) : null}
                </span>
                <span className={styles.alertDetail} title={titles.join(" · ")}>
                  {titles.join(" · ")}
                </span>
              </span>
            </div>
          </div>
        </td>
        <td className={styles.sourceCell}>
          <SupervisionAlertSourceGroup
            alerts={live}
            size={tvMode ? "lg" : undefined}
            variant={sourceVariant}
          />
        </td>
        <td className={styles.trendCell} />
        <td className={styles.whenCell}>
          <time>{formatAge(oldestAge, n2.age)}</time>
        </td>
        {renderGroupOwnerCell(summary)}
        {renderGroupToggleCell(row, toggleLabel, deviceName)}
      </tr>
    );
  };

  /**
   * Entreprise repliée (au moins trois lignes) : une seule ligne, la cause probable de la
   * panne en évidence ; un clic la déplie sur ses équipements.
   */
  const renderClientRow = (row, renderIndex) => {
    const summary = summarizeClient(row.items, {
      isMine: (item) => isHandledBy(item, currentUserId),
    });
    const lead = summary.lead;
    if (!lead) return null;
    const worst = summary.worst || lead;
    const live = row.items.filter((item) => !item.__leaving && !item.isMergeChild);
    const clientName = lead.clientName || groupCopy.unknownClient || "—";
    const titles = [...new Set(live.map((item) => displayTitle(item)))];
    const oldestAge = Math.max(0, ...live.map((item) => alertAgeMinutes(item, nowMs) || 0));
    const severityLabel =
      n2.severity?.[worst.severity] || copy.severityLabels?.[worst.severity] || "";
    const entering = !row.open && row.items.some((item) => enteringIds.has(item.id));
    const countLabel =
      summary.devices >= 2
        ? interpolate(groupCopy.clientCount || "{devices} équipements · {count} alertes", {
            devices: String(summary.devices),
            count: String(summary.count),
          })
        : interpolate(groupCopy.count || "{count} alertes", { count: String(summary.count) });
    const toggleLabel = row.open
      ? groupCopy.collapse || "Replier"
      : groupCopy.expandClient || groupCopy.expand || "Déplier";
    const cause = summary.cause;
    const causeName = cause ? resolveDeviceName(cause) || displayTitle(cause) : null;
    const causeFamily = cause ? resolveFamilyMeta(cause) : null;
    const canOpenCause = Boolean(
      cause && (cause.equipment || cause.equipmentId || cause.alertState?.equipmentId),
    );
    const unreachableLabel =
      summary.unreachable > 0
        ? interpolate(
            summary.unreachable > 1
              ? groupCopy.unreachableMany || "{count} injoignables"
              : groupCopy.unreachableOne || "{count} injoignable",
            { count: String(summary.unreachable) },
          )
        : null;
    // Sans cause désignée, les hôtes tombés restent signalés : « 3 hors ligne · 2 injoignables ».
    const outageLabel =
      !cause && summary.down + summary.unreachable >= 2
        ? [
            summary.down > 0
              ? interpolate(groupCopy.downCount || "{count} hors ligne", {
                  count: String(summary.down),
                })
              : null,
            unreachableLabel,
          ]
            .filter(Boolean)
            .join(" · ")
        : null;
    const openClient = (e, options) => {
      e.stopPropagation();
      onOpenClient?.(lead, options);
    };
    return (
      <tr
        key={`client:${row.key}`}
        style={{ "--row-i": Math.min(renderIndex, 14) }}
        className={`${styles.dataRow} ${styles.dataRowFade} ${styles.dataRowClickable} ${styles.groupRow} ${styles.clientRow} ${row.open ? styles.groupRowOpen : ""} ${entering ? styles.rowEnter : ""}`.trim()}
        onClick={() => toggleGroup(row.key)}
        aria-expanded={row.open}
      >
        <td className={styles.severityCell}>
          <span
            className={`${styles.sevTile} ${toneClass(worst.tone, worst.severity)}`}
            title={severityLabel || undefined}
            role="img"
            aria-label={severityLabel || undefined}
          >
            <Icon icon="mdi:office-building-outline" aria-hidden />
          </span>
        </td>
        <td className={styles.alertCell}>
          <div className={styles.alertBody}>
            <div className={styles.alertBodyMain}>
              <span className={styles.rowTitleRow}>
                {lead.clientId && onOpenClient ? (
                  <button
                    type="button"
                    className={`${styles.deviceLink} ${styles.groupDevice}`}
                    onClick={(e) => openClient(e)}
                    onAuxClick={(e) => {
                      if (e.button !== 1) return;
                      e.preventDefault();
                      openClient(e, { background: true });
                    }}
                  >
                    {clientName}
                  </button>
                ) : (
                  <span className={`${styles.rowTitle} ${styles.groupDevice}`}>{clientName}</span>
                )}
                <span className={styles.groupCount}>{countLabel}</span>
                <PriorityBadge
                  priority={row.items.find((item) => item.clientPriority)?.clientPriority}
                  n2={n2}
                />
              </span>
              <span className={styles.alertSub}>
                {cause ? (
                  <span className={`${styles.alertWhere} ${styles.clientCause}`}>
                    <span className={styles.familyIcon} aria-hidden>
                      <Icon icon={causeFamily?.icon || "mdi:lan-disconnect"} />
                    </span>
                    <span className={styles.clientCauseLabel}>
                      {groupCopy.cause || "Cause probable :"}
                    </span>
                    {canOpenCause && onOpenItem ? (
                      <button
                        type="button"
                        className={styles.deviceLink}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenItem?.(cause);
                        }}
                        onAuxClick={(e) => {
                          if (e.button !== 1) return;
                          e.preventDefault();
                          e.stopPropagation();
                          onOpenItem?.(cause, { background: true });
                        }}
                      >
                        {causeName}
                      </button>
                    ) : (
                      <span className={styles.deviceName}>{causeName}</span>
                    )}
                    <span className={styles.clientCauseState}>
                      {[groupCopy.offline || "hors ligne", unreachableLabel]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                ) : outageLabel ? (
                  <span className={`${styles.alertWhere} ${styles.clientCause}`}>
                    <span className={styles.familyIcon} aria-hidden>
                      <Icon icon="mdi:lan-disconnect" />
                    </span>
                    <span className={styles.clientCauseState}>{outageLabel}</span>
                  </span>
                ) : null}
                <span className={styles.alertDetail} title={titles.join(" · ")}>
                  {titles.join(" · ")}
                </span>
              </span>
            </div>
          </div>
        </td>
        <td className={styles.sourceCell}>
          <SupervisionAlertSourceGroup
            alerts={live}
            size={tvMode ? "lg" : undefined}
            variant={sourceVariant}
          />
        </td>
        <td className={styles.trendCell} />
        <td className={styles.whenCell}>
          <time>{formatAge(oldestAge, n2.age)}</time>
        </td>
        {renderGroupOwnerCell(summary)}
        {renderGroupToggleCell(row, toggleLabel, clientName)}
      </tr>
    );
  };

  return (
    <>
      <div
        className={`${tvMode ? "" : layout.panelCard} ${styles.root} ${tvMode ? styles.tvMode : ""}`}
        data-guide="supervision-queue"
      >
        {/*
          Une seule ligne : recherche · vues (segmentées, avec compteurs) · filtres compacts
          (sévérité, échéances, pause) · actions de la page (historique, synchro, son) · menu ⋯.
        */}
        {tvMode ? null : (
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
        )}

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
              scrollViewportRef={
                tvMode ? (el) => el?.setAttribute("data-tv-scroll", "") : undefined
              }
            >
              <table className={`${styles.table} ${compact ? styles.tableCompact : ""}`}>
                <colgroup>
                  <col className={styles.colSeverity} />
                  <col className={styles.colAlert} />
                  <col className={styles.colSource} />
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
                    {sourceVariant === "logo" ? (
                      <th className={styles.sourceHead} title={sourceCopy.column}>
                        <Icon icon="mdi:import" className={styles.sourceHeadIcon} aria-hidden />
                        <span className={layout.srOnly}>{sourceCopy.column}</span>
                      </th>
                    ) : (
                      <th className={styles.sourceHead}>{sourceCopy.column}</th>
                    )}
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
                  {loading ? <QueueSkeletonRows sourceLogoOnly={sourceVariant === "logo"} /> : null}
                  {!loading &&
                    renderRows.map((row, renderIndex) => {
                      if (row.kind === "client") return renderClientRow(row, renderIndex);
                      if (row.kind === "group") return renderGroupRow(row, renderIndex);
                      // inGroup : l'équipement est sur la ligne du groupe ; inClient :
                      // l'entreprise est sur la ligne de l'entreprise repliée.
                      const { item, index, inGroup, inClient, depth = 0 } = row;
                      const clientShown = inGroup || inClient;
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
                          style={{ "--row-i": Math.min(renderIndex, 14) }}
                          className={`${styles.dataRow} ${styles.dataRowFade} ${styles.dataRowClickable} ${depth > 0 ? styles.rowInGroup : ""} ${depth > 1 ? styles.rowInGroupDeep : ""} ${wf !== "open" ? styles.rowHandled : ""} ${enteringIds.has(item.id) ? `${styles.rowEnter}` : ""} ${item.__leaving ? styles.rowLeave : ""} ${isOpenInPanel ? styles.dataRowOpen : ""} ${isChild ? styles.rowMergeChild : ""} ${isParent ? styles.rowMergeParent : ""} ${inMergeBlock ? styles.rowMergeBlock : ""} ${mergeBlockStart ? styles.rowMergeStart : ""} ${mergeBlockEnd ? styles.rowMergeEnd : ""}`.trim()}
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
                                  {clientShown ? null : (
                                    <PriorityBadge priority={item.clientPriority} n2={n2} />
                                  )}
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
                                      title={n2.staleHint || undefined}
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
                                {/* Une seule ligne sous le titre : où (hôte · entreprise), puis le message de la sonde. */}
                                <span className={styles.alertSub}>
                                  {inGroup ? null : (
                                    <span className={styles.alertWhere}>
                                      <span
                                        className={styles.familyIcon}
                                        title={familyLabel || undefined}
                                        aria-hidden
                                      >
                                        <Icon icon={familyMeta?.icon || alertRowIcon(item)} />
                                      </span>
                                      {canOpenDevice && deviceName && onOpenItem ? (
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
                                      {clientShown ? null : item.clientName &&
                                        item.clientId &&
                                        onOpenClient ? (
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
                                          <span className={styles.alertClient}>
                                            {item.clientName}
                                          </span>
                                        </>
                                      ) : null}
                                    </span>
                                  )}
                                  {detailLine && detailLine !== item.title ? (
                                    <span
                                      className={styles.alertDetail}
                                      title={item.pluginOutput || detailLine}
                                    >
                                      {detailLine}
                                    </span>
                                  ) : null}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className={styles.sourceCell}>
                            <SupervisionAlertSource
                              alert={item}
                              size={tvMode ? "lg" : undefined}
                              variant={sourceVariant}
                            />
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
                          {/* Mode TV aussi : le suivi et sa pastille (nombre de notes) se voient
                              de loin et s'ouvrent d'un doigt. */}
                          <td className={styles.actionsCol} onClick={(e) => e.stopPropagation()}>
                            <div
                              className={styles.rowActions}
                              role="group"
                              aria-label={copy.actionsAria || "Actions"}
                            >
                              {/* Même ordre qu'à l'écran (voir .rowActions) : rafraîchir, ticket lié, suivi. */}
                              {!tvMode &&
                              !item.__leaving &&
                              onRefresh &&
                              item.stale &&
                              isMonitoringAlert(item) ? (
                                <SmartTooltip
                                  className={styles.slotRefresh}
                                  content={n2.menu?.refreshHint || n2.menu?.refresh}
                                >
                                  <button
                                    type="button"
                                    className={styles.iconAction}
                                    disabled={busy}
                                    aria-label={n2.menu?.refresh}
                                    onClick={() => onRefresh(item)}
                                  >
                                    <Icon icon={busy ? "mdi:loading" : "mdi:refresh"} aria-hidden />
                                  </button>
                                </SmartTooltip>
                              ) : null}
                              {!tvMode && !item.__leaving && linkedTicketId ? (
                                <SmartTooltip
                                  className={styles.slotTicket}
                                  content={
                                    isProjectLink(item)
                                      ? [n2.menu?.openProject, linkedTicketNumber]
                                          .filter(Boolean)
                                          .join(" · ")
                                      : linkedTicketNumber
                                        ? `${n2.menu?.openTicket || "Ticket"} #${linkedTicketNumber}`
                                        : n2.menu?.openTicket
                                  }
                                >
                                  <button
                                    type="button"
                                    className={styles.iconAction}
                                    aria-label={
                                      isProjectLink(item)
                                        ? n2.menu?.openProject
                                        : n2.menu?.openTicket
                                    }
                                    onClick={() => menuHandlers.onOpenTicket(item)}
                                  >
                                    <Icon
                                      icon={
                                        isProjectLink(item)
                                          ? "lucide:square-pen"
                                          : "mdi:ticket-outline"
                                      }
                                      aria-hidden
                                    />
                                  </button>
                                </SmartTooltip>
                              ) : null}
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
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </UiKitScrollFadeShell>
            {!tvMode && (loading || sortedItems.length > 0) ? (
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
