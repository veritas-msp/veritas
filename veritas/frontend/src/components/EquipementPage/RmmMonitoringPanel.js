import React, { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import SmartTooltip from "../SmartTooltip";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import RmmAgentStatusBadge from "./RmmAgentStatusBadge";
import {
  formatEquipmentDetailRelative,
  getEquipmentDetailCopy,
  interpolate,
} from "./equipmentDetailPageI18n";
import {
  formatRmmDateTime,
  getRmmAgentVersion,
  getRmmInventoryFromEquipment,
  getRmmLastInventoryAt,
  isRmmManagedEquipment,
  formatRmmExpectedCollectionLabel,
  resolveRmmHeartbeatIntervalMinutes,
  resolveRmmAgentOnline,
  agentSupportsImmediateFullSync,
} from "./rmmMonitoringUtils";
import RmmCyberOverview from "./RmmCyberOverview";
import RmmHardwareOverview from "./RmmHardwareOverview";
import RmmInventoryOverview from "./RmmInventoryOverview";
import EquipmentEmptyState from "./EquipmentEmptyState";
import styles from "./RmmMonitoringPanel.module.css";
export function hasRmmInventoryExtras(equipment) {
  const inventory = getRmmInventoryFromEquipment(equipment);
  const printerItems = Array.isArray(inventory.printers?.items) ? inventory.printers.items : [];
  const monitors = Array.isArray(inventory.peripherals?.monitors)
    ? inventory.peripherals.monitors
    : [];
  const usbDevices = Array.isArray(inventory.peripherals?.usbDevices)
    ? inventory.peripherals.usbDevices
    : [];
  const softwareItems = Array.isArray(inventory.software?.items) ? inventory.software.items : [];
  return (
    printerItems.length > 0 ||
    monitors.length > 0 ||
    usbDevices.length > 0 ||
    softwareItems.length > 0
  );
}
export function RmmSyncPendingNotice({
  equipment = null,
  syncRequestedAt = null,
  heartbeatIntervalMinutes,
  onCancel = null,
  cancelling = false,
  variant = "banner",
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => getEquipmentDetailCopy(locale), [locale]);
  const syncCopy = copy.rmm.syncPending;
  const agentOffline = resolveRmmAgentOnline(equipment) === false;
  const immediate = !agentOffline && agentSupportsImmediateFullSync(equipment);
  const [expectedCollectionLabel, setExpectedCollectionLabel] = useState(() =>
    !immediate && equipment
      ? formatRmmExpectedCollectionLabel(equipment, heartbeatIntervalMinutes, {
          withAbsolute: false,
        })
      : null,
  );
  useEffect(() => {
    if (immediate || !equipment) {
      setExpectedCollectionLabel(null);
      return undefined;
    }
    const refresh = () =>
      setExpectedCollectionLabel(
        formatRmmExpectedCollectionLabel(equipment, heartbeatIntervalMinutes, {
          withAbsolute: false,
        }),
      );
    refresh();
    const interval = setInterval(refresh, 30000);
    return () => clearInterval(interval);
  }, [equipment, heartbeatIntervalMinutes, immediate]);
  const whenLabel = syncRequestedAt ? formatEquipmentDetailRelative(syncRequestedAt, locale) : null;
  const detailHint = agentOffline
    ? syncCopy.bannerDetailOffline
    : immediate
      ? syncCopy.bannerDetailFast
      : expectedCollectionLabel
        ? interpolate(syncCopy.bannerDetailLegacyWithCollection, {
            when: expectedCollectionLabel,
          })
        : syncCopy.bannerDetailLegacy;
  const detailTitle = [
    immediate
      ? syncCopy.bannerDetailFast
      : equipment
        ? `${formatRmmExpectedCollectionLabel(equipment, heartbeatIntervalMinutes)}`
        : null,
    syncRequestedAt ? `${formatRmmDateTime(syncRequestedAt)}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  if (variant === "chip" || variant === "hero") {
    return (
      <span
        className={variant === "hero" ? styles.syncPendingHero : styles.syncPendingChip}
        title={
          [
            detailTitle,
            whenLabel
              ? interpolate(syncCopy.requested, {
                  when: whenLabel,
                })
              : null,
          ]
            .filter(Boolean)
            .join("\n") || detailHint
        }
        role="status"
      >
        <Icon
          icon="mdi:sync"
          className={`${styles.syncPendingChipIcon} ${styles.syncPendingSpin}`}
          aria-hidden
        />
        {variant === "hero" ? syncCopy.bannerTitle : syncCopy.title}
      </span>
    );
  }
  if (variant === "float") {
    return (
      <div className={styles.syncPendingFloat} role="status">
        <Icon
          icon="mdi:sync"
          className={`${styles.syncPendingBannerIcon} ${styles.syncPendingSpin}`}
          aria-hidden
        />
        <div className={styles.syncPendingBannerCopy}>
          <p className={styles.syncPendingBannerTitle}>{syncCopy.bannerTitle}</p>
          <p className={styles.syncPendingBannerText}>
            {detailHint}
            {whenLabel ? ` · ${interpolate(syncCopy.requested, { when: whenLabel })}` : null}
          </p>
        </div>
        {onCancel ? (
          <button
            type="button"
            className={styles.syncPendingCancelBtn}
            onClick={onCancel}
            disabled={cancelling}
          >
            <Icon icon="mdi:close" aria-hidden />
            {syncCopy.cancel}
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className={styles.syncPendingBanner} role="status">
      <Icon
        icon="mdi:sync"
        className={`${styles.syncPendingBannerIcon} ${styles.syncPendingSpin}`}
        aria-hidden
      />
      <div className={styles.syncPendingBannerCopy}>
        <p className={styles.syncPendingBannerTitle}>{syncCopy.bannerTitle}</p>
        <p className={styles.syncPendingBannerText}>
          {detailHint}
          {whenLabel
            ? ` · ${interpolate(syncCopy.requested, {
                when: whenLabel,
              })}`
            : null}
        </p>
      </div>
      {onCancel ? (
        <button
          type="button"
          className={styles.syncPendingCancelBtn}
          onClick={onCancel}
          disabled={cancelling}
        >
          <Icon icon="mdi:close-circle-outline" aria-hidden />
          {syncCopy.cancel}
        </button>
      ) : null}
    </div>
  );
}
export function RmmCollectionStatusLine({
  equipment = null,
  heartbeatIntervalMinutes,
  managed = true,
  locale,
  copy,
  className = "",
  compact = false,
}) {
  const heartbeatMinutes = resolveRmmHeartbeatIntervalMinutes(equipment, heartbeatIntervalMinutes);
  const inventory = useMemo(() => getRmmInventoryFromEquipment(equipment), [equipment]);
  const lastInventoryAt = getRmmLastInventoryAt(equipment);
  const lastFullInventoryAt = inventory.lastFullInventoryAt || null;
  const [nextCollectionLabel, setNextCollectionLabel] = useState(() =>
    managed && equipment
      ? formatRmmExpectedCollectionLabel(equipment, heartbeatMinutes, {
          withAbsolute: false,
        })
      : null,
  );
  useEffect(() => {
    if (!managed || !equipment) {
      setNextCollectionLabel(null);
      return undefined;
    }
    const refresh = () =>
      setNextCollectionLabel(
        formatRmmExpectedCollectionLabel(equipment, heartbeatMinutes, {
          withAbsolute: false,
        }),
      );
    refresh();
    const interval = setInterval(refresh, 30000);
    return () => clearInterval(interval);
  }, [equipment, managed, lastInventoryAt, heartbeatMinutes]);
  if (!managed) {
    return <p className={`${styles.subtitle} ${className}`.trim()}>{copy.rmm.manualManaged}</p>;
  }
  const parts = [];
  if (lastInventoryAt) {
    parts.push(
      interpolate(copy.rmm.heartbeat, {
        when: formatEquipmentDetailRelative(lastInventoryAt, locale),
      }),
    );
  }
  if (lastFullInventoryAt) {
    parts.push(
      interpolate(copy.rmm.fullSync, {
        when: formatEquipmentDetailRelative(lastFullInventoryAt, locale),
      }),
    );
  }
  const agentOffline = equipment ? resolveRmmAgentOnline(equipment) === false : false;
  if (agentOffline) {
    parts.push(copy.rmm.agentOfflineStatus || "Agent hors ligne");
  } else if (nextCollectionLabel) {
    parts.push(
      interpolate(copy.rmm.nextCollection, {
        when: nextCollectionLabel,
      }),
    );
  }
  const label = parts.length ? parts.join(" · ") : copy.rmm.waitingFirstInventory;
  const nextTooltipWhen = agentOffline
    ? copy.rmm.agentOfflineStatus || "Agent hors ligne"
    : formatRmmExpectedCollectionLabel(equipment, heartbeatMinutes);
  const tooltip = [
    lastInventoryAt
      ? interpolate(copy.rmm.heartbeatTooltip, {
          when: formatRmmDateTime(lastInventoryAt),
        })
      : null,
    lastFullInventoryAt
      ? interpolate(copy.rmm.fullSyncTooltip, {
          when: formatRmmDateTime(lastFullInventoryAt),
        })
      : null,
    nextTooltipWhen
      ? interpolate(copy.rmm.nextCollectionTooltip, {
          when: nextTooltipWhen,
        })
      : null,
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <SmartTooltip content={tooltip || label}>
      <p
        className={`${compact ? styles.heroCollectionStatus : styles.subtitle} ${className}`.trim()}
      >
        {compact ? (
          <Icon icon="mdi:heart-pulse" className={styles.heroCollectionHeart} aria-hidden />
        ) : null}
        <span className={compact ? styles.heroCollectionStatusText : undefined}>{label}</span>
      </p>
    </SmartTooltip>
  );
}
function PanelHeader({
  equipment,
  lastInventoryAt,
  lastFullInventoryAt,
  agentVersion,
  managed = true,
  syncPending = false,
  syncRequestedAt = null,
  heartbeatIntervalMinutes,
  title,
  titleIcon = "mdi:remote-desktop",
  copy,
  locale,
  agentStatusInHero = false,
}) {
  const panelTitle = title || copy.rmm.title;
  return (
    <header className={styles.panelHeader}>
      <div className={styles.titleBlock}>
        <h2 className={styles.title}>
          <Icon icon={titleIcon} className={styles.titleIcon} aria-hidden />
          {panelTitle}
        </h2>
        {!agentStatusInHero ? (
          <RmmCollectionStatusLine
            equipment={equipment}
            heartbeatIntervalMinutes={heartbeatIntervalMinutes}
            managed={managed}
            locale={locale}
            copy={copy}
          />
        ) : null}
      </div>
      {!agentStatusInHero ? (
        <div className={styles.headerMeta}>
          {managed && agentVersion ? (
            <span className={styles.agentVersionChip} title={copy.agent.versionTitle}>
              <Icon icon="mdi:tag-outline" className={styles.agentVersionIcon} aria-hidden />
              {interpolate(copy.agent.chip, {
                version: agentVersion,
              })}
            </span>
          ) : null}
          <RmmAgentStatusBadge equipment={equipment} />
        </div>
      ) : null}
    </header>
  );
}
export default function RmmMonitoringPanel({
  equipment,
  syncPending: syncPendingProp,
  syncRequestedAt: syncRequestedAtProp,
  heartbeatIntervalMinutes,
  variant = "general",
  agentStatusInHero = false,
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => getEquipmentDetailCopy(locale), [locale]);
  const inventory = useMemo(() => getRmmInventoryFromEquipment(equipment), [equipment]);
  const managed = isRmmManagedEquipment(equipment);
  const lastInventoryAt = inventory.lastInventoryAt || inventory.collectedAt || null;
  const lastFullInventoryAt = inventory.lastFullInventoryAt || null;
  const syncPending = syncPendingProp === true;
  const syncRequestedAt = syncPending ? (syncRequestedAtProp ?? null) : null;
  const heartbeatMinutes = resolveRmmHeartbeatIntervalMinutes(equipment, heartbeatIntervalMinutes);
  const expectedCollectionLabel = useMemo(() => {
    if (!syncPending || agentSupportsImmediateFullSync(equipment)) return null;
    return formatRmmExpectedCollectionLabel(equipment, heartbeatMinutes, {
      withAbsolute: false,
    });
  }, [equipment, syncPending, lastInventoryAt, heartbeatMinutes]);
  const agentVersion = getRmmAgentVersion(equipment);
  const panelHeader = (
    <PanelHeader
      equipment={equipment}
      lastInventoryAt={lastInventoryAt}
      lastFullInventoryAt={lastFullInventoryAt}
      agentVersion={agentVersion}
      managed={managed}
      syncPending={syncPending}
      syncRequestedAt={syncRequestedAt}
      heartbeatIntervalMinutes={heartbeatMinutes}
      title={
        variant === "operations"
          ? copy.tabs.cybersecurity || copy.tabs.system
          : variant === "peripherals"
            ? copy.tabs.inventory || copy.tabs.peripherals
            : copy.rmm.title
      }
      titleIcon={
        variant === "operations"
          ? "mdi:shield-lock-outline"
          : variant === "peripherals"
            ? "mdi:package-variant-closed"
            : "mdi:remote-desktop"
      }
      copy={copy}
      locale={locale}
      agentStatusInHero={agentStatusInHero}
    />
  );
  if (variant === "peripherals") {
    if (!managed) {
      return (
        <EquipmentEmptyState icon="mdi:remote-desktop" message={copy.rmm.installAgentPeripherals} />
      );
    }
    return (
      <section className={styles.panel}>
        {!agentStatusInHero ? panelHeader : null}
        <div className={styles.panelBody}>
          <RmmInventoryOverview equipment={equipment} />
        </div>
      </section>
    );
  }
  if (variant === "operations") {
    if (!managed) {
      return (
        <EquipmentEmptyState
          icon="mdi:shield-lock-outline"
          message={copy.rmm.installAgentOperations}
        />
      );
    }
    return (
      <section className={styles.panel}>
        {!agentStatusInHero ? panelHeader : null}
        <div className={styles.panelBody}>
          <RmmCyberOverview
            equipment={equipment}
            syncPending={syncPending}
            expectedCollectionLabel={expectedCollectionLabel}
          />
        </div>
      </section>
    );
  }
  if (!managed) {
    return (
      <section className={styles.panel}>
        <PanelHeader
          equipment={equipment}
          lastInventoryAt={null}
          managed={false}
          copy={copy}
          locale={locale}
        />
        <EquipmentEmptyState icon="mdi:remote-desktop" message={copy.rmm.installAgentGeneral} />
      </section>
    );
  }
  return (
    <section className={styles.panel}>
      {!agentStatusInHero ? panelHeader : null}

      <div className={styles.panelBody}>
        <RmmHardwareOverview equipment={equipment} variant="identity" />
      </div>
    </section>
  );
}
