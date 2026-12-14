import { Icon } from "@iconify/react";
import { Card, FindingList, ScoreRing } from "./KpiBlocks";
import { fill } from "./kpiHubI18n";
import { KPI_DOMAINS, formatHoursValue, formatMinutes } from "./kpiInsights";
import styles from "./kpi.module.css";

const DOMAIN_TAB = {
  support: "support",
  prestations: "prestations",
  cyber: "cyber",
  parc: "devices",
  supervision: "supervision",
  reports: "reports",
};

export const DOMAIN_ICON = {
  support: "mdi:headset",
  prestations: "mdi:briefcase-outline",
  cyber: "mdi:shield-lock-outline",
  parc: "mdi:devices",
  supervision: "mdi:monitor-eye",
  reports: "mdi:file-chart-outline",
};

const pctText = (v) => (v === null || v === undefined ? "—" : `${v} %`);

/** Deux lignes de résumé par domaine, communes à la vue d'ensemble et aux rapports. */
export function domainLines(domain, data, hub, t, locale) {
  const L = t.lines;
  const support = data?.support?.cockpit || {};
  const devices = data?.devices?.cockpit || data?.infrastructure?.cockpit || {};
  switch (domain) {
    case "support":
      return [
        fill(L.supportTickets, {
          n: support.volume?.created ?? 0,
          sla: pctText(support.sla?.metPct),
        }),
        fill(L.supportBacklog, {
          n: support.volume?.backlog?.total ?? 0,
          fr: formatHoursValue(support.timing?.firstResponse?.median, locale),
        }),
      ];
    case "prestations": {
      const p = hub?.prestations;
      if (!p?.available) return [];
      return [
        fill(L.prestOpen, { n: p.current?.open ?? 0, late: p.aging?.over90 ?? 0 }),
        fill(L.prestClosed, { n: p.current?.closed ?? 0 }),
      ];
    }
    case "cyber": {
      const c = hub?.cyber;
      if (!c?.available) return [];
      return [
        fill(L.cyberBackups, { pct: pctText(c.backups?.successRate) }),
        fill(L.cyberGaps, { n: c.gaps?.count ?? 0 }),
      ];
    }
    case "parc":
      return [
        fill(L.parcFleet, {
          n: devices.overview?.fleetTotal ?? 0,
          unsup: devices.overview?.unsupervised ?? 0,
        }),
        fill(L.parcWarranty, { n: devices.lifecycle?.warrantyExpired ?? 0 }),
      ];
    case "supervision": {
      const s = hub?.supervision;
      if (!s?.available) return [];
      return [
        fill(L.supActive, { n: s.active?.total ?? 0, crit: s.active?.critical ?? 0 }),
        fill(L.supMttr, { mttr: formatMinutes(s.current?.mttrMedianMinutes, locale) }),
      ];
    }
    case "reports": {
      const r = hub?.reports;
      if (!r?.available) return [];
      return [
        fill(L.repCreated, { n: r.current?.created ?? 0 }),
        r.clientsWithout ? fill(L.repWithout, { n: r.clientsWithout.count }) : "",
      ].filter(Boolean);
    }
    default:
      return [];
  }
}

export default function KpiOverview({
  data,
  hub,
  scores,
  findings,
  headline,
  t,
  locale,
  onOpenTab,
  onGenerate,
}) {
  const to = t.overview;
  const issues = findings.filter((f) => f.level !== "good");
  const good = findings.filter((f) => f.level === "good");
  const count = (level) => findings.filter((f) => f.level === level).length;
  return (
    <div className={styles.stack}>
      <section className={styles.hero}>
        <ScoreRing score={scores.global} size={112} stroke={11} />
        <div>
          <h2 className={styles.heroTitle}>{to.healthTitle}</h2>
          <p className={styles.heroText}>{headline}</p>
          <div className={styles.heroCounts}>
            <span className={styles.countChip}>
              <Icon icon="mdi:alert-circle-outline" className={styles.level_critical} aria-hidden />
              {count("critical")} {to.critical}
            </span>
            <span className={styles.countChip}>
              <Icon icon="mdi:eye-outline" className={styles.level_warning} aria-hidden />
              {count("warning")} {to.warning}
            </span>
            <span className={styles.countChip}>
              <Icon icon="mdi:check-circle-outline" className={styles.level_good} aria-hidden />
              {count("good")} {to.good}
            </span>
          </div>
          <button type="button" className={styles.reportCta} onClick={onGenerate}>
            <Icon icon="mdi:file-document-edit-outline" aria-hidden />
            {to.generate}
          </button>
        </div>
      </section>
      <div className={`${styles.grid3} ${styles.domainGrid}`}>
        {KPI_DOMAINS.map((domain) => (
          <button
            key={domain}
            type="button"
            className={styles.domainCard}
            onClick={() => onOpenTab(DOMAIN_TAB[domain])}
            title={to.open}
          >
            <ScoreRing score={scores[domain]} size={58} stroke={6} />
            <div>
              <div className={styles.domainName}>
                <Icon icon={DOMAIN_ICON[domain]} aria-hidden /> {t.domains[domain]}
              </div>
              <div className={styles.domainLines}>
                {domainLines(domain, data, hub, t, locale).map((line) => (
                  <div key={line}>{line}</div>
                ))}
              </div>
            </div>
          </button>
        ))}
      </div>
      <div
        className={styles.grid2}
        style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)" }}
      >
        <Card icon="mdi:target" title={to.findingsTitle} note={issues.length || null}>
          <FindingList findings={issues} domainLabels={t.domains} emptyLabel={to.findingsEmpty} />
        </Card>
        <Card icon="mdi:trophy-outline" title={to.goodTitle}>
          <FindingList findings={good} domainLabels={t.domains} emptyLabel={t.empty} />
        </Card>
      </div>
    </div>
  );
}
