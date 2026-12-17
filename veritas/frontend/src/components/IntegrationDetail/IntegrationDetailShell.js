import { useMemo, useRef } from "react";
import { Icon } from "@iconify/react";
import { UiKitAlert } from "../UiKit";
import UiKitSlidingIndicator from "../UiKit/components/UiKitSlidingIndicator";
import { ActionButton } from "../shared/DetailActionBar/DetailActionBar";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { getIntegrationDetailCopy } from "./integrationDetailI18n";
import styles from "./integrationDetail.module.css";

export function useIntegrationCopy() {
  const locale = useAppLocale();
  return useMemo(() => getIntegrationDetailCopy(locale), [locale]);
}

function Tabs({ tabs, activeTab, onTabChange, ariaLabel }) {
  const refs = useRef([]);
  if (!tabs?.length) return null;
  const focusTab = (index) => {
    const next = (index + tabs.length) % tabs.length;
    refs.current[next]?.focus();
    onTabChange?.(tabs[next].id);
  };
  return (
    <div className={styles.tabs} role="tablist" aria-label={ariaLabel}>
      <UiKitSlidingIndicator variant="none" matchRadius={false} className={styles.tabIndicator} />
      {tabs.map((tab, index) => {
        const active = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={`${styles.tab} ${active ? styles.tabActive : ""}`}
            onClick={() => onTabChange?.(tab.id)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") {
                event.preventDefault();
                focusTab(index + 1);
              } else if (event.key === "ArrowLeft") {
                event.preventDefault();
                focusTab(index - 1);
              }
            }}
          >
            {tab.icon ? <Icon icon={tab.icon} width={16} height={16} aria-hidden /> : null}
            <span>{tab.label}</span>
            {tab.count != null ? (
              <span
                className={`${styles.tabCount} ${tab.countTone ? styles[`tabCount_${tab.countTone}`] || "" : ""}`}
              >
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Bouton d'action principal « Actualiser » avec état de chargement, au style des barres
 * d'actions des fiches (tuile icône + libellé, teintée d'accent).
 */
export function SyncButton({ busy = false, onClick, label, busyLabel, disabled = false, icon }) {
  const copy = useIntegrationCopy();
  return (
    <ActionButton
      variant="inline"
      tone="primary"
      animId={icon ? undefined : "rmm"}
      icon={icon || "mdi:cloud-sync-outline"}
      label={busy ? busyLabel || copy.refreshing : label || copy.refresh}
      onClick={onClick}
      disabled={disabled}
      loading={busy}
    />
  );
}

/**
 * Coque des pages détail d'intégration : en-tête (marque, titre, entreprise, méta),
 * actions, onglets et corps défilant.
 */
export default function IntegrationDetailShell({
  brand = "neutral",
  brandIcon = "mdi:puzzle-outline",
  brandImage = null,
  eyebrow,
  title,
  client = null,
  onOpenClient,
  meta = [],
  actions = null,
  alert = null,
  tabs = [],
  activeTab,
  onTabChange,
  tabsLabel,
  fill = false,
  children,
}) {
  const copy = useIntegrationCopy();
  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <div className={styles.heroRow}>
          <div className={styles.heroIdentity}>
            <span className={`${styles.brandMark} ${styles[`brand_${brand}`] || ""}`} aria-hidden>
              {brandImage ? <img src={brandImage} alt="" /> : <Icon icon={brandIcon} />}
            </span>
            <div className={styles.heroText}>
              {eyebrow ? <span className={styles.eyebrow}>{eyebrow}</span> : null}
              <h1 className={styles.title} title={typeof title === "string" ? title : undefined}>
                {title}
              </h1>
              <div className={styles.heroMeta}>
                {client?.name ? (
                  onOpenClient ? (
                    <button
                      type="button"
                      className={styles.clientLink}
                      onClick={onOpenClient}
                      title={copy.openClient}
                    >
                      <Icon icon="mdi:domain" aria-hidden />
                      {client.name}
                    </button>
                  ) : (
                    <span className={styles.metaChip}>
                      <Icon icon="mdi:domain" aria-hidden />
                      {client.name}
                    </span>
                  )
                ) : null}
                {meta.filter(Boolean).map((item) => (
                  <span key={item.key || item.label} className={styles.metaChip} title={item.title}>
                    {item.icon ? <Icon icon={item.icon} aria-hidden /> : null}
                    {item.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
          {actions ? <div className={styles.heroActions}>{actions}</div> : null}
        </div>
        <Tabs
          tabs={tabs}
          activeTab={activeTab}
          onTabChange={onTabChange}
          ariaLabel={tabsLabel || title}
        />
      </header>
      <div className={`${styles.body} ${fill ? styles.bodyFill : ""}`} role="tabpanel">
        {alert ? (
          <div className={styles.alertBar}>
            <UiKitAlert tone={alert.tone || "warn"} action={alert.action || null}>
              {alert.text}
            </UiKitAlert>
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}

/** Squelette de chargement initial (avant toute donnée). */
export function IntegrationDetailSkeleton({ blocks = 3 }) {
  return (
    <div className={styles.stack} aria-busy="true">
      <div className={styles.kpiGrid}>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className={styles.skeletonBlock} style={{ height: 92 }} />
        ))}
      </div>
      {Array.from({ length: blocks }).map((_, i) => (
        <div key={i} className={styles.skeletonBlock} style={{ height: 180 }} />
      ))}
    </div>
  );
}

/** État vide pleine page (solution introuvable, intégration absente…). */
export function IntegrationEmptyState({ icon = "mdi:help-circle-outline", title, text, action }) {
  return (
    <div className={styles.page}>
      <div className={styles.emptyPage}>
        <div className={styles.emptyCard}>
          <Icon icon={icon} aria-hidden />
          {title ? <h2>{title}</h2> : null}
          {text ? <p>{text}</p> : null}
          {action}
        </div>
      </div>
    </div>
  );
}
