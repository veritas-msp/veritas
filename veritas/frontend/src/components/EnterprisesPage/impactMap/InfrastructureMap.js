import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { getInfraMapCopy } from "./infraMapI18n";
import { getCybersecuritePageCopy } from "../../CybersecurityPage/cybersecuritePageI18n";
import { filterBySite, matchesSiteFilter } from "../../../utils/clients/siteFilterUtils";
import { buildInfraBrickGroups } from "./infraHoneycombLayout";
import { getBrickItemSubtitle, getBrickItemTitle, getInfraTypeIcon } from "./infraMapUtils";
import { AntivirusOverviewPanel } from "../solutions/AntivirusOverviewModal";
import { AntispamOverviewPanel } from "../solutions/AntispamOverviewModal";
import { MicrosoftTenantOverviewPanel } from "../solutions/MicrosoftTenantOverviewPanel";
import CyberBrickItemsTable, {
  cyberBrickItemKey,
  isCyberBrickTableType,
} from "../solutions/CyberBrickItemsTable";
import BackupOverviewPanel from "../solutions/BackupOverviewPanel";
import EquipmentHoverIcon, { CYBER_BRICK_ANIMATED } from "../../EquipmentPage/EquipmentHoverIcon";
import { isOvhManagedDomain } from "../solutions/domainSolutionUtils";
import CyberBulkBar from "../../CybersecurityPage/CyberBulkBar";
import { useCyberBulkSelection } from "../../CybersecurityPage/useCyberBulkSelection";
import ConfirmModal from "../../Misc/ConfirmModal/ConfirmModal";
import SslBulkIntervalModal from "../solutions/SslBulkIntervalModal";
import CyberExportMenu from "../solutions/cyberExport/CyberExportMenu";
import {
  buildAntispamSection,
  buildAntivirusSection,
  buildCyberTableSection,
  buildMicrosoftTenantSection,
  cyberSectionTitle,
} from "../solutions/cyberExport/cyberExportSections";
import { downloadCyberExport } from "../solutions/cyberExport/downloadCyberExport";
import { updateClientSslCertificate } from "../../../api/clients/clients";
import { useCommonCopy } from "../../../hooks/useCommonCopy";
import { showError, showSuccess } from "../../../utils/toast";
import equipStyles from "../../EquipmentPage/EquipmentPage.module.css";
import styles from "./InfrastructureMap.module.css";

const SELECTABLE_SERVICE_TABLE_TYPES = new Set(["NDD", "CertificatsSSL", "LicensesAbonnements"]);

function solutionKey(item, index) {
  return String(item?.id || item?.companyId || item?.customerId || item?.tenantId || index);
}

