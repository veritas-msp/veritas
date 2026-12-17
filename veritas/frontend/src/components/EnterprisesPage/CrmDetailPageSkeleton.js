import layout from "./EnterpriseDetailPage.module.css";
import { uiKitLayoutsStyles as finderKit } from "../UiKit";
import sk from "./CrmDetailPageSkeleton.module.css";
import actionBar from "./EnterpriseActionBar.module.css";

const NAV_LABEL_WIDTHS = ["62%", "48%", "56%", "44%", "52%", "40%", "58%", "46%"];
const SEC_LABEL_WIDTHS = [
  "58%",
  "46%",
  "64%",
  "40%",
  "52%",
  "60%",
  "44%",
  "54%",
  "48%",
  "62%",
  "42%",
];
const ASIDE_TITLE_WIDTHS = ["5.5rem", "6.75rem", "4.75rem", "7.25rem", "6rem", "5.25rem", "6.5rem"];
const TABLE_COL_WIDTHS = ["0.55rem", "62%", "48%", "54%", "40%", "46%"];

/**
 * Shared CRM detail skeleton (entreprise / contact / prestataire).
 * Uses the live page classes (hero, finder, aside) so every box keeps
 * the real paddings and sizes; only the contents are replaced by bones.
 */
export default function CrmDetailPageSkeleton({
  loadingAria = "Chargement…",
  className = "",
  /** Optional real title from navigation — avoids title flash */
  titleHint = "",
  showTitleIcon = true,
  /** Status dot before the title (contacts / prestataires) */
  showTitleStatus = false,
  metaCount = 1,
  /** Real h1 height: 18px when a tag/badge slot is shown, 13px otherwise */
  titleMinHeight = 18,
  tabCount = 7,
  secondaryCount = 6,
  /** "map" | "activity" */
  body = "map",
  showAside = true,
  asideSections = 7,
  asideActionCount = 6,
  /** "icons" (barre d'icônes) | "tiles" (icône + libellé, fiche entreprise) */
  asideActionVariant = "icons",
  /** Per aside section: does the real header show a 22px edit button? */
  asideHeaderActions = [],
  /** Contacts / prestataires headers show a count badge after the title */
  asideTitleCount = false,
}) {
  const tabs = Math.max(0, Number(tabCount) || 0);
  const secondary = Math.max(0, Number(secondaryCount) || 0);
  const sections = Math.max(1, Number(asideSections) || 4);
  const actions = Math.max(0, Number(asideActionCount) || 0);
  const metas = Math.max(0, Number(metaCount) || 0);
  const rootClass = [
    layout.contratDetailPage,
    layout.enterpriseDetailPage,
    className,
    "msp-page-grid",
  ]
    .filter(Boolean)
    .join(" ");

  const mainColumnExtra = body === "activity" ? layout.mainColumnActivity : layout.mainColumnMap;

  const renderTable = (headHeightClass, rowHeightClass) => (
    <div className={sk.tableShell}>
      <div className={`${sk.tableRow} ${headHeightClass}`}>
        {TABLE_COL_WIDTHS.map((w, i) => (
          <span key={i} className={sk.tableCell}>
            <span
              className={`${sk.bone} ${sk.tableHeadBone}`}
              style={{ width: i === 0 ? "0.55rem" : "45%" }}
            />
          </span>
        ))}
      </div>
      {Array.from({ length: 12 }, (_, row) => (
        <div key={row} className={`${sk.tableRow} ${rowHeightClass}`}>
          {TABLE_COL_WIDTHS.map((w, i) => (
            <span key={i} className={sk.tableCell}>
              <span
                className={`${sk.bone} ${i === 0 ? sk.statusDot : sk.tableCellBone}`}
                style={i === 0 ? undefined : { width: w }}
              />
            </span>
          ))}
        </div>
      ))}
    </div>
  );

  const renderPagination = (embedded) => (
    <div className={`${sk.pagination} ${embedded ? sk.paginationEmbedded : ""}`.trim()}>
      <div className={sk.paginationSide}>
        <span className={`${sk.bone} ${sk.paginationText}`} style={{ width: "3.1rem" }} />
        <span className={`${sk.bone} ${sk.paginationSelect}`} />
        <span className={`${sk.bone} ${sk.paginationText}`} style={{ width: "3.25rem" }} />
      </div>
      <div className={sk.paginationSide}>
        <span className={`${sk.bone} ${sk.pageBtn}`} />
        <span className={`${sk.bone} ${sk.paginationText}`} style={{ width: "3.6rem" }} />
        <span className={`${sk.bone} ${sk.pageBtn}`} />
      </div>
    </div>
  );

  const renderBody = () => {
    if (body === "activity") {
      return (
        <div className={layout.activityLayout} aria-hidden>
          <div className={layout.activityUnifiedCard}>
            <section
              className={`${layout.activityUnifiedSection} ${layout.activityUnifiedSectionSolo}`}
            >
              <div className={layout.activityUnifiedBody}>
                <div className={sk.activityToolbar}>
                  <span className={`${sk.bone} ${sk.activitySearch}`} />
                  <span className={`${sk.bone} ${sk.activitySegmented}`} />
                </div>
                <div className={layout.activityTableStack}>
                  {renderTable(sk.headRowActivity, sk.rowActivity)}
                  {renderPagination(true)}
                </div>
              </div>
            </section>
          </div>
        </div>
      );
    }
    /* Default: map / périphériques — toolbar + table */
    return (
      <div className={layout.mapTabStack} aria-hidden>
        <div className={`${layout.panel} ${layout.mapUnifiedCard}`}>
          <section className={layout.mapEquipmentSection}>
            <div className={`${layout.panelBody} ${layout.mapEquipmentBody}`}>
              <div className={sk.mapStack}>
                <div className={sk.mapToolbar}>
                  <span className={`${sk.bone} ${sk.searchBar}`} />
                  <div className={sk.mapToolbarActions}>
                    <span className={`${sk.bone} ${sk.roundBtn}`} />
                    <span className={`${sk.bone} ${sk.roundBtn}`} />
                    <span className={`${sk.bone} ${sk.roundBtn}`} />
                  </div>
                </div>
                {renderTable(sk.headRowMap, sk.rowMap)}
                {renderPagination(false)}
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  };

  const renderTitle = () => (
    <h1 className={layout.heroTitle} style={{ minHeight: titleMinHeight }}>
      {showTitleStatus ? <span className={`${sk.bone} ${sk.statusDot}`} aria-hidden /> : null}
      {titleHint ? (
        <span className={layout.heroTitleName || sk.titleHint}>{titleHint}</span>
      ) : (
        <span className={`${sk.bone} ${sk.titleBar}`} aria-hidden />
      )}
    </h1>
  );

  return (
    <div className={rootClass} aria-busy="true" aria-label={loadingAria}>
      <header className={layout.pageHero}>
        <div className={layout.heroTop}>
          <div className={layout.heroIdentityBlock}>
            <div className={layout.heroIdentityRow}>
              <div className={layout.heroMain}>
                {showTitleIcon ? (
                  <span className={`${sk.bone} ${sk.titleIconHero}`} aria-hidden />
                ) : null}
                <div className={layout.heroText}>{renderTitle()}</div>
              </div>
              {metas > 0 ? (
                <div className={layout.heroMeta} aria-hidden>
                  {Array.from({ length: metas }, (_, i) => (
                    <span key={i} className={`${layout.heroMetaItem} ${layout.heroMetaBlock}`}>
                      <span
                        className={`${sk.bone} ${sk.metaBone}`}
                        style={{ width: i === 0 ? "3.2rem" : "4.9rem" }}
                      />
                      {"\u200b"}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <div className={`${layout.pageBody} ${layout.pageBodyFill}`.trim()}>
        <div className={layout.pageGrid}>
          <main
            className={`${layout.mainColumn} ${layout.mainColumnFinder} ${mainColumnExtra}`.trim()}
          >
            <div className={`${finderKit.finderLayout} ${layout.enterpriseFinderLayout}`}>
              <aside
                className={`${finderKit.finderSidebar} ${layout.enterpriseFinderSidebar}`}
                aria-hidden
              >
                {tabs > 0 ? (
                  <nav className={finderKit.finderPrimary}>
                    {Array.from({ length: tabs }, (_, i) => (
                      <span key={i} className={`${finderKit.finderItem} ${sk.staticItem}`}>
                        <span className={`${finderKit.finderItemIcon} ${sk.bone} ${sk.navIcon}`} />
                        <span className={finderKit.finderItemLabel}>
                          <span
                            className={`${sk.bone} ${sk.inlineText}`}
                            style={{ width: NAV_LABEL_WIDTHS[i % NAV_LABEL_WIDTHS.length] }}
                          />
                          {"\u200b"}
                        </span>
                      </span>
                    ))}
                  </nav>
                ) : null}
                {secondary > 0 ? (
                  <div
                    className={`${finderKit.finderSecondaryShell} ${layout.finderSecondaryShell}`}
                  >
                    <div
                      className={`${finderKit.finderSecondary} ${layout.finderSecondary} ${body === "map" ? sk.secondaryGutter : ""}`.trim()}
                    >
                      <div className={finderKit.finderSecPanel}>
                        <p className={finderKit.finderSecTitle}>
                          <span
                            className={`${sk.bone} ${sk.inlineText}`}
                            style={{ width: "4.5rem" }}
                          />
                          {"\u200b"}
                        </p>
                        <div className={finderKit.finderSecNav}>
                          {Array.from({ length: secondary }, (_, i) => (
                            <span key={i} className={`${finderKit.finderSecItem} ${sk.staticItem}`}>
                              <span
                                className={`${finderKit.finderSecItemIcon} ${sk.bone} ${sk.navIcon}`}
                              />
                              <span className={sk.secLabel}>
                                <span
                                  className={`${sk.bone} ${sk.inlineText}`}
                                  style={{ width: SEC_LABEL_WIDTHS[i % SEC_LABEL_WIDTHS.length] }}
                                />
                                {"\u200b"}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}
              </aside>
              <div className={`${finderKit.finderContent} ${layout.enterpriseFinderContent}`}>
                {renderBody()}
              </div>
            </div>
          </main>

          {showAside ? (
            <aside className={`${layout.asideStack} ${layout.asidePanel}`} aria-hidden>
              <div className={layout.rightSidebarContent}>
                {actions > 0 && asideActionVariant === "tiles" ? (
                  <section className={`${layout.sidebarSection} ${actionBar.actionBarSection}`}>
                    <div className={actionBar.bar} style={{ "--action-count": actions }}>
                      {Array.from({ length: actions }, (_, i) => (
                        <span key={i} className={sk.asideActionTile}>
                          <span className={`${sk.bone} ${sk.asideActionTileIcon}`} />
                          <span className={`${sk.bone} ${sk.asideActionTileLabel}`} />
                        </span>
                      ))}
                    </div>
                  </section>
                ) : actions > 0 ? (
                  <section
                    className={`${layout.sidebarSection} ${layout.sidebarActionToolbarSection}`}
                  >
                    <div className={layout.sidebarActionToolbar}>
                      {Array.from({ length: actions }, (_, i) => (
                        <span key={i} className={layout.sidebarActionIconBtn}>
                          <span className={`${sk.bone} ${sk.asideActionBtn}`} />
                        </span>
                      ))}
                    </div>
                  </section>
                ) : null}
                {Array.from({ length: sections }, (_, i) => (
                  <section key={i} className={layout.sidebarSection}>
                    <div className={layout.sidebarCollapseHeader}>
                      <span className={layout.sidebarCollapseMain}>
                        <span className={layout.sidebarInfoTitle}>
                          <span
                            className={`${sk.bone} ${sk.asideTitle}`}
                            style={{ width: ASIDE_TITLE_WIDTHS[i % ASIDE_TITLE_WIDTHS.length] }}
                          />
                          {asideTitleCount ? (
                            <span className={`${sk.bone} ${sk.asideTitleCount}`} />
                          ) : null}
                        </span>
                      </span>
                      {asideHeaderActions[i] ? (
                        <span className={layout.sidebarHeaderActions}>
                          <span className={`${sk.bone} ${sk.asideHeaderAction}`} />
                        </span>
                      ) : null}
                      <span className={layout.sidebarCollapseChevronBtn}>
                        <span className={`${sk.bone} ${sk.asideChevron}`} />
                      </span>
                    </div>
                  </section>
                ))}
              </div>
            </aside>
          ) : null}
        </div>
      </div>
    </div>
  );
}
