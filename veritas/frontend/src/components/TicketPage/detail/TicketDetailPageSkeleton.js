import { Icon } from "@iconify/react";
import layout from "../../EnterprisesPage/EnterprisesPage.module.css";
import heroStyles from "../../EnterprisesPage/EnterpriseDetailPage.module.css";
import fs from "../create/TicketCreatePage.module.css";
import td from "./TicketDetailPage.module.css";
import sales from "../sales/TicketSalesDetailPage.module.css";
import sk from "./TicketDetailPageSkeleton.module.css";
import actionBar from "../../shared/DetailActionBar/DetailActionBar.module.css";

function Bone({ className = "", style }) {
  return <span className={`${sk.bone} ${className}`.trim()} style={style} aria-hidden />;
}

/** Texte sur une ligne : garde la hauteur de ligne réelle de la classe parente. */
function TextBone({ className = "", width = "50%", height = "0.65rem" }) {
  return (
    <span className={className}>
      <Bone className={sk.inlineBone} style={{ width, height }} />
      {"\u200b"}
    </span>
  );
}

/** En-tête de section réel (sidebarSection / sidebarInfoHeader). */
function SectionHeader({ width = "5.5rem" }) {
  return (
    <div className={heroStyles.sidebarInfoHeader}>
      <TextBone className={heroStyles.sidebarInfoTitle} width={width} height="0.6rem" />
    </div>
  );
}