function CyberIntegrationDashboard({
  brick,
  client,
  active = true,
  copy,
  isCommunity = false,
  onOpen,
  onConfigure,
  onDelete,
  onSynced,
  onNavigate,
}) {
  const preview = copy.preview || {};
  const exportCopy = copy.export || {};
  const items = useMemo(() => (Array.isArray(brick?.items) ? brick.items : []), [brick?.items]);
  const [selectedKey, setSelectedKey] = useState(() => (items[0] ? solutionKey(items[0], 0) : ""));
  /** Données affichées par le tableau de bord, remontées pour l'export PDF / CSV. */
  const [exportData, setExportData] = useState(null);
  const [exporting, setExporting] = useState(null);

  useEffect(() => {
    setExportData(null);
  }, [selectedKey]);

  useEffect(() => {
    if (!items.length) {
      setSelectedKey("");
      return;
    }
    const stillThere = items.some((item, index) => solutionKey(item, index) === selectedKey);
    if (!stillThere) setSelectedKey(solutionKey(items[0], 0));
  }, [items, selectedKey]);

  const selectedIndex = Math.max(
    0,
    items.findIndex((item, index) => solutionKey(item, index) === selectedKey),
  );
  const selectedItem = items[selectedIndex] || items[0] || null;
  const isAntivirus = brick?.type === "Antivirus";
  const isAntispam = brick?.type === "Antispam";
  const isMicrosoftTenant = brick?.type === "TenantMicrosoft";
  const hasLiveIntegration = isAntivirus
    ? Boolean(selectedItem?.companyId)
    : isAntispam
      ? Boolean(selectedItem?.customerId)
      : isMicrosoftTenant
        ? Boolean(
            selectedItem && (selectedItem.tenantId || selectedItem.id || selectedItem.configured),
          )
        : false;

  const icon = getInfraTypeIcon(brick.type, brick.icon);
  const isComingSoon = Boolean(brick.comingSoon);
  const isProLocked = Boolean(isCommunity && brick.proOnly);
  const hasItems = items.length > 0;
  const selectedTitle = selectedItem
    ? getBrickItemTitle(brick.type, selectedItem, selectedIndex)
    : "";
  const selectedSubtitle = selectedItem ? getBrickItemSubtitle(brick.type, selectedItem) : "";

  const handleAdd = () => onConfigure?.(brick, null);
  const handleEditCurrent = () => onConfigure?.(brick, selectedItem || null);
  const handleDeleteCurrent = () => {
    if (!selectedItem) return;
    onDelete?.(brick, selectedItem);
  };

  const solutionPicker =
    items.length > 1 ? (
      <label className={styles.detailSolutionPicker}>
        <span className={styles.detailSolutionPickerLabel}>
          {preview.solutionSelectPrompt || preview.solutionSelect || "Quelle solution afficher ?"}
        </span>
        <select
          className={styles.detailSolutionSelectControl}
          value={selectedKey}
          onChange={(event) => setSelectedKey(event.target.value)}
        >
          {items.map((item, index) => (
            <option key={solutionKey(item, index)} value={solutionKey(item, index)}>
              {getBrickItemTitle(brick.type, item, index)}
            </option>
          ))}
        </select>
      </label>
    ) : null;

  const handleExport = async (format) => {
    if (!exportData || !selectedItem || exporting) return;
    setExporting(format);
    try {
      const title = cyberSectionTitle(brick.label, brick.type, selectedItem, {
        withItemName: items.length > 1,
        index: selectedIndex,
      });
      const section = isAntivirus
        ? buildAntivirusSection({ item: selectedItem, data: exportData, title })
        : isAntispam
          ? buildAntispamSection({ item: selectedItem, data: exportData, title })
          : buildMicrosoftTenantSection({ item: selectedItem, data: exportData, client, title });
      await downloadCyberExport({
        format,
        sections: [section],
        title: brick.label,
        clientName: client?.name || "",
        fileBase: brick.label,
      });
      showSuccess(exportCopy.done || "Export téléchargé");
    } catch (err) {
      console.error("Cyber view export failed:", err);
      showError(exportCopy.error || "Export impossible");
    } finally {
      setExporting(null);
    }
  };

  const exportButton =
    hasItems && hasLiveIntegration && !isComingSoon && !isProLocked ? (
      <CyberExportMenu
        copy={exportCopy}
        label={exportData ? exportCopy.button : exportCopy.noData}
        busy={Boolean(exporting)}
        disabled={!exportData}
        triggerClassName={styles.detailSecondaryBtn}
        onExport={handleExport}
      />
    ) : null;

  // Page complète du service (antivirus, antispam, tenant) dans un onglet Veritas ; clic
  // molette : l'onglet s'ouvre en arrière-plan, comme dans les listes.
  const openPageLabel = preview.openPage || "Ouvrir la page complète dans un nouvel onglet";
  const openPageButton =
    onOpen && selectedItem && hasLiveIntegration && !isComingSoon && !isProLocked ? (
      <button
        type="button"
        className={styles.detailSecondaryBtn}
        onClick={() => onOpen(brick, selectedItem)}
        onMouseDown={(event) => {
          if (event.button === 1) event.preventDefault();
        }}
        onAuxClick={(event) => {
          if (event.button !== 1) return;
          event.preventDefault();
          onOpen(brick, selectedItem, { background: true });
        }}
        title={openPageLabel}
        aria-label={openPageLabel}
        data-testid="cyber-open-page"
      >
        <Icon icon="mdi:open-in-new" aria-hidden />
      </button>
    ) : null;

  const actionButtons =
    hasItems && !isComingSoon && !isProLocked ? (
      <>
        <button
          type="button"
          className={styles.detailSecondaryBtn}
          onClick={handleEditCurrent}
          title={preview.editCurrent || preview.configure || "Éditer"}
          aria-label={preview.editCurrent || preview.configure || "Éditer"}
        >
          <Icon icon="mdi:pencil-outline" aria-hidden />
        </button>
        <button
          type="button"
          className={`${styles.detailSecondaryBtn} ${styles.detailDangerBtn}`}
          onClick={handleDeleteCurrent}
          title={preview.deleteCurrent || "Supprimer"}
          aria-label={preview.deleteCurrent || "Supprimer"}
        >
          <Icon icon="mdi:trash-can-outline" aria-hidden />
        </button>
      </>
    ) : !isComingSoon && !isProLocked ? (
      <button
        type="button"
        className={styles.detailPrimaryBtn}
        onClick={handleAdd}
        title={preview.add || "Ajouter"}
        aria-label={preview.add || "Ajouter"}
      >
        <Icon icon="mdi:plus" aria-hidden />
      </button>
    ) : null;

  const titleAnimRef = useRef(null);
  const TitleAnimated = CYBER_BRICK_ANIMATED[brick?.type] || null;
  const [headerSlot, setHeaderSlot] = useState(null);
  const showHistoryTabs =
    (isAntivirus || isAntispam) && hasItems && hasLiveIntegration && !isComingSoon && !isProLocked;
  const showTenantTabs =
    isMicrosoftTenant && hasItems && hasLiveIntegration && !isComingSoon && !isProLocked;

  const emptyCard =
    !isComingSoon && !isProLocked ? (
      <div className={styles.detailEmptyCard}>
        <Icon icon={icon} className={styles.detailEmptyCardIcon} aria-hidden />
        <p className={styles.detailEmptyCardText}>
          {preview.emptyBody || "Ajoutez une solution pour ce client afin de commencer le suivi."}
        </p>
        <button type="button" className={styles.detailEmptyCardBtn} onClick={handleAdd}>
          <Icon icon="mdi:plus" aria-hidden />
          {preview.emptyAddCta || preview.add || "Ajouter la première solution"}
        </button>
      </div>
    ) : isComingSoon || isProLocked ? (
      <div className={`${styles.detailEmptyCard} ${styles.detailPromoCard}`}>
        <Icon
          icon={isProLocked ? "mdi:crown-outline" : "mdi:rocket-launch-outline"}
          className={styles.detailEmptyCardIcon}
          aria-hidden
        />
        <p className={styles.detailPromoTitle}>
          {isProLocked
            ? preview.proRequired || copy.brick?.proTooltip || "Veritas Pro"
            : preview.comingSoon || copy.brick?.comingSoon || "Bientôt"}
        </p>
        <p className={styles.detailEmptyCardText}>
          {isProLocked
            ? preview.proHint || copy.brick?.proTooltip || "Disponible avec Veritas Pro"
            : preview.comingSoonBody ||
              preview.comingSoonHint ||
              copy.brick?.comingSoonTooltip ||
              "Bientôt disponible"}
        </p>
      </div>
    ) : null;

  const selectedCard = selectedItem ? (
    <div className={styles.detailSelectedCard}>
      <span className={styles.detailListIcon} aria-hidden>
        <Icon icon={icon} />
      </span>
      <span className={styles.detailListText}>
        <span className={styles.detailListTitle}>{selectedTitle}</span>
        {selectedSubtitle ? (
          <span className={styles.detailListMeta}>{selectedSubtitle}</span>
        ) : null}
      </span>
    </div>
  ) : null;

  const hideHeaderTitle = isAntivirus || isAntispam;

  return (
    <div
      className={`${styles.detailPanel} ${styles.detailPanelMetrics} ${styles.detailPanelMetricsBare}`.trim()}
    >
      <header className={styles.detailHeader}>
        {showHistoryTabs ? (
          <div ref={setHeaderSlot} className={styles.detailHeaderTabs} />
        ) : showTenantTabs ? (
          <>
            <div
              className={styles.detailHeaderTitleRow}
              onMouseEnter={() => titleAnimRef.current?.startAnimation?.()}
              onMouseLeave={() => titleAnimRef.current?.stopAnimation?.()}
            >
              <span className={styles.detailTitleIcon} aria-hidden>
                <EquipmentHoverIcon
                  Animated={TitleAnimated}
                  iconify={icon}
                  size={20}
                  animRef={titleAnimRef}
                />
              </span>
              <h3 className={styles.detailTitle}>{brick.label}</h3>
            </div>
            <div
              ref={setHeaderSlot}
              className={`${styles.detailHeaderTabs} ${styles.detailHeaderTabsEnd}`}
            />
          </>
        ) : !hideHeaderTitle ? (
          <div
            className={styles.detailHeaderTitleRow}
            onMouseEnter={() => titleAnimRef.current?.startAnimation?.()}
            onMouseLeave={() => titleAnimRef.current?.stopAnimation?.()}
          >
            <span className={styles.detailTitleIcon} aria-hidden>
              <EquipmentHoverIcon
                Animated={TitleAnimated}
                iconify={icon}
                size={20}
                animRef={titleAnimRef}
              />
            </span>
            <h3 className={styles.detailTitle}>{brick.label}</h3>
          </div>
        ) : null}
        <div className={styles.detailHeaderActions}>
          {exportButton}
          {openPageButton}
          {actionButtons}
        </div>
      </header>

      {hasItems && !isComingSoon && !isProLocked && solutionPicker ? (
        <div className={styles.detailSolutionPickerRow}>{solutionPicker}</div>
      ) : null}

      {!hasItems || isComingSoon || isProLocked ? (
        emptyCard
      ) : hasLiveIntegration && active ? (
        <div className={styles.metricsBoard}>
          {isAntivirus ? (
            <AntivirusOverviewPanel
              active={active}
              embed
              headerSlot={headerSlot}
              client={client}
              antivirusItem={selectedItem}
              onSynced={onSynced}
              onNavigate={onNavigate}
              onExportDataChange={setExportData}
            />
          ) : isAntispam ? (
            <AntispamOverviewPanel
              active={active}
              embed
              headerSlot={headerSlot}
              client={client}
              antispamItem={selectedItem}
              onSynced={onSynced}
              onNavigate={onNavigate}
              onExportDataChange={setExportData}
            />
          ) : (
            <MicrosoftTenantOverviewPanel
              active={active}
              embed
              headerSlot={headerSlot}
              client={client}
              tenantItem={selectedItem}
              onSynced={onSynced}
              toolbar={null}
              onExportDataChange={setExportData}
            />
          )}
        </div>
      ) : !isComingSoon && !isProLocked ? (
        selectedCard
      ) : null}
    </div>
  );
}

