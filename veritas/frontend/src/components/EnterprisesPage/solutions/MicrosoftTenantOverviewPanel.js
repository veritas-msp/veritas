import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import ActivityStatusSegmented from "../../shared/ActivityStatusSegmented/ActivityStatusSegmented";
import { formatMicrosoftTenantSummary } from "./microsoftTenantSolutionUtils";
import {
  buildMicrosoftTenantLicenseRows,
  buildMicrosoftTenantReport,
  buildMicrosoftTenantSecurityStats,
  buildMicrosoftTenantUserRows,
  fetchMicrosoftTenantSnapshot,
  fetchStoredMicrosoftTenantMfaDetails,
  getSnapshotMfaDetails,
} from "./microsoftTenantOverviewData";
import {
  KpiCard,
  StatsDashboardBody,
  StatsSection,
  statsDashboardStyles as dashStyles,
} from "../stats/StatsDashboardWidgets";
import CyberBrickItemsTable from "./CyberBrickItemsTable";
import formStyles from "../EnterpriseFormModal.module.css";
import styles from "./AntivirusOverviewModal.module.css";
import mapStyles from "../impactMap/InfrastructureMap.module.css";

function formatDate(value) {
  if (!value) return "-";
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString("fr-FR");
  } catch {
    return String(value);
  }
}

