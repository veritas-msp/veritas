import { useState } from "react";
import { Icon } from "@iconify/react";
import enterpriseDetailStyles from "../../EnterprisesPage/EnterpriseDetailPage.module.css";
import DetailActionBar from "../../shared/DetailActionBar/DetailActionBar";
import { isRmmManagedEquipment } from "../rmm/rmmMonitoringUtils";
import EquipmentNotesPanel from "./EquipmentNotesPanel";
import styles from "./EquipmentDetailAside.module.css";

function SidebarSectionHeader({
  title,
  icon = null,
  count = null,
  expanded = false,
  onToggle,
  controlsId,
  actions = null,
  panelStyles,
}) {
  return (
    <div className={panelStyles.sidebarCollapseHeader}>
      <button
        type="button"
        className={panelStyles.sidebarCollapseMain}
        onClick={() => onToggle?.()}
        aria-expanded={expanded}
        aria-controls={controlsId || undefined}
      >
        <span className={panelStyles.sidebarInfoTitle}>
          {icon ? (
            <Icon icon={icon} className={panelStyles.sidebarSectionTitleIcon} aria-hidden />
          ) : null}
          <span className={panelStyles.sidebarSectionTitleText}>{title}</span>
          {count != null ? <span className={panelStyles.sidebarSectionCount}>{count}</span> : null}
        </span>
      </button>
      {actions ? <div className={panelStyles.sidebarHeaderActions}>{actions}</div> : null}
      <button
        type="button"
        className={panelStyles.sidebarCollapseChevronBtn}
        onClick={() => onToggle?.()}
        tabIndex={-1}
        aria-hidden="true"
      >
        <Icon
          icon={expanded ? "mdi:chevron-up" : "mdi:chevron-down"}
          className={panelStyles.sidebarCollapseChevron}
        />
      </button>
    </div>
  );
}