function CyberServiceDetailPanel({
  brick,
  client,
  active = true,
  copy,
  isCommunity = false,
  backupJobs = [],
  onOpen,
  onConfigure,
  onDelete,
  onSynced,
  onNavigate,
  onSyncSsl = null,
  onSyncDomains = null,
}) {
  const locale = useAppLocale();
  const common = useCommonCopy();
  const cyberCopy = useMemo(() => getCybersecuritePageCopy(locale), [locale]);
  const preview = copy.preview || {};
  const [tableSearch, setTableSearch] = useState("");
  const [tableSyncing, setTableSyncing] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkIntervalOpen, setBulkIntervalOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [tableExporting, setTableExporting] = useState(null);

  const tableItems = useMemo(
    () => (Array.isArray(brick?.items) ? brick.items : []),
    [brick?.items],
  );
  const selectionEnabled = SELECTABLE_SERVICE_TABLE_TYPES.has(brick?.type);
  const selectableItems = selectionEnabled ? tableItems : [];
  const getItemId = useCallback((item) => cyberBrickItemKey(item), []);
  const {
    selectedIds,
    selectedItems,
    selectedCount,
    allSelected,
    clearSelection,
    toggleItem,
    toggleAll,
    selectAll,
  } = useCyberBulkSelection(selectableItems, getItemId);

  useEffect(() => {
    setTableSearch("");
    clearSelection();
    setBulkDeleteOpen(false);
    setBulkIntervalOpen(false);
  }, [brick?.type, clearSelection]);

  useEffect(() => {
    setTableSyncing(false);
  }, [brick?.type, client?.id]);

  const titleAnimRef = useRef(null);

  if (!brick) {
    return (
      <div className={styles.detailEmpty}>
        <h3 className={styles.detailEmptyTitle}>
          {preview.selectTitle || "Sélectionnez un service"}
        </h3>
        <p className={styles.detailEmptyHint}>
          {preview.selectHint ||
            "Choisissez un module à gauche pour visualiser sa configuration ou en ajouter une."}
        </p>
      </div>
    );
  }

  if (brick.type === "Antivirus" || brick.type === "Antispam" || brick.type === "TenantMicrosoft") {
    return (
      <CyberIntegrationDashboard
        brick={brick}
        client={client}
        active={active}
        copy={copy}
        isCommunity={isCommunity}
        onOpen={onOpen}
        onConfigure={onConfigure}
        onDelete={onDelete}
        onSynced={onSynced}
        onNavigate={onNavigate}
      />
    );
  }

  const items = tableItems;
  const hasItems = items.length > 0 || Number(brick.count) > 0;
  const isComingSoon = Boolean(brick.comingSoon);
  const isProLocked = Boolean(isCommunity && brick.proOnly);
  const isBackup = brick.type === "Backup";
  const isServiceTable = isCyberBrickTableType(brick.type) && !isBackup;

  const handleConfigure = () => onConfigure?.(brick);
  const handleAdd = () => onConfigure?.(brick, null);

  if (isBackup && !isComingSoon && !isProLocked) {
    return (
      <div
        className={`${styles.detailPanel} ${styles.detailPanelTable} ${styles.detailPanelMetricsBare}`.trim()}
      >
        <BackupOverviewPanel
          instances={items}
          jobs={backupJobs}
          searchPlaceholder={preview.searchPlaceholder || "Rechercher…"}
          onAddInstance={() => onConfigure?.(brick, { backupAction: "add-instance" })}
          onAddJob={() => onConfigure?.(brick, { backupAction: "add-job" })}
          onEditInstance={(instance) =>
            onConfigure?.(brick, { backupAction: "edit-instance", item: instance })
          }
          onEditJob={(job) => onConfigure?.(brick, { backupAction: "edit-job", item: job })}
          canAddJob={items.length > 0}
          addInstanceLabel={preview.addInstance || "Ajouter une instance"}
          addJobLabel={preview.addJob || "Ajouter un job"}
          addJobDisabledHint={preview.addJobDisabledHint || "Ajoutez d’abord une instance"}
          editLabel={preview.editCurrent || preview.configure || "Éditer"}
        />
      </div>
    );
  }

  if (isServiceTable && !isComingSoon && !isProLocked) {
    const searchPlaceholder = preview.searchPlaceholder || "Rechercher…";
    const emptyLabel =
      preview.emptyBody || "Ajoutez une solution pour ce client afin de commencer le suivi.";
    const emptyAddCta = preview.emptyAddCta || preview.add || "Ajouter la première solution";
    const tableIcon = getInfraTypeIcon(brick.type, brick.icon);
    const showTable = items.length > 0 || Boolean(tableSearch.trim());
    const canSyncSsl = brick.type === "CertificatsSSL" && typeof onSyncSsl === "function";
    const canSyncDomains = brick.type === "NDD" && typeof onSyncDomains === "function";
    const canSync = canSyncSsl || canSyncDomains;
    const hasOvhDomains = canSyncDomains && items.some((item) => isOvhManagedDomain(item));
    const syncDisabled =
      tableSyncing || (canSyncSsl && items.length === 0) || (canSyncDomains && !hasOvhDomains);
    const syncLabel = (() => {
      if (canSyncSsl) {
        if (tableSyncing) return preview.syncSslBusy || "Synchronisation en cours…";
        if (items.length === 0) return preview.syncSslEmpty || "Aucun certificat à synchroniser";
        return preview.syncSsl || "Synchroniser tous les certificats SSL";
      }
      if (canSyncDomains) {
        if (tableSyncing) return preview.syncDomainsBusy || "Synchronisation en cours…";
        if (!hasOvhDomains) return preview.syncDomainsEmpty || "Aucun domaine OVH à synchroniser";
        return preview.syncDomains || "Synchroniser les noms de domaine (OVH)";
      }
      return "";
    })();
    const exportCopy = copy.export || {};
    const handleTableExport = async (format) => {
      if (!items.length || tableExporting) return;
      setTableExporting(format);
      try {
        await downloadCyberExport({
          format,
          sections: [buildCyberTableSection(brick.type, items, { title: brick.label })],
          title: brick.label,
          clientName: client?.name || "",
          fileBase: brick.label,
        });
        showSuccess(exportCopy.done || "Export téléchargé");
      } catch (err) {
        console.error("Cyber table export failed:", err);
        showError(exportCopy.error || "Export impossible");
      } finally {
        setTableExporting(null);
      }
    };
    const handleTableSync = async () => {
      if (!canSync || syncDisabled) return;
      setTableSyncing(true);
      try {
        if (canSyncSsl) await onSyncSsl();
        else if (canSyncDomains) await onSyncDomains();
      } finally {
        setTableSyncing(false);
      }
    };
    const canRowEdit = SELECTABLE_SERVICE_TABLE_TYPES.has(brick.type);
    const isSslTable = brick.type === "CertificatsSSL";
    const handleBulkEdit = () => {
      if (isSslTable) {
        if (selectedItems.length === 1) {
          onConfigure?.(brick, selectedItems[0]);
          clearSelection();
          return;
        }
        if (selectedItems.length > 1) {
          setBulkIntervalOpen(true);
        }
        return;
      }
      if (selectedItems.length !== 1) return;
      onConfigure?.(brick, selectedItems[0]);
      clearSelection();
    };
    const handleBulkIntervalSubmit = async (checkIntervalHours) => {
      if (!client?.id || !selectedItems.length) return;
      setBulkBusy(true);
      let updated = 0;
      let failed = 0;
      try {
        for (const item of selectedItems) {
          if (!item?.id) {
            failed += 1;
            continue;
          }
          try {
            await updateClientSslCertificate(client.id, item.id, {
              hostname: item.hostname,
              port: item.port || 443,
              checkIntervalHours,
            });
            updated += 1;
          } catch {
            failed += 1;
          }
        }
        if (updated > 0 && failed === 0) {
          showSuccess(
            cyberCopy.formatBulkEditSuccess?.(updated) || `${updated} certificat(s) mis à jour`,
          );
        } else if (updated > 0) {
          showError(
            cyberCopy.formatBulkEditPartial?.(updated, failed) ||
              `${updated} ok, ${failed} échec(s)`,
          );
        } else {
          showError(cyberCopy.bulk?.toasts?.editError || "Aucune modification appliquée");
        }
        clearSelection();
        setBulkIntervalOpen(false);
        await onSynced?.();
      } finally {
        setBulkBusy(false);
      }
    };
    const handleBulkDeleteConfirm = async () => {
      if (!selectedItems.length || typeof onDelete !== "function") return;
      setBulkBusy(true);
      let deleted = 0;
      let failed = 0;
      try {
        for (const item of selectedItems) {
          try {
            await onDelete(brick, item, { skipConfirm: true });
            deleted += 1;
          } catch {
            failed += 1;
          }
        }
        if (deleted > 0 && failed === 0) {
          showSuccess(
            cyberCopy.formatBulkDeleteSuccess?.(deleted) || `${deleted} élément(s) supprimé(s)`,
          );
        } else if (deleted > 0) {
          showError(
            cyberCopy.formatBulkDeletePartial?.(deleted, failed) ||
              `${deleted} ok, ${failed} échec(s)`,
          );
        } else {
          showError(cyberCopy.bulk?.toasts?.deleteError || "Suppression impossible");
        }
        clearSelection();
        setBulkDeleteOpen(false);
        await onSynced?.();
      } finally {
        setBulkBusy(false);
      }
    };
    return (
      <div
        className={`${styles.detailPanel} ${styles.detailPanelTable} ${styles.detailPanelMetricsBare}`.trim()}
      >
        <div className={styles.serviceTableToolbar}>
          <div className={equipStyles.embeddedSearchBox}>
            <Icon icon="mdi:magnify" className={equipStyles.embeddedSearchIcon} aria-hidden />
            <input
              type="search"
              className={equipStyles.embeddedSearchInput}
              value={tableSearch}
              onChange={(event) => setTableSearch(event.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
            />
            {tableSearch ? (
              <button
                type="button"
                className={equipStyles.embeddedSearchClear}
                onClick={() => setTableSearch("")}
                aria-label="Effacer la recherche"
              >
                <Icon icon="mdi:close" aria-hidden />
              </button>
            ) : null}
          </div>
          <div className={styles.serviceTableToolbarActions}>
            <CyberExportMenu
              copy={exportCopy}
              label={items.length ? exportCopy.button : exportCopy.empty}
              busy={Boolean(tableExporting)}
              disabled={!items.length}
              triggerClassName={styles.detailSecondaryBtn}
              onExport={handleTableExport}
            />
            {canSync ? (
              <button
                type="button"
                className={styles.detailSecondaryBtn}
                onClick={handleTableSync}
                disabled={syncDisabled}
                title={syncLabel}
                aria-label={syncLabel}
              >
                <Icon
                  icon={tableSyncing ? "mdi:loading" : "mdi:sync"}
                  className={tableSyncing ? styles.spinning : undefined}
                  aria-hidden
                />
              </button>
            ) : null}
            <button
              type="button"
              className={styles.detailPrimaryBtn}
              onClick={handleAdd}
              disabled={tableSyncing}
              title={preview.add || "Ajouter"}
              aria-label={preview.add || "Ajouter"}
            >
              <Icon icon="mdi:plus" aria-hidden />
            </button>
          </div>
        </div>
        <div className={styles.detailTableHost}>
          {showTable ? (
            <CyberBrickItemsTable
              brickType={brick.type}
              items={items}
              emptyLabel={tableSearch.trim() ? "Aucun résultat pour cette recherche" : emptyLabel}
              hideSearchBar
              search={tableSearch}
              onSearchChange={setTableSearch}
              sortable
              selectable={canRowEdit}
              selectedIds={selectedIds}
              allSelected={allSelected}
              onToggleItem={toggleItem}
              onToggleAll={toggleAll}
              selectAllLabel={cyberCopy.bulk?.selectAll || "Tout sélectionner"}
              selectRowLabel={cyberCopy.bulk?.selectAll || "Sélectionner"}
              onEditItem={canRowEdit ? (item) => onConfigure?.(brick, item) : null}
              editLabel={preview.editCurrent || preview.configure || "Éditer"}
            />
          ) : (
            <div className={styles.detailEmptyCard}>
              <Icon icon={tableIcon} className={styles.detailEmptyCardIcon} aria-hidden />
              <p className={styles.detailEmptyCardText}>{emptyLabel}</p>
              <button type="button" className={styles.detailEmptyCardBtn} onClick={handleAdd}>
                <Icon icon="mdi:plus" aria-hidden />
                {emptyAddCta}
              </button>
            </div>
          )}
        </div>
        {canRowEdit && selectedCount > 0 ? (
          <CyberBulkBar
            copy={cyberCopy}
            selectedCount={selectedCount}
            allSelected={allSelected}
            filteredCount={items.length}
            busy={bulkBusy || tableSyncing}
            onSelectAll={selectAll}
            onEdit={isSslTable || selectedCount === 1 ? handleBulkEdit : undefined}
            onDelete={() => setBulkDeleteOpen(true)}
            onClear={clearSelection}
          />
        ) : null}
        <ConfirmModal
          open={bulkDeleteOpen}
          variant="danger"
          title={cyberCopy.bulk?.deleteTitle || "Supprimer la sélection"}
          message={
            cyberCopy.formatBulkDeleteMessage?.(selectedCount) ||
            `Supprimer ${selectedCount} élément(s) ?`
          }
          confirmLabel={cyberCopy.bulk?.deleteConfirm || common.remove || "Supprimer"}
          loading={bulkBusy}
          onClose={() => {
            if (!bulkBusy) setBulkDeleteOpen(false);
          }}
          onConfirm={handleBulkDeleteConfirm}
        />
        {isSslTable ? (
          <SslBulkIntervalModal
            open={bulkIntervalOpen}
            items={selectedItems}
            onClose={() => {
              if (!bulkBusy) setBulkIntervalOpen(false);
            }}
            onSubmit={handleBulkIntervalSubmit}
          />
        ) : null}
      </div>
    );
  }

  const icon = getInfraTypeIcon(brick.type, brick.icon);
  const TitleAnimated = CYBER_BRICK_ANIMATED[brick?.type] || null;

  const actionButtons =
    !isComingSoon && !isProLocked ? (
      hasItems ? (
        <button
          type="button"
          className={styles.detailSecondaryBtn}
          onClick={handleConfigure}
          title={preview.editCurrent || preview.configure || "Éditer"}
          aria-label={preview.editCurrent || preview.configure || "Éditer"}
        >
          <Icon icon="mdi:pencil-outline" aria-hidden />
        </button>
      ) : (
        <button
          type="button"
          className={styles.detailPrimaryBtn}
          onClick={handleAdd}
          title={preview.add || "Ajouter"}
          aria-label={preview.add || "Ajouter"}
        >
          <Icon icon="mdi:plus" aria-hidden />
        </button>
      )
    ) : null;

  return (
    <div
      className={`${styles.detailPanel} ${styles.detailPanelMetrics} ${styles.detailPanelMetricsBare}`.trim()}
    >
      <header className={styles.detailHeader}>
        <div
          className={styles.detailHeaderTitleRow}
          onMouseEnter={() => titleAnimRef.current?.startAnimation?.()}
          onMouseLeave={() => titleAnimRef.current?.stopAnimation?.()}
        >
          <span className={styles.detailTitleIcon} aria-hidden>
            <EquipmentHoverIcon
              Animated={TitleAnimated}
              iconify={icon}
              size={20}
              animRef={titleAnimRef}
            />
          </span>
          <h3 className={styles.detailTitle}>{brick.label}</h3>
        </div>
        <div className={styles.detailHeaderActions}>{actionButtons}</div>
      </header>

      {isComingSoon || isProLocked ? (
        <div className={`${styles.detailEmptyCard} ${styles.detailPromoCard}`}>
          <Icon
            icon={isProLocked ? "mdi:crown-outline" : "mdi:rocket-launch-outline"}
            className={styles.detailEmptyCardIcon}
            aria-hidden
          />
          <p className={styles.detailPromoTitle}>
            {isProLocked
              ? preview.proRequired || copy.brick?.proTooltip || "Veritas Pro"
              : preview.comingSoon || copy.brick?.comingSoon || "Bientôt"}
          </p>
          <p className={styles.detailEmptyCardText}>
            {isProLocked
              ? preview.proHint || copy.brick?.proTooltip || "Disponible avec Veritas Pro"
              : preview.comingSoonBody ||
                preview.comingSoonHint ||
                copy.brick?.comingSoonTooltip ||
                "Bientôt disponible"}
          </p>
        </div>
      ) : hasItems ? (
        <ul className={styles.detailList}>
          {items.map((item, index) => {
            const title = getBrickItemTitle(brick.type, item, index);
            const subtitle = getBrickItemSubtitle(brick.type, item);
            return (
              <li
                key={item?.id || item?.companyId || item?.customerId || `${brick.type}-${index}`}
                className={styles.detailListItem}
              >
                <span className={styles.detailListText}>
                  <span className={styles.detailListTitle}>{title}</span>
                  {subtitle ? <span className={styles.detailListMeta}>{subtitle}</span> : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={styles.detailEmptyCard}>
          <Icon icon={icon} className={styles.detailEmptyCardIcon} aria-hidden />
          <p className={styles.detailEmptyCardText}>
            {preview.emptyBody || "Ajoutez une solution pour ce client afin de commencer le suivi."}
          </p>
          <button type="button" className={styles.detailEmptyCardBtn} onClick={handleAdd}>
            <Icon icon="mdi:plus" aria-hidden />
            {preview.emptyAddCta || preview.add || "Ajouter la première solution"}
          </button>
        </div>
      )}
    </div>
  );
}

export default function InfrastructureMap({
  clientId,
  client = null,
  active = true,
  backupInstances = [],
  backupJobs = [],
  antivirusItems = [],
  antispamItems = [],
  domainItems = [],
  domainIntegrationReady = false,
  sslItems = [],
  licenceItems = [],
  tenantInfo = {},
  googleWorkspaceInfo = {},
  campaignItems = [],
  siteFilter = null,
  equipmentRevision = 0,
  selectedType = null,
  onBrickOpen,
  onBrickConfigure,
  onBrickDelete,
  onSynced,
  onNavigate,
  onSyncSsl = null,
  onSyncDomains = null,
  isCommunity = false,
  onLoadingChange,
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => getInfraMapCopy(locale), [locale]);

  useEffect(() => {
    onLoadingChange?.(false);
  }, [clientId, equipmentRevision, onLoadingChange]);

  const filteredBackupInstances = useMemo(
    () => filterBySite(backupInstances, siteFilter),
    [backupInstances, siteFilter],
  );
  const filteredBackupJobs = useMemo(() => {
    if (!siteFilter) return Array.isArray(backupJobs) ? backupJobs : [];
    const allowedIds = new Set(
      filteredBackupInstances.map((instance) => String(instance?.id)).filter(Boolean),
    );
    return (Array.isArray(backupJobs) ? backupJobs : []).filter((job) => {
      if (job?.instanceId != null && allowedIds.has(String(job.instanceId))) return true;
      return matchesSiteFilter(job, siteFilter);
    });
  }, [backupJobs, filteredBackupInstances, siteFilter]);
  const filteredAntivirusItems = useMemo(
    () => filterBySite(antivirusItems, siteFilter),
    [antivirusItems, siteFilter],
  );
  const filteredAntispamItems = useMemo(
    () => filterBySite(antispamItems, siteFilter),
    [antispamItems, siteFilter],
  );
  const filteredDomainItems = useMemo(
    () => filterBySite(domainItems, siteFilter),
    [domainItems, siteFilter],
  );
  const filteredSslItems = useMemo(
    () => filterBySite(sslItems, siteFilter),
    [siteFilter, sslItems],
  );
  const filteredLicenseItems = useMemo(
    () => filterBySite(licenceItems, siteFilter),
    [licenceItems, siteFilter],
  );
  const filteredCampaignItems = useMemo(
    () => filterBySite(campaignItems, siteFilter),
    [campaignItems, siteFilter],
  );
  const filteredTenantInfo = useMemo(() => {
    if (!siteFilter) return tenantInfo;
    return matchesSiteFilter(tenantInfo, siteFilter) ? tenantInfo : {};
  }, [tenantInfo, siteFilter]);

  const groups = useMemo(
    () =>
      buildInfraBrickGroups({
        antivirusItems: filteredAntivirusItems,
        antispamItems: filteredAntispamItems,
        domainItems: filteredDomainItems,
        domainIntegrationReady,
        sslItems: filteredSslItems,
        licenceItems: filteredLicenseItems,
        backupInstances: filteredBackupInstances,
        tenantInfo: filteredTenantInfo,
        googleWorkspaceInfo,
        campaignItems: filteredCampaignItems,
        getBrickGroupLabel: (groupId, fallback) => copy.getBrickGroupLabel(groupId) || fallback,
        getBrickTypeLabel: (type, fallback) => copy.getBrickTypeLabel(type) || fallback,
      }),
    [
      copy,
      domainIntegrationReady,
      filteredAntivirusItems,
      filteredAntispamItems,
      filteredBackupInstances,
      filteredCampaignItems,
      filteredDomainItems,
      filteredLicenseItems,
      filteredSslItems,
      filteredTenantInfo,
      googleWorkspaceInfo,
    ],
  );

  const selectedBrick = useMemo(() => {
    for (const group of groups) {
      const match = group.bricks.find((brick) => brick.type === selectedType);
      if (match) return match;
    }
    return null;
  }, [groups, selectedType]);

  return (
    <div className={`${styles.map} ${styles.mapFill}`}>
      <div className={`${styles.mapShell} ${styles.cyberDetailShell}`}>
        <section
          key={selectedType || "none"}
          className={`${styles.cyberDetail} ${styles.contentFadeUp}`}
          aria-label={copy.preview?.panelAria || "Aperçu du service"}
        >
          <CyberServiceDetailPanel
            brick={selectedBrick}
            client={client}
            active={active}
            copy={copy}
            isCommunity={isCommunity}
            backupJobs={filteredBackupJobs}
            onOpen={onBrickOpen}
            onConfigure={onBrickConfigure}
            onDelete={onBrickDelete}
            onSynced={onSynced}
            onNavigate={onNavigate}
            onSyncSsl={onSyncSsl}
            onSyncDomains={onSyncDomains}
          />
        </section>
      </div>
    </div>
  );
}
