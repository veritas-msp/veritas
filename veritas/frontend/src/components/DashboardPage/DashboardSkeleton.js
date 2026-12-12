import { SkeletonBone } from "../Misc/Skeleton/PageSkeleton";
import pageStyles from "./DashboardPage.module.css";
import kpi from "./kpi/kpi.module.css";

/**
 * Skeleton du tableau de bord KPI, dessiné avec les classes réelles
 * (kpi.module.css / DashboardPage.module.css) pour garder paddings, grilles et hauteurs.
 */

/** Ligne de texte : garde la hauteur de ligne réelle grâce au caractère invisible. */
function Line({ className = "", width = "60%", height = "0.8rem" }) {
  return (
    <div className={className}>
      <SkeletonBone style={{ display: "inline-block", verticalAlign: "middle", width, height }} />
      {"\u200b"}
    </div>
  );
}

function Ring({ size }) {
  return (
    <SkeletonBone
      className={kpi.scoreRing}
      style={{ width: size, height: size, borderRadius: "999px", flexShrink: 0 }}
    />
  );
}

function CardSkeleton({ lines = 4, bodyMinHeight }) {
  return (
    <section className={kpi.card}>
      <header className={kpi.cardHead}>
        <SkeletonBone style={{ width: "40%", height: "0.8rem" }} />
      </header>
      <div
        className={kpi.cardBody}
        style={bodyMinHeight ? { minHeight: bodyMinHeight } : undefined}
      >
        {Array.from({ length: lines }, (_, index) => (
          <Line key={index} width={`${[86, 72, 64, 78, 58][index % 5]}%`} height="0.75rem" />
        ))}
      </div>
    </section>
  );
}

function OverviewSkeleton() {
  return (
    <div className={kpi.stack}>
      <section className={kpi.hero}>
        <Ring size={112} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <Line className={kpi.heroTitle} width="12rem" height="1.1rem" />
          <Line className={kpi.heroText} width="46%" height="0.8rem" />
          <div className={kpi.heroCounts}>
            {[6.9, 7.25, 6.5].map((width) => (
              <SkeletonBone
                key={width}
                style={{ width: `${width}rem`, height: "1.75rem", borderRadius: "999px" }}
              />
            ))}
          </div>
          <SkeletonBone
            style={{ width: "11rem", height: "2.25rem", marginTop: "0.9rem", borderRadius: "10px" }}
          />
        </div>
      </section>
      <div className={kpi.grid3}>
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className={kpi.domainCard}>
            <Ring size={58} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <Line className={kpi.domainName} width="45%" height="0.8rem" />
              <div className={kpi.domainLines}>
                <Line width="78%" height="0.65rem" />
                <Line width="62%" height="0.65rem" />
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className={kpi.grid2} style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)" }}>
        <CardSkeleton lines={5} bodyMinHeight="12rem" />
        <CardSkeleton lines={2} bodyMinHeight="12rem" />
      </div>
    </div>
  );
}

function TileSkeleton() {
  return (
    <div className={kpi.tile}>
      <div className={kpi.tileTop}>
        <SkeletonBone style={{ width: "55%", height: "0.75rem" }} />
      </div>
      <Line className={kpi.tileValue} width="3.5rem" height="1.4rem" />
      <Line className={kpi.tileFoot} width="45%" height="0.6rem" />
    </div>
  );
}

function DomainSkeleton() {
  return (
    <div className={kpi.stack}>
      <div className={kpi.grid}>
        {Array.from({ length: 4 }, (_, index) => (
          <TileSkeleton key={index} />
        ))}
      </div>
      <div className={`${kpi.grid2} ${kpi.grid}`}>
        <CardSkeleton lines={5} bodyMinHeight="12rem" />
        <CardSkeleton lines={5} bodyMinHeight="12rem" />
      </div>
      <CardSkeleton lines={4} />
    </div>
  );
}

function CockpitSkeleton() {
  return (
    <div className={pageStyles.cockpitLayout}>
      <aside className={pageStyles.cockpitNav} aria-hidden>
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className={pageStyles.cockpitNavItem}>
            <SkeletonBone style={{ width: 18, height: 18, borderRadius: "5px", flexShrink: 0 }} />
            <SkeletonBone style={{ width: `${[62, 48, 56, 70, 44][index]}%`, height: "0.75rem" }} />
          </div>
        ))}
      </aside>
      <div className={pageStyles.cockpitMain}>
        <div className={pageStyles.heroKpiGrid}>
          {Array.from({ length: 10 }, (_, index) => (
            <article key={index} className={pageStyles.heroKpi}>
              <div className={pageStyles.heroKpiTop}>
                <SkeletonBone className={pageStyles.heroKpiIcon} />
              </div>
              <div className={pageStyles.heroKpiValueRow}>
                <SkeletonBone style={{ width: "2.6rem", height: "1.3rem" }} />
              </div>
              <Line className={pageStyles.heroKpiLabel} width="70%" height="0.7rem" />
            </article>
          ))}
        </div>
        <div className={pageStyles.grid2}>
          {[0, 1].map((index) => (
            <article key={index} className={pageStyles.panel}>
              <header className={pageStyles.panelHeader}>
                <div className={pageStyles.panelHeaderMain}>
                  <SkeletonBone style={{ width: "40%", height: "0.85rem" }} />
                </div>
              </header>
              <div className={pageStyles.panelBody}>
                <SkeletonBone style={{ width: "100%", height: "6rem", borderRadius: "10px" }} />
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

const COCKPIT_TABS = new Set(["support", "devices", "enterprise", "knowledge"]);

export default function DashboardSkeleton({ activeTab = "overview", label }) {
  let content = <DomainSkeleton />;
  if (activeTab === "overview") content = <OverviewSkeleton />;
  else if (COCKPIT_TABS.has(activeTab)) content = <CockpitSkeleton />;
  return (
    <div
      className={`${pageStyles.tabStack} ${pageStyles.tabStackFill}`}
      role="status"
      aria-busy="true"
      aria-label={label || undefined}
    >
      {content}
    </div>
  );
}
