import { Fragment, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import { fetchSupervisionAlertsHistoryPage } from "../../../api/supervision/supervisionAlerts";
import SmartTooltip from "../../SmartTooltip";
import { formatPageInfo } from "../../../i18n/commonI18n";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { useCommonCopy } from "../../../hooks/useCommonCopy";
import { useDefaultPageSize } from "../../../hooks/useDefaultPageSize";
import { buildAgentPath } from "../../../navigation/agentRoutes";
import { usePersistedUiState } from "../../../utils/persistedUiState";
import { ChevronLeftIcon, ChevronRightIcon } from "../../Misc/Icons/AppIcons";
import layout from "../../EnterprisesPage/EnterprisesPage.module.css";
import SupervisionAlertSource from "./SupervisionAlertSource";
import { getAlertSourceCopy } from "./supervisionAlertProvenance";
import SupervisionInterventionSection, { formatMinutes } from "./SupervisionInterventionSection";
import styles from "./SupervisionIntervention.module.css";

/** Colonnes du tableau d'historique, chevron compris (largeur de la ligne dépliée). */
const HISTORY_COLUMNS = 9;
/** Durée de l'ouverture / fermeture de la ligne dépliée (identique au CSS). */
const EXPAND_MS = 260;

/**
 * Un clic gauche simple navigue dans l'application ; Ctrl/Cmd/Maj + clic laissent le
 * navigateur ouvrir le lien dans un onglet du navigateur.
 */
function isPlainLeftClick(event) {
  if (event.defaultPrevented) return false;
  if (event.button !== 0) return false;
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Lien vers une fiche (périphérique, entreprise) dans une cellule cliquable, sans déplier
 * ni replier la ligne qui le contient. Comme partout dans l'application, le clic du milieu
 * ouvre la fiche dans un nouvel onglet Veritas, en arrière-plan.
 */
function CellLink({ href, onOpen, children }) {
  return (
    <a
      href={href}
      className={styles.cellLink}
      onClick={(e) => {
        e.stopPropagation();
        if (!isPlainLeftClick(e)) return;
        e.preventDefault();
        onOpen();
      }}
      onMouseDown={(e) => {
        // Sans cela, Windows lance le défilement automatique et le clic du milieu se perd.
        if (e.button === 1) e.preventDefault();
      }}
      onAuxClick={(e) => {
        e.stopPropagation();
        if (e.button !== 1) return;
        e.preventDefault();
        onOpen({ background: true });
      }}
    >
      {children}
    </a>
  );
}

/**
 * Ligne dépliée de l'historique : reste montée le temps de se refermer, pour que
 * l'ouverture comme la fermeture glissent (hauteur animée en CSS).
 */
function HistoryExpandRow({ id, open, children }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  const revealRef = useRef(null);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return undefined;
    }
    setShown(false);
    const timer = setTimeout(() => setMounted(false), prefersReducedMotion() ? 0 : EXPAND_MS);
    return () => clearTimeout(timer);
  }, [open]);
  useEffect(() => {
    if (!open || !mounted || shown) return;
    // La ligne vient d'être posée fermée : on fait calculer cette hauteur nulle au
    // navigateur avant de l'ouvrir, sinon il n'y a rien à animer.
    revealRef.current?.getBoundingClientRect();
    setShown(true);
  }, [open, mounted, shown]);
  if (!mounted) return null;
  return (
    <tr className={`${styles.expand} ${shown ? styles.expandShown : ""}`}>
      <td colSpan={HISTORY_COLUMNS}>
        <div className={styles.expandReveal} id={id} ref={revealRef}>
          <div className={styles.expandClip}>
            <div className={styles.expandBody}>{children}</div>
          </div>
        </div>
      </td>
    </tr>
  );
}

function formatDate(value, localeTag) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(localeTag || undefined, { dateStyle: "short", timeStyle: "short" });
}

function durationBetween(from, to) {
  const a = new Date(from).getTime();
  const b = new Date(to).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return "—";
  return formatMinutes((b - a) / 60000);
}