export function MicrosoftTenantOverviewPanel({
  active = true,
  client,
  tenantItem,
  embed = false,
  headerSlot = null,
  onSynced,
  toolbar = null,
  onExportDataChange = null,
}) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [directoryView, setDirectoryView] = useState("licenses");
  /** Filtre posé par les KPI MFA : null, "admin" ou "nonAdmin". */
  const [mfaFilter, setMfaFilter] = useState(null);
  const [lastUpdate, setLastUpdate] = useState(null);
  const abortRef = useRef(null);
  const requestIdRef = useRef(0);
  const clientId = client?.id;
  const tenantId = tenantItem?.tenantId || null;
  const credentialId = tenantItem?.id || null;

  const loadDashboard = useCallback(async () => {
    if (!clientId) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const result = await fetchMicrosoftTenantSnapshot(clientId, {
        tenantId,
        credentialId,
        signal: controller.signal,
      });
      if (controller.signal.aborted || requestId !== requestIdRef.current) return;
      setSnapshot(result.snapshot);
      setLastUpdate(result.lastUpdate);
    } catch (err) {
      if (
        err?.name === "AbortError" ||
        controller.signal.aborted ||
        requestId !== requestIdRef.current
      )
        return;
      setLoadError(err.message || "Erreur de chargement");
      setSnapshot(null);
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [clientId, tenantId, credentialId]);

  useEffect(() => {
    if (!active || !clientId) return undefined;
    loadDashboard();
    return () => {
      abortRef.current?.abort();
    };
  }, [active, clientId, tenantId, credentialId, loadDashboard]);

  useEffect(() => {
    setDirectoryView("licenses");
    setMfaFilter(null);
  }, [tenantId, credentialId]);

  const summary = useMemo(
    () => formatMicrosoftTenantSummary(tenantItem, client),
    [tenantItem, client],
  );

  const snapshotMfa = useMemo(() => getSnapshotMfaDetails(snapshot), [snapshot]);
  // Détail MFA par utilisateur : dans le snapshot s'il y est, sinon la table MFA du client
  // (même source que la page du tenant).
  const [storedMfa, setStoredMfa] = useState([]);
  useEffect(() => {
    if (!active || !clientId || !snapshot || snapshotMfa.length) {
      setStoredMfa([]);
      return undefined;
    }
    let cancelled = false;
    fetchStoredMicrosoftTenantMfaDetails(clientId, { tenantId, credentialId })
      .then((list) => {
        if (!cancelled) setStoredMfa(list);
      })
      .catch(() => {
        if (!cancelled) setStoredMfa([]);
      });
    return () => {
      cancelled = true;
    };
  }, [active, clientId, credentialId, tenantId, snapshot, snapshotMfa]);
  const mfaDetails = snapshotMfa.length ? snapshotMfa : storedMfa;

  // Remonte les données affichées pour l'export PDF / CSV de la vue.
  const onExportDataChangeRef = useRef(onExportDataChange);
  onExportDataChangeRef.current = onExportDataChange;
  useEffect(() => {
    onExportDataChangeRef.current?.(snapshot ? { snapshot, mfaDetails, lastUpdate } : null);
  }, [snapshot, mfaDetails, lastUpdate]);
  useEffect(() => () => onExportDataChangeRef.current?.(null), []);

  const report = useMemo(
    () => buildMicrosoftTenantReport(snapshot, mfaDetails),
    [snapshot, mfaDetails],
  );

  const securityStats = useMemo(
    () => buildMicrosoftTenantSecurityStats(snapshot, mfaDetails),
    [snapshot, mfaDetails],
  );

  const allUserRows = useMemo(
    () => buildMicrosoftTenantUserRows(snapshot, mfaDetails),
    [snapshot, mfaDetails],
  );

  const userRows = useMemo(() => {
    if (!mfaFilter) return allUserRows;
    const wantAdmin = mfaFilter === "admin";
    return allUserRows.filter((row) => row._mfa.known && row._mfa.isAdmin === wantAdmin);
  }, [allUserRows, mfaFilter]);

  const toggleMfaFilter = (next) => {
    setMfaFilter((prev) => (prev === next ? null : next));
    setDirectoryView("users");
  };

  const licenseRows = useMemo(() => buildMicrosoftTenantLicenseRows(snapshot), [snapshot]);

  if (!active || !clientId) return null;

  if (loading && !snapshot) {
    return (
      <div className={styles.loadingBlock}>
        <Icon icon="mdi:loading" className={formStyles.spinning} aria-hidden />
        Chargement des données Microsoft 365…
      </div>
    );
  }

  if (loadError && !snapshot) {
    return <div className={styles.errorBox}>{loadError}</div>;
  }

  if (!snapshot || !report) {
    return (
      <div className={styles.emptyState}>
        Aucune donnée synchronisée pour ce tenant. Ouvrez le détail pour lancer une sync.
      </div>
    );
  }

  const kpis = report.kpis || {};
  const licenseLabel =
    kpis.licensesUsed != null && kpis.licensesTotal != null
      ? `${kpis.licensesUsed}/${kpis.licensesTotal}`
      : "-";
  const licensePct =
    kpis.licensesUsed != null && kpis.licensesTotal
      ? Math.round((kpis.licensesUsed / kpis.licensesTotal) * 100)
      : null;
  const scoreLabel =
    securityStats.scoreCurrent != null
      ? `${securityStats.scoreCurrent} / ${securityStats.scoreMax ?? "—"}`
      : "-";
  const scorePct =
    securityStats.scoreCurrent != null && securityStats.scoreMax
      ? Math.round((securityStats.scoreCurrent / securityStats.scoreMax) * 100)
      : null;

  const tenantIdLabel =
    summary.shortTenantId && summary.shortTenantId !== "-"
      ? summary.shortTenantId
      : tenantId
        ? `${String(tenantId).slice(0, 8)}…${String(tenantId).slice(-4)}`
        : "—";
  const tenantName = summary.label || summary.name || "Tenant Microsoft";

  const directorySwitch = (
    <ActivityStatusSegmented
      value={directoryView}
      onChange={setDirectoryView}
      ariaLabel="Annuaire du tenant"
      options={[
        {
          id: "licenses",
          label: (
            <span className={styles.paneHistoryLabel}>
              Licences
              <span className={styles.paneCount}>{licenseRows.length}</span>
            </span>
          ),
        },
        {
          id: "users",
          label: (
            <span className={styles.paneHistoryLabel}>
              Utilisateurs
              <span className={styles.paneCount}>{allUserRows.length}</span>
            </span>
          ),
        },
      ]}
    />
  );
  const placeSwitchInHeader = Boolean(embed);
  const parkedSwitch = placeSwitchInHeader && !headerSlot;

  return (
    <StatsDashboardBody>
      <div className={dashStyles.statsStack}>
        {toolbar ? <div className={mapStyles.metricsTopBarActions}>{toolbar}</div> : null}
        {headerSlot
          ? createPortal(directorySwitch, headerSlot)
          : parkedSwitch
            ? null
            : directorySwitch}
        <StatsSection
          title="Sécurité du tenant"
          subtitle={`${tenantName} · ${tenantIdLabel} · dernière sync ${formatDate(lastUpdate)}.`}
        >
          <div className={`${dashStyles.kpiGrid} ${dashStyles.kpiGrid5}`}>
            <KpiCard
              icon="mdi:account-group-outline"
              label="Utilisateurs"
              value={kpis.users ?? "—"}
              sub="Comptes Entra ID"
            />
            <KpiCard
              icon="mdi:license"
              label="Licences"
              value={licenseLabel}
              sub={licensePct != null ? `${licensePct} % utilisées` : "Consommation"}
              tone={
                licensePct == null
                  ? "neutral"
                  : licensePct >= 95
                    ? "bad"
                    : licensePct >= 80
                      ? "warn"
                      : "good"
              }
            />
            <KpiCard
              icon="mdi:shield-check-outline"
              label="Secure Score"
              value={scoreLabel}
              sub={scorePct != null ? `${scorePct} % obtenus` : "Microsoft Secure Score"}
              tone={
                scorePct == null
                  ? "neutral"
                  : scorePct < 40
                    ? "bad"
                    : scorePct < 60
                      ? "warn"
                      : "good"
              }
            />
            <KpiCard
              icon="mdi:shield-account"
              label="MFA admin"
              onClick={() => toggleMfaFilter("admin")}
              active={mfaFilter === "admin"}
              title={
                mfaFilter === "admin"
                  ? "Retirer le filtre"
                  : "Afficher les administrateurs dans la table"
              }
              value={securityStats.mfaAdminPct != null ? `${securityStats.mfaAdminPct} %` : "—"}
              sub={
                securityStats.adminsTotal
                  ? `${securityStats.adminsWithMfa} / ${securityStats.adminsTotal} admins`
                  : "Utilisateurs admin"
              }
              tone={
                securityStats.mfaAdminPct == null
                  ? "neutral"
                  : securityStats.mfaAdminPct < 50
                    ? "bad"
                    : securityStats.mfaAdminPct < 80
                      ? "warn"
                      : "good"
              }
            />
            <KpiCard
              icon="mdi:account-key-outline"
              label="MFA non admin"
              onClick={() => toggleMfaFilter("nonAdmin")}
              active={mfaFilter === "nonAdmin"}
              title={
                mfaFilter === "nonAdmin"
                  ? "Retirer le filtre"
                  : "Afficher les utilisateurs non admin dans la table"
              }
              value={
                securityStats.mfaNonAdminPct != null ? `${securityStats.mfaNonAdminPct} %` : "—"
              }
              sub={
                securityStats.nonAdminTotal
                  ? `${securityStats.nonAdminWithMfa} / ${securityStats.nonAdminTotal} utilisateurs`
                  : "Utilisateurs non admin"
              }
              tone={
                securityStats.mfaNonAdminPct == null
                  ? "neutral"
                  : securityStats.mfaNonAdminPct < 50
                    ? "bad"
                    : securityStats.mfaNonAdminPct < 80
                      ? "warn"
                      : "good"
              }
            />
          </div>
        </StatsSection>

        <section
          className={mapStyles.tenantTablePane}
          aria-label={directoryView === "licenses" ? "Licences" : "Utilisateurs"}
        >
          <div
            key={directoryView}
            className={`${mapStyles.metricsTableHost} ${mapStyles.contentFadeUp}`}
          >
            {directoryView === "licenses" ? (
              <CyberBrickItemsTable
                brickType="Office365Licenses"
                items={licenseRows}
                emptyLabel="Aucune licence synchronisée"
                searchPlaceholder="Rechercher une licence…"
              />
            ) : (
              <>
                {mfaFilter ? (
                  <div className={mapStyles.mfaFilterBar} role="status">
                    <Icon
                      icon={
                        mfaFilter === "admin" ? "mdi:shield-account" : "mdi:account-key-outline"
                      }
                      aria-hidden
                    />
                    <span>
                      {mfaFilter === "admin" ? "Administrateurs" : "Utilisateurs non admin"} ·{" "}
                      {userRows.filter((row) => row._mfa.hasMfa).length} / {userRows.length} avec
                      MFA
                    </span>
                    <button
                      type="button"
                      className={mapStyles.mfaFilterClear}
                      onClick={() => setMfaFilter(null)}
                    >
                      <Icon icon="mdi:close" aria-hidden />
                      Retirer le filtre
                    </button>
                  </div>
                ) : null}
                <CyberBrickItemsTable
                  brickType="Office365Users"
                  items={userRows}
                  emptyLabel="Aucun utilisateur synchronisé"
                  searchPlaceholder="Rechercher un utilisateur…"
                />
              </>
            )}
          </div>
        </section>
      </div>
    </StatsDashboardBody>
  );
}

export default MicrosoftTenantOverviewPanel;
