import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { fetchPortalContractModules } from "../../api/portal/clientPortalTickets";
import { FALLBACK_CONTRACT_MODULES } from "../../constants/contractModules";
import { getClientPortalCopy } from "./clientPortalI18n";
import { usePortalDashboard, mapPortalComputers } from "./usePortalDashboard";
import { buildContractOptionsGroups } from "./clientPortalContract";
import {
  PortalBadge,
  PortalFacts,
  PortalPage,
  PortalSection,
  PortalState,
  portalKitStyles as kit,
} from "./kit/PortalKit";
import styles from "./ClientContractPage.module.css";

/** Catalogue des options lu via le portail (l'API de configuration est réservée à l'équipe). */
function usePortalContractModules() {
  const [modules, setModules] = useState(FALLBACK_CONTRACT_MODULES);
  useEffect(() => {
    const controller = new AbortController();
    fetchPortalContractModules({ signal: controller.signal })
      .then((data) => {
        if (Array.isArray(data?.modules) && data.modules.length) setModules(data.modules);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return modules;
}

function OptionChips({ items, active, t }) {
  return (
    <ul className={styles.optionList}>
      {items.map((item) => (
        <li
          key={item.key}
          className={`${styles.optionChip} ${active ? styles.optionChipActive : styles.optionChipInactive}`}
          title={active ? t.optionActive : t.optionInactive}
        >
          <Icon icon={item.icon} className={styles.optionChipIcon} aria-hidden />
          <span className={styles.optionChipLabel}>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}

export default function ClientContractPage() {
  const { dashboard: data, loading, error } = usePortalDashboard();
  const contractModules = usePortalContractModules();
  const locale = useAppLocale();
  const copy = useMemo(() => getClientPortalCopy(locale), [locale]);
  const t = copy.contract;
  const lc = copy.layout;

  const optionGroups = useMemo(() => {
    if (!data) return [];
    return buildContractOptionsGroups(
      { ...data, mappedComputers: mapPortalComputers(data) },
      copy,
      contractModules,
    );
  }, [data, copy, contractModules]);

  const header = { icon: "mdi:file-document-outline", title: t.pageTitle };

  if (loading && !data) {
    return (
      <PortalPage {...header}>
        <PortalState kind="loading" text={copy.common.loading} />
      </PortalPage>
    );
  }
  if (error && !data) {
    return (
      <PortalPage {...header}>
        <PortalState kind="error" title={lc.loadError} />
      </PortalPage>
    );
  }
  if (!data) return null;

  const { client, contrat, commercial } = data;
  const hasContract = Boolean(contrat?.debut || contrat?.expiration);
  const expiresAt = contrat?.expiration ? new Date(contrat.expiration) : null;
  const daysLeft =
    expiresAt && !Number.isNaN(expiresAt.getTime())
      ? Math.ceil((expiresAt.getTime() - Date.now()) / 86400000)
      : null;

  const subscribedCount = optionGroups.reduce(
    (sum, group) => sum + group.items.filter((item) => item.subscribed).length,
    0,
  );

  return (
    <PortalPage {...header} subtitle={client?.name || undefined}>
      <div className={kit.gridMain}>
        <PortalSection title={t.contractPanelTitle} icon="mdi:information-outline">
          {hasContract ? (
            <PortalFacts
              columns={2}
              rows={[
                {
                  key: "status",
                  label: lc.contractStatus,
                  value: (
                    <PortalBadge tone={contrat?.suspendu ? "danger" : "success"}>
                      {contrat?.suspendu ? lc.contractSuspended : lc.contractActive}
                    </PortalBadge>
                  ),
                },
                {
                  key: "company",
                  label: copy.dashboard.companyName,
                  value: client?.name || "—",
                },
                {
                  key: "start",
                  label: lc.contractStart,
                  value: contrat?.debut ? copy.formatPortalDate(contrat.debut) : "—",
                },
                {
                  key: "end",
                  label: lc.contractExpiration,
                  value: contrat?.expiration ? (
                    <span className={kit.iconLabel}>
                      {copy.formatPortalDate(contrat.expiration)}
                      {daysLeft != null && daysLeft <= 90 ? (
                        <PortalBadge tone={daysLeft < 0 ? "danger" : "warn"}>
                          {daysLeft < 0 ? t.expired : t.expiresSoon}
                        </PortalBadge>
                      ) : null}
                    </span>
                  ) : (
                    "—"
                  ),
                },
              ]}
            />
          ) : (
            <PortalState kind="empty" icon="mdi:file-hidden" text={t.noContract} />
          )}
        </PortalSection>

        <PortalSection title={t.referentPanelTitle} icon="mdi:account-tie-outline">
          {commercial?.name || commercial?.email ? (
            <PortalFacts
              columns={1}
              rows={[
                { key: "name", label: lc.referentName, value: commercial.name || "—" },
                {
                  key: "email",
                  label: lc.referentEmail,
                  value: commercial.email ? (
                    <a href={`mailto:${commercial.email}`} className={kit.tableLink}>
                      {commercial.email}
                    </a>
                  ) : (
                    "—"
                  ),
                },
              ]}
            />
          ) : (
            <PortalState kind="empty" icon="mdi:account-question-outline" text={t.noReferent} />
          )}
        </PortalSection>
      </div>

      <PortalSection
        title={t.optionsTitle}
        icon="mdi:puzzle-check-outline"
        meta={<span className={kit.toolbarMeta}>{subscribedCount}</span>}
      >
        <div className={styles.optionGroups}>
          {optionGroups.map((group) => {
            const active = group.items.filter((item) => item.subscribed);
            const inactive = group.items.filter((item) => !item.subscribed);
            if (!group.items.length) return null;
            return (
              <div key={group.key} className={styles.optionGroup}>
                <h2 className={styles.optionGroupTitle}>{group.title}</h2>
                {active.length ? <OptionChips items={active} active t={t} /> : null}
                {inactive.length ? (
                  <div className={styles.inactiveRow}>
                    <span className={styles.inactiveLabel}>{t.optionInactive}</span>
                    <OptionChips items={inactive} active={false} t={t} />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </PortalSection>
    </PortalPage>
  );
}