/** Panneau gauche « Propriétés » : libellé + contrôle de 34px, comme les vrais champs. */
function PropertiesSection({ fields = 9 }) {
  return (
    <section className={`${heroStyles.sidebarSection} ${td.paneSectionOverflow}`}>
      <SectionHeader width="5.5rem" />
      <div
        className={`${heroStyles.sidebarBody} ${td.rightPaneSectionBody} ${td.leftPanePropertiesBody} ${fs.settingsPanel}`}
      >
        {Array.from({ length: fields }, (_, index) => (
          <div key={index} className={fs.equipmentField}>
            <TextBone
              className={fs.equipmentFieldLabel}
              width={`${[4.6, 2.4, 3.6, 3.8, 2.6, 2.2, 4.2, 3.2, 3.4][index % 9]}rem`}
              height="0.6rem"
            />
            <Bone className={sk.fieldInput} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** Barre d'actions en tête du panneau droit (mêmes dimensions que DetailActionBar). */
function ActionBarBones({ count = 3 }) {
  return (
    <section className={`${heroStyles.sidebarSection} ${actionBar.actionBarSection}`}>
      <div className={actionBar.bar} style={{ "--action-count": count }}>
        {Array.from({ length: count }, (_, index) => (
          <span key={index} className={sk.actionTile}>
            <Bone className={sk.actionTileIcon} />
            <Bone className={sk.actionTileLabel} />
          </span>
        ))}
      </div>
    </section>
  );
}

/** Panneau droit : barre d'actions, 1 section ouverte (canal) puis des en-têtes repliés. */
function ContextSections() {
  return (
    <>
      <ActionBarBones />
      <section className={heroStyles.sidebarSection}>
        <SectionHeader width="3.4rem" />
        <div className={`${heroStyles.sidebarBody} ${td.rightPaneSectionBody}`}>
          <Bone className={sk.channelBar} />
        </div>
      </section>
      {[4.2, 4.6, 4.2, 5.2, 5.6].map((width, index) => (
        <section key={index} className={heroStyles.sidebarSection}>
          <div className={heroStyles.sidebarCollapseHeader}>
            <TextBone
              className={heroStyles.sidebarInfoTitle}
              width={`${width}rem`}
              height="0.6rem"
            />
          </div>
        </section>
      ))}
    </>
  );
}

/** Panneau droit prestation : barre d'actions, tâches, statistiques, boutons de rapport. */
function SalesContextSections() {
  return (
    <>
      <ActionBarBones />
      <section className={`${heroStyles.sidebarSection} ${sales.sideTasksSection}`}>
        <div className={sales.tasksInSide}>
          <TextBone width="6rem" height="0.7rem" />
          {[0, 1, 2].map((index) => (
            <Bone key={index} className={sk.contextBody} style={{ minHeight: "3.2rem" }} />
          ))}
        </div>
      </section>
      <section className={heroStyles.sidebarSection}>
        <div className={heroStyles.sidebarInfoHeader}>
          <span className={heroStyles.sidebarInfoTitle}>
            <Bone className={sk.inlineBone} style={{ width: "5.5rem", height: "0.6rem" }} />
            <Bone className={sk.sectionCount} />
          </span>
        </div>
        <div className={`${heroStyles.sidebarBody} ${td.rightPaneSectionBody}`}>
          <Bone className={sk.contextBody} />
        </div>
      </section>
      <div className={sales.reportActions}>
        <Bone className={`${sk.footerBtn} ${sk.reportBtn}`} />
        <Bone className={`${sk.footerBtn} ${sk.reportBtn}`} />
      </div>
    </>
  );
}

/**
 * Skeleton aligned with TicketDetail / TicketSalesDetail layouts
 * to avoid visual jumps while loading.
 */
export default function TicketDetailPageSkeleton({
  variant = "support",
  loadingAria = "Chargement…",
  onBack,
  backAria = "Retour",
}) {
  const isSales = variant === "sales";

  return (
    <div
      className={`${layout.page} ${td.ticketDetailPage} ${isSales ? sales.page : ""} msp-page-grid`.trim()}
      aria-busy="true"
      aria-label={loadingAria}
    >
      <div className={`${layout.shell} ${layout.shellWide} ${layout.shellFull} ${td.shell}`}>
        <header className={`${td.ticketChromeBar} ${td.ticketHeaderBar}`}>
          <button
            type="button"
            className={td.ticketHeaderIconBtn}
            onClick={onBack}
            aria-label={backAria}
            disabled={!onBack}
          >
            <Icon icon="mdi:arrow-left" aria-hidden />
          </button>
          <div className={td.ticketHeroTrack} aria-hidden>
            <Bone className={sk.familyIcon} />
            <Bone className={sk.numberBar} />
            <span className={td.ticketHeroSep}>|</span>
            <div className={td.ticketHeroLead}>
              <Bone className={sk.titleBar} />
              <div className={td.ticketHeroAfter}>
                <span className={td.ticketHeroSep}>|</span>
                <Bone className={isSales ? sk.badgePillSm : sk.badgePill} />
                {isSales ? (
                  <>
                    <span className={td.ticketHeroSep}>|</span>
                    <Bone className={`${sk.badgePillSm} ${sk.badgePillWide}`} />
                  </>
                ) : null}
              </div>
            </div>
          </div>
          {isSales ? null : (
            <div className={td.ticketHeaderRight} aria-hidden>
              <div className={sk.headerNavGroup}>
                <Bone className={sk.headerIcon} />
                <Bone className={sk.headerNavPos} />
                <Bone className={sk.headerIcon} />
              </div>
              <Bone className={sk.headerIcon} />
              <Bone className={sk.headerIcon} />
              <Bone className={sk.headerIcon} />
            </div>
          )}
        </header>

        <div className={td.workspace}>
          <div className={`${td.layout} ${isSales ? sales.layout : ""}`.trim()}>
            <aside className={`${td.leftPane} ${heroStyles.rightSidebarContent}`} aria-hidden>
              <PropertiesSection fields={isSales ? 15 : 12} />
            </aside>

            <section
              className={`${td.centerPane} ${isSales ? sales.centerPane : ""}`.trim()}
              aria-hidden
            >
              {isSales ? (
                <div className={sales.centerStack}>
                  <div className={sales.requestCard}>
                    <div className={sales.requestHead}>
                      <span className={sales.requestToggle}>
                        <Bone className={sk.centerTabIcon} />
                        <TextBone width="4rem" height="0.65rem" />
                        <TextBone width="9rem" height="0.55rem" />
                      </span>
                    </div>
                  </div>
                  <div className={sales.chatCard}>
                    <div className={td.chatPanelRoot}>
                      <div className={td.timelineWrap}>
                        <div className={td.timeline} style={{ alignItems: "flex-start" }}>
                          <div className={sk.chatBubbleRow}>
                            <Bone className={sk.chatAvatar} />
                            <Bone className={`${sk.chatBubble} ${sk.chatBubbleTall}`} />
                          </div>
                          <div className={`${sk.chatBubbleRow} ${sk.chatBubbleRowOut}`}>
                            <Bone className={sk.chatAvatar} />
                            <Bone className={sk.chatBubble} />
                          </div>
                        </div>
                      </div>
                      <div className={td.replyBox}>
                        <div className={td.replyTopBar}>
                          <Bone className={sk.replyControls} />
                          <Bone className={sk.replyModeBtn} />
                        </div>
                        <div className={td.editor}>
                          <Bone className={sk.editorFill} />
                        </div>
                      </div>
                      <div className={td.chatPanelFooter}>
                        <div className={td.footerSubmitActions}>
                          <Bone className={`${sk.footerBtn} ${sk.footerBtnValidation}`} />
                          <Bone className={`${sk.footerBtn} ${sk.footerBtnSend}`} />
                          <Bone className={`${sk.footerBtn} ${sk.footerBtnSquare}`} />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className={td.timelineWrap}>
                    <div className={td.timeline} style={{ alignItems: "flex-start" }}>
                      <div className={sk.chatBubbleRow}>
                        <Bone className={sk.chatAvatar} />
                        <Bone className={`${sk.chatBubble} ${sk.chatBubbleTall}`} />
                      </div>
                      <div className={`${sk.chatBubbleRow} ${sk.chatBubbleRowOut}`}>
                        <Bone className={sk.chatAvatar} />
                        <Bone className={sk.chatBubble} />
                      </div>
                      <div className={sk.chatBubbleRow}>
                        <Bone className={sk.chatAvatar} />
                        <Bone className={sk.chatBubble} />
                      </div>
                      <div className={`${sk.chatBubbleRow} ${sk.chatBubbleRowOut}`}>
                        <Bone className={sk.chatAvatar} />
                        <Bone className={sk.chatBubble} />
                      </div>
                    </div>
                  </div>
                  <div className={`${td.replyBox} ${td.replyBoxCollapsed}`}>
                    <div className={td.replyTopBar}>
                      <Bone className={sk.replySummary} />
                      <Bone className={sk.replyModeBtn} />
                    </div>
                  </div>
                </>
              )}
            </section>

            <aside
              className={`${td.rightPane} ${heroStyles.rightSidebarContent} ${isSales ? sales.rightPane : ""}`.trim()}
              aria-hidden
            >
              {isSales ? <SalesContextSections /> : <ContextSections />}
            </aside>
          </div>

          {!isSales ? (
            <div className={`${td.ticketChromeBar} ${td.footerBar}`} aria-hidden>
              <div className={td.footerLeft}>
                <div className={td.footerMacroWrap}>
                  <Bone className={sk.footerMacroIcon} />
                  <Bone className={sk.footerBtn} />
                  <Bone className={`${sk.footerBtn} ${sk.footerBtnSm}`} />
                </div>
              </div>
              <div className={td.footerRight}>
                <div className={sk.footerActions}>
                  <Bone className={`${sk.footerBtn} ${sk.footerBtnWide}`} />
                  <Bone className={`${sk.footerBtn} ${sk.footerBtnSubmit}`} />
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