/** Ce qui s'est passé : le message de la sonde, à défaut le sous-titre de l'alerte. */
function alertDescription(alert) {
  const output = String(alert?.meta?.pluginOutput || "")
    .replace(/\((!!?|\?)\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (output) return output;
  const subtitle = String(alert?.subtitle || "").trim();
  const equipment = String(alert?.meta?.equipmentName || "").trim();
  // Le sous-titre n'est souvent que le nom de l'équipement, déjà dans sa colonne.
  if (!subtitle || subtitle === equipment || subtitle === alert?.title) return null;
  return subtitle;
}

function useDebounced(value, ms = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function Empty({ lines }) {
  const [title, text] = Array.isArray(lines) ? lines : [lines, ""];
  return (
    <div className={styles.empty}>
      <strong>{title}</strong>
      {text}
    </div>
  );
}

/** Onglet « Historique » : alertes résolues, avec leur suivi et son journal. */
export function SupervisionHistoryTab({
  copy,
  localeTag,
  currentUserId,
  refreshKey = 0,
  initialQuery = "",
  className = "",
  /** Onglets du centre, en tête de la barre. */
  leading = null,
  toolbarActions = null,
  /** Ouvre la fiche du périphérique / de l'entreprise (clic du milieu : arrière-plan). */
  onOpenDevice = null,
  onOpenClient = null,
}) {
  const h = copy.history || {};
  // Recherche, page et ligne dépliée conservées par utilisateur (même état que le centre).
  const [search, setSearch] = usePersistedUiState(
    "supervision_center",
    currentUserId,
    "historySearch",
    initialQuery,
    (v) => typeof v === "string",
  );
  const [alerts, setAlerts] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = usePersistedUiState(
    "supervision_center",
    currentUserId,
    "historyPage",
    1,
    (v) => Number.isInteger(v) && v >= 1,
  );
  const [pageSize, setPageSize] = useDefaultPageSize();
  const common = useCommonCopy();
  const locale = useAppLocale();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = usePersistedUiState(
    "supervision_center",
    currentUserId,
    "historyOpenId",
    null,
  );
  const initialQueryRef = useRef(null);
  const filtersKeyRef = useRef(null);
  const query = useDebounced(search);

  // « Historique de cette alerte » impose sa recherche ; un retour simple garde la précédente.
  useEffect(() => {
    const previous = initialQueryRef.current;
    initialQueryRef.current = initialQuery;
    if (previous == null ? !initialQuery : previous === initialQuery) return;
    setSearch(initialQuery);
  }, [initialQuery, setSearch]);
  // Nouvelle recherche ou autre taille de page : retour à la première page.
  useEffect(() => {
    const key = JSON.stringify([query, pageSize]);
    const previous = filtersKeyRef.current;
    filtersKeyRef.current = key;
    if (previous == null || previous === key) return;
    setPage(1);
  }, [query, pageSize, setPage]);

  useEffect(() => {
    const controller = new AbortController();
    const run = async () => {
      try {
        const result = await fetchSupervisionAlertsHistoryPage({
          status: "closed",
          q: query || undefined,
          limit: pageSize,
          offset: (page - 1) * pageSize,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setAlerts(result.alerts);
        setTotal(result.total);
        // La ligne dépliée reste ouverte si elle est encore sur la page.
        setOpenId((prev) => (result.alerts.some((a) => a.id === prev) ? prev : null));
        // La page a disparu (alertes supprimées entre-temps) : on revient à la dernière.
        if (!result.alerts.length && page > 1) {
          setPage(Math.max(1, Math.ceil(result.total / pageSize)));
        }
      } catch (err) {
        if (err?.name !== "AbortError") toast.error(err?.message || copy.toasts?.error);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    run();
    return () => controller.abort();
  }, [query, page, pageSize, refreshKey, copy.toasts?.error, setOpenId, setPage]);

  return (
    <div className={`${className} ${styles.board}`}>
      <div className={styles.boardToolbar}>
        {leading}
        <input
          type="search"
          className={styles.search}
          value={search}
          placeholder={h.searchPlaceholder}
          aria-label={h.searchPlaceholder}
          onChange={(e) => setSearch(e.target.value)}
        />
        {toolbarActions}
      </div>
      {loading ? null : !alerts.length ? (
        <Empty lines={h.emptyAlerts} />
      ) : (
        <div className={styles.tableScroll}>
          <table className={`${styles.table} ${styles.historyTable}`}>
            <thead>
              <tr>
                <th className={styles.toggleCol}>
                  <span className={layout.srOnly}>{h.columns?.details}</span>
                </th>
                <th>{h.columns?.alert}</th>
                <th className={styles.sourceCol}>{getAlertSourceCopy(locale).column}</th>
                <th>{h.columns?.device}</th>
                <th>{h.columns?.company}</th>
                <th>{h.columns?.opened}</th>
                <th>{h.columns?.resolved}</th>
                <th className={styles.nowrapCol}>{h.columns?.duration}</th>
                <th className={styles.nowrapCol}>{h.columns?.intervention}</th>
              </tr>
            </thead>
            <tbody>
              {alerts.map((alert, index) => {
                const isOpen = openId === alert.id;
                const it = alert.intervention;
                const deviceName = alert.meta?.equipmentName || alert.meta?.hostName || null;
                // Fermée parce que le matériel a quitté le parc : plus de fiche à ouvrir.
                const equipmentDeleted = alert.closedReason === "equipment_deleted";
                const description = alertDescription(alert);
                const detailId = `supervision-history-detail-${alert.id}`;
                const toggle = () => setOpenId(isOpen ? null : alert.id);
                return (
                  <Fragment key={alert.id}>
                    <tr
                      style={{ "--row-i": Math.min(index, 14) }}
                      className={`${styles.rowClickable} ${styles.rowFade} ${isOpen ? styles.rowOpen : ""}`}
                      onClick={toggle}
                    >
                      <td className={styles.toggleCol}>
                        <button
                          type="button"
                          className={styles.rowToggle}
                          aria-expanded={isOpen}
                          aria-controls={isOpen ? detailId : undefined}
                          aria-label={`${h.columns?.details || ""} · ${alert.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggle();
                          }}
                        >
                          <ChevronRightIcon className={styles.rowChevron} />
                        </button>
                      </td>
                      <td className={styles.alertCol}>
                        <span className={styles.cellStack}>
                          <span className={styles.cellMain}>{alert.title}</span>
                          {description ? (
                            <span className={styles.cellDescription} title={description}>
                              {description}
                            </span>
                          ) : null}
                        </span>
                      </td>
                      <td className={styles.sourceCol}>
                        <SupervisionAlertSource alert={alert} />
                      </td>
                      <td className={styles.cellLinkCol}>
                        {equipmentDeleted ? (
                          <span className={styles.cellStack}>
                            <span className={styles.cellPlain}>{deviceName || "—"}</span>
                            <span className={styles.cellSub}>{h.equipmentDeleted}</span>
                          </span>
                        ) : deviceName ? (
                          alert.equipmentId && onOpenDevice ? (
                            <CellLink
                              href={buildAgentPath("EquipmentDetail", {
                                id: alert.equipmentId,
                                clientId: alert.clientId,
                                name: deviceName,
                              })}
                              onOpen={(options) => onOpenDevice(alert, options)}
                            >
                              {deviceName}
                            </CellLink>
                          ) : (
                            <span className={styles.cellPlain}>{deviceName}</span>
                          )
                        ) : (
                          <span className={styles.cellSub}>—</span>
                        )}
                      </td>
                      <td className={styles.cellLinkCol}>
                        {alert.clientName ? (
                          alert.clientId && onOpenClient ? (
                            <CellLink
                              href={buildAgentPath("ContratDetail", { clientId: alert.clientId })}
                              onOpen={(options) => onOpenClient(alert, options)}
                            >
                              {alert.clientName}
                            </CellLink>
                          ) : (
                            <span className={styles.cellPlain}>{alert.clientName}</span>
                          )
                        ) : (
                          <span className={styles.cellSub}>—</span>
                        )}
                      </td>
                      <td>
                        {formatDate(alert.meta?.checkmkAlertAt || alert.createdAt, localeTag)}
                      </td>
                      <td>{formatDate(alert.closedAt, localeTag)}</td>
                      <td className={styles.nowrapCol}>
                        {durationBetween(
                          alert.meta?.checkmkAlertAt || alert.createdAt,
                          alert.closedAt,
                        )}
                      </td>
                      <td className={styles.nowrapCol}>
                        {it ? (
                          <span className={styles.cellStack}>
                            <span className={styles.cellMain}>
                              #{it.number}
                              {it.assigneeName ? ` · ${it.assigneeName}` : ""}
                            </span>
                            {it.minutesSpent ? (
                              <span className={styles.cellSub}>
                                {formatMinutes(it.minutesSpent)}
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          <span className={styles.cellSub}>{h.noIntervention}</span>
                        )}
                      </td>
                    </tr>
                    <HistoryExpandRow id={detailId} open={isOpen}>
                      {alert.interventionId ? (
                        <SupervisionInterventionSection
                          interventionId={alert.interventionId}
                          copy={copy}
                          localeTag={localeTag}
                          currentUserId={currentUserId}
                          inline
                        />
                      ) : alert.meta?.pluginOutput ? (
                        <pre className={styles.expandOutput}>{alert.meta.pluginOutput}</pre>
                      ) : (
                        <p className={styles.muted}>{h.noIntervention}</p>
                      )}
                    </HistoryExpandRow>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!loading && total > 0 ? (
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
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                aria-label={common.prevPage}
              >
                <ChevronLeftIcon />
              </button>
            </SmartTooltip>
            <span className={layout.paginationInfo}>
              {formatPageInfo(locale, page, totalPages)}
            </span>
            <SmartTooltip content={common.nextPage}>
              <button
                type="button"
                className={layout.pageBtn}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                aria-label={common.nextPage}
              >
                <ChevronRightIcon />
              </button>
            </SmartTooltip>
          </div>
        </div>
      ) : null}
    </div>
  );
}