export default function EquipmentDetailAside({
  equipment,
  formData: _formData = {},
  clientSites: _clientSites = [],
  modalClient: _modalClient = null,
  copy,
  checkmkMapping = null,
  remoteAccessAction = null,
  showQuickConnect = false,
  onEdit,
  onDelete,
  onCreateEvent,
  onCreateTicket,
  onOpenEnterprise: _onOpenEnterprise,
  onRemoteAccess,
  onQuickConnect,
  onOpenSupervision,
  onRefreshCheckmk: _onRefreshCheckmk,
  onOpenCheckmkMapping,
  onRmmSync,
  onRmmAgentUpdate,
  onRmmCancelAgentUpdate,
  rmmSyncPending = false,
  rmmUpdateRequested = false,
  rmmSyncRequesting = false,
  rmmUpdateRequesting = false,
  loadingCheckMK: _loadingCheckMK = false,
  associated = [],
  onSubscribe,
  subscribed = false,
  subscribeLoading = false,
  subscribeSaving = false,
  onMaintenance,
  inMaintenance = false,
  showMaintenance = false,
  maintenanceBusy = false,
  maintenanceReason = "",
  maintenanceUntilLabel = "",
  onAlerts,
  showAlerts = false,
  alertsSuspended = false,
  alertsSuspensionType = null,
  alertsStatusLabel = "",
  variant = "full",
  fill = false,
  drawer = null,
}) {
  const s = enterpriseDetailStyles;
  const alertsTone =
    alertsSuspended && alertsSuspensionType === "permanent"
      ? "danger"
      : alertsSuspended
        ? "warning"
        : null;
  const aside = copy.aside || {};
  const hero = copy.hero || {};
  const subscribeCopy = copy.subscribe || {};
  const bar = copy.actionBar || {};
  const [assocExpanded, setAssocExpanded] = useState(true);
  const rmmManaged = isRmmManagedEquipment(equipment);
  const hasRemote = Boolean(remoteAccessAction && onRemoteAccess);

  // Tuiles : accès à distance quand il existe (action principale), ticket, sinon
  // planifier, puis modifier. Le reste va dans « Plus », rangé par thème.
  const tileActions = [
    hasRemote && {
      key: "remote",
      animId: "remote",
      icon: remoteAccessAction.icon || "mdi:remote-desktop",
      label: bar.remote || "À distance",
      title: remoteAccessAction.label || aside.actionRemote || "Accéder à distance",
      onClick: onRemoteAccess,
    },
    onCreateTicket && {
      key: "ticket",
      animId: "ticket",
      icon: "mdi:ticket-outline",
      label: bar.ticket || "Ticket",
      title: bar.ticketTitle || aside.actionTicket,
      onClick: onCreateTicket,
    },
    !hasRemote &&
      onCreateEvent && {
        key: "schedule",
        animId: "schedule",
        icon: "mdi:calendar-check-outline",
        label: bar.schedule || "Planifier",
        title: bar.scheduleTitle || aside.actionEvent,
        onClick: onCreateEvent,
      },
    onEdit && {
      key: "edit",
      animId: "edit",
      icon: "mdi:square-edit-outline",
      label: bar.edit || "Modifier",
      title: bar.editTitle || aside.actionEdit,
      onClick: onEdit,
    },
  ];

  const menuGroups = [
    {
      key: "access",
      title: bar.groupAccess || "Accès",
      items: [
        showQuickConnect &&
          onQuickConnect && {
            key: "qc",
            animId: "qc",
            icon: "mdi:link-variant",
            label: bar.quickConnect || aside.actionQuickConnect,
            hint: bar.quickConnectHint,
            onClick: onQuickConnect,
          },
      ],
    },
    {
      key: "planning",
      title: bar.groupPlanning || "Planning",
      items: [
        hasRemote &&
          onCreateEvent && {
            key: "schedule",
            animId: "schedule",
            icon: "mdi:calendar-check-outline",
            label: bar.scheduleTitle || aside.actionEvent,
            hint: bar.scheduleHint,
            onClick: onCreateEvent,
          },
      ],
    },
    {
      key: "follow",
      title: bar.groupFollow || "Suivi et alertes",
      items: [
        onSubscribe && {
          key: "subscribe",
          animId: "subscribe",
          icon: subscribed ? "mdi:bell-ring-outline" : "mdi:bell-outline",
          label: bar.follow || subscribeCopy.subscribe,
          hint: subscribed ? bar.followingHint : bar.followHint,
          checked: Boolean(subscribed),
          status: subscribed ? bar.following : null,
          onClick: onSubscribe,
          disabled: subscribeLoading || subscribeSaving,
        },
        showAlerts &&
          onAlerts && {
            key: "alerts",
            animId: "alerts",
            icon: "mdi:alarm-light",
            label: bar.alerts || aside.actionAlerts,
            hint: bar.alertsHint,
            status: alertsSuspended ? alertsStatusLabel || null : null,
            statusTone: alertsTone ? "warning" : undefined,
            onClick: onAlerts,
          },
        showMaintenance &&
          onMaintenance && {
            key: "maintenance",
            animId: "maintenance",
            icon: "mdi:traffic-cone",
            label: inMaintenance
              ? bar.endMaintenance || aside.actionEndMaintenance
              : bar.maintenance || aside.actionMaintenance,
            hint: inMaintenance ? bar.endMaintenanceHint : bar.maintenanceHint,
            status: inMaintenance ? bar.inMaintenance : null,
            statusTone: "warning",
            onClick: onMaintenance,
            disabled: maintenanceBusy,
          },
      ],
    },
    {
      key: "rmm",
      title: bar.groupRmm || "Agent RMM",
      items: [
        rmmManaged &&
          onRmmSync && {
            key: "rmm",
            animId: "rmm",
            icon: rmmSyncPending ? "mdi:sync-off" : "mdi:sync",
            label: rmmSyncPending
              ? bar.cancelSync || aside.actionCancelSync
              : bar.sync || aside.actionSync,
            hint: rmmSyncPending ? bar.cancelSyncHint : bar.syncHint,
            status: rmmSyncPending ? bar.pending : null,
            onClick: onRmmSync,
            loading: rmmSyncRequesting,
          },
        rmmManaged &&
          (rmmUpdateRequested ? onRmmCancelAgentUpdate : onRmmAgentUpdate) && {
            key: "rmmUpdate",
            animId: "rmmUpdate",
            icon: rmmUpdateRequested ? "mdi:cloud-off-outline" : "mdi:cloud-download-outline",
            label: rmmUpdateRequested
              ? bar.cancelAgentUpdate || aside.actionCancelAgentUpdate
              : bar.agentUpdate || aside.actionUpdateAgent,
            hint: rmmUpdateRequested ? bar.cancelAgentUpdateHint : bar.agentUpdateHint,
            status: rmmUpdateRequested ? bar.requested : null,
            onClick: rmmUpdateRequested ? onRmmCancelAgentUpdate : onRmmAgentUpdate,
            loading: rmmUpdateRequesting,
          },
      ],
    },
    {
      key: "manage",
      title: bar.groupManage || "Gestion",
      items: [
        onDelete && {
          key: "delete",
          icon: "mdi:trash-can-outline",
          label: bar.delete || aside.actionDelete,
          hint: bar.deleteHint,
          tone: "danger",
          onClick: onDelete,
        },
      ],
    },
  ];

  const checkmkMapped = Boolean(checkmkMapping?.checkmk_host_name);
  const associatedItems = associated.length
    ? associated
    : [
        onOpenCheckmkMapping
          ? {
              key: "supervision",
              icon: checkmkMapped ? "mdi:radar" : "mdi:link-variant-plus",
              title: aside.assocSupervision || "Supervision",
              subtitle: checkmkMapped
                ? checkmkMapping.checkmk_host_name
                : aside.assocSupervisionUnmapped || "Non mappé — cliquer pour configurer",
              status: checkmkMapped ? "ok" : "warn",
              onClick:
                checkmkMapped && onOpenSupervision ? onOpenSupervision : onOpenCheckmkMapping,
            }
          : null,
        rmmManaged
          ? {
              key: "rmm",
              icon: "mdi:remote-desktop",
              title: aside.assocRmm || "Agent RMM",
              subtitle: aside.assocRmmHint || "Inventaire & métriques",
              status: "ok",
            }
          : null,
      ].filter(Boolean);

  const assocHeaderActions = onOpenCheckmkMapping ? (
    <button
      type="button"
      className={styles.assocMappingBtn}
      onClick={(e) => {
        e.stopPropagation();
        onOpenCheckmkMapping();
      }}
      title={
        checkmkMapped
          ? aside.actionMappingCheckmk || hero.mappingCheckmk || "Mapping CheckMK"
          : aside.actionMapCheckmk || hero.mapCheckmk || "Mapper CheckMK"
      }
      aria-label={
        checkmkMapped
          ? aside.actionMappingCheckmk || hero.mappingCheckmk || "Mapping CheckMK"
          : aside.actionMapCheckmk || hero.mapCheckmk || "Mapper CheckMK"
      }
    >
      <Icon icon="simple-icons:checkmk" aria-hidden />
    </button>
  ) : null;

  const quickActionsSection = (
    <DetailActionBar
      className={s.sidebarSection}
      data-guide="equipment-quick-actions"
      ariaLabel={aside.actionsTitle || "Actions"}
      actions={tileActions}
      groups={menuGroups}
      more={{
        label: bar.more || "Plus",
        title: bar.moreTitle || aside.moreActions,
        menuAria: bar.menuAria,
      }}
    />
  );

  const showNotes = variant !== "associatedOnly" && variant !== "quickActionsOnly";
  const maintenanceSection =
    inMaintenance && variant !== "quickActionsOnly" ? (
      <section
        className={`${s.sidebarSection} ${styles.asideSectionFixed} ${styles.maintenanceSection}`.trim()}
        data-guide="equipment-sidebar-maintenance"
        aria-label={aside.maintenanceTitle || hero.maintenanceBadge || "Maintenance"}
      >
        <div className={`${s.sidebarCollapseHeader} ${styles.maintenanceHeader}`.trim()}>
          <div className={styles.maintenanceHeaderMain}>
            <span className={s.sidebarInfoTitle}>
              <Icon
                icon="mdi:traffic-cone"
                className={`${s.sidebarSectionTitleIcon} ${styles.maintenanceSectionIcon}`.trim()}
                aria-hidden
              />
              <span className={s.sidebarSectionTitleText}>
                {aside.maintenanceTitle || hero.maintenanceBadge || "Maintenance"}
              </span>
            </span>
          </div>
          {onMaintenance ? (
            <div className={s.sidebarHeaderActions}>
              <button
                type="button"
                className={styles.maintenanceEndBtn}
                onClick={onMaintenance}
                disabled={maintenanceBusy}
                title={aside.actionEndMaintenance || "Terminer la maintenance"}
              >
                <Icon icon="mdi:check-circle-outline" aria-hidden />
                <span>{aside.actionEndMaintenanceShort || "Terminer"}</span>
              </button>
            </div>
          ) : null}
        </div>
        <div className={`${s.sidebarBody} ${styles.maintenanceBody}`.trim()}>
          <div className={s.sidebarInfoFields}>
            <div className={s.sidebarInfoField}>
              <span className={s.sidebarInfoFieldLabel}>
                {aside.maintenanceReason || hero.maintenanceReasonLabel || "Motif"}
              </span>
              <span className={s.sidebarInfoFieldValue} title={maintenanceReason || undefined}>
                {maintenanceReason || aside.maintenanceReasonNone || "Non renseigné"}
              </span>
            </div>
            <div className={s.sidebarInfoField}>
              <span className={s.sidebarInfoFieldLabel}>
                {aside.maintenanceUntil || "Fin de maintenance"}
              </span>
              <span className={`${s.sidebarInfoFieldValue} ${styles.maintenanceUntilValue}`.trim()}>
                {maintenanceUntilLabel ? (
                  <>
                    <Icon
                      icon="mdi:calendar-clock"
                      className={styles.maintenanceUntilIcon}
                      aria-hidden
                    />
                    {maintenanceUntilLabel}
                  </>
                ) : (
                  aside.maintenanceUntilNone || "Non définie"
                )}
              </span>
            </div>
          </div>
        </div>
      </section>
    ) : null;
  const associatedSection =
    associatedItems.length || assocHeaderActions ? (
      <section
        className={`${s.sidebarSection} ${styles.asideSectionFixed}`.trim()}
        data-guide="equipment-sidebar-associated"
      >
        <SidebarSectionHeader
          title={aside.assocTitle || "Associations"}
          icon="mdi:lan-connect"
          count={associatedItems.length || null}
          expanded={assocExpanded}
          onToggle={() => setAssocExpanded((prev) => !prev)}
          controlsId="equipment-sidebar-associated"
          actions={assocHeaderActions}
          panelStyles={s}
        />
        {assocExpanded ? (
          <div
            className={`${s.sidebarBody} ${styles.assocBody}`.trim()}
            id="equipment-sidebar-associated"
          >
            {associatedItems.length ? (
              <ul className={s.sidebarContactsList}>
                {associatedItems.map((item) => {
                  const body = (
                    <>
                      <div className={s.sidebarContactAvatar} aria-hidden>
                        <Icon icon={item.icon} />
                      </div>
                      <div className={s.sidebarContactBody}>
                        <div className={s.sidebarContactTop}>
                          <div className={s.sidebarContactIdentity}>
                            <span className={s.sidebarContactName}>{item.title}</span>
                            {item.subtitle ? (
                              <span className={s.sidebarContactRole}>{item.subtitle}</span>
                            ) : null}
                          </div>
                          <span
                            className={`${styles.assocStatus} ${styles[`assocStatus_${item.status || "ok"}`] || ""}`.trim()}
                          >
                            {item.status === "warn"
                              ? aside.statusUnmapped || aside.statusWarn || "À mapper"
                              : item.status === "down"
                                ? aside.statusDown || "KO"
                                : aside.statusOk || "OK"}
                          </span>
                        </div>
                      </div>
                    </>
                  );
                  return (
                    <li key={item.key}>
                      {item.onClick ? (
                        <button
                          type="button"
                          className={s.sidebarContactItem}
                          onClick={item.onClick}
                        >
                          {body}
                        </button>
                      ) : (
                        <div className={`${s.sidebarContactItem} ${styles.assocStatic}`.trim()}>
                          {body}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={styles.assocEmpty}>
                {aside.assocEmpty || "Aucune association pour ce matériel."}
              </p>
            )}
          </div>
        ) : null}
      </section>
    ) : null;

  if (variant === "quickActionsOnly") {
    return (
      <aside
        className={`${s.asideStack} ${s.asidePanel} ${fill ? styles.asideStackFill : ""}`.trim()}
      >
        <div className={s.rightSidebarContent}>{quickActionsSection}</div>
      </aside>
    );
  }

  if (variant === "associatedAndNotes" || variant === "associatedOnly") {
    if (!maintenanceSection && !associatedSection && !showNotes) return null;
    return (
      <aside
        className={`${s.asideStack} ${s.asidePanel} ${fill ? `${styles.asideStackFill} ${styles.asidePanelFill}` : ""}`.trim()}
      >
        <div className={`${s.rightSidebarContent} ${fill ? styles.asideContentFill : ""}`.trim()}>
          {maintenanceSection}
          {associatedSection}
          {showNotes ? (
            <div className={styles.notesFill}>
              <EquipmentNotesPanel equipment={equipment} variant="sidebar" defaultExpanded />
            </div>
          ) : null}
        </div>
      </aside>
    );
  }

  return (
    <aside
      id={drawer?.id}
      className={`${s.asideStack} ${s.asidePanel} ${drawer?.className || ""}`.trim()}
      aria-label={aside.sidebarInfo || "Informations"}
      hidden={drawer?.hidden || undefined}
    >
      <div className={s.rightSidebarContent}>
        {quickActionsSection}
        {maintenanceSection}
        {associatedSection}
        {showNotes ? (
          <div className={styles.notesFill}>
            <EquipmentNotesPanel equipment={equipment} variant="sidebar" defaultExpanded />
          </div>
        ) : null}
      </div>
    </aside>
  );
}
