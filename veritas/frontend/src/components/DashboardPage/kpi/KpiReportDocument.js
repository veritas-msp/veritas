/**
 * Corps du rapport KPI (aperçu et PDF). Chaque bloc porte `data-kpi-block` : la pagination
 * (`paginateReport`) repousse sur la page suivante tout bloc qui chevaucherait une fin de
 * page, pour que le PDF ne coupe jamais un tableau ou un graphique en deux.
 */
import { Icon } from "@iconify/react";
import { ScoreRing, TrendChart, mergeSeries } from "./KpiBlocks";
import { domainLines } from "./KpiOverview";
import { formatHoursValue, formatMinutes, scoreLevel } from "./kpiInsights";
import styles from "./kpiReport.module.css";

export const PAGE_WIDTH_PX = 794;
export const PAGE_HEIGHT_PX = Math.round((PAGE_WIDTH_PX * 297) / 210);
const PAGE_TOP_GAP = 28;
const CHART_WIDTH = 690;

/** Repousse les blocs qui traversent une fin de page A4 (mesures à 794 px de large). */
export function paginateReport(root) {
  if (!root) return 0;
  const blocks = [...root.querySelectorAll("[data-kpi-block]")];
  blocks.forEach((b) => {
    b.style.marginTop = "";
  });
  let breaks = 0;
  for (const block of blocks) {
    const rootTop = root.getBoundingClientRect().top;
    const rect = block.getBoundingClientRect();
    const top = rect.top - rootTop;
    const bottom = top + rect.height;
    if (rect.height >= PAGE_HEIGHT_PX * 0.92) continue;
    const page = Math.floor(top / PAGE_HEIGHT_PX);
    const endPage = Math.floor((bottom - 1) / PAGE_HEIGHT_PX);
    const forceBreak =
      block.getAttribute("data-kpi-block") === "section" &&
      top % PAGE_HEIGHT_PX > PAGE_HEIGHT_PX * 0.8;
    if (endPage > page || forceBreak) {
      const nextStart = (page + 1) * PAGE_HEIGHT_PX;
      const current = parseFloat(getComputedStyle(block).marginTop) || 0;
      block.style.marginTop = `${current + (nextStart - top) + PAGE_TOP_GAP}px`;
      breaks += 1;
    }
  }
  return breaks;
}

const pct = (v) => (v === null || v === undefined ? "—" : `${v} %`);
const num = (v, localeTag) =>
  v === null || v === undefined || !Number.isFinite(Number(v))
    ? "—"
    : Number(v).toLocaleString(localeTag, { maximumFractionDigits: 1 });

function DeltaCell({ value, invert }) {
  if (value === null || value === undefined || !Number.isFinite(Number(value)))
    return <td className={styles.num}>—</td>;
  const v = Number(value);
  const good = invert ? v < 0 : v > 0;
  const cls = Math.abs(v) < 0.5 ? "" : good ? styles.up : styles.down;
  return (
    <td className={`${styles.num} ${cls}`}>
      {v > 0 ? "+" : ""}
      {Math.round(v)} %
    </td>
  );
}

function FiguresTable({ rows, t, showComparison }) {
  const visible = rows.filter((r) => r && r.value !== undefined);
  if (!visible.length) return <p className={styles.muted}>{t.doc.noData}</p>;
  const withPrev =
    showComparison && visible.some((r) => r.previous !== undefined || r.delta !== undefined);
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th>{t.doc.keyFigures}</th>
          <th className={styles.num}>{t.doc.period}</th>
          {withPrev ? <th className={styles.num}>{t.doc.previous}</th> : null}
          {withPrev ? <th className={styles.num}>{t.doc.evolution}</th> : null}
        </tr>
      </thead>
      <tbody>
        {visible.map((r) => (
          <tr key={r.label}>
            <td>{r.label}</td>
            <td className={`${styles.num} ${styles.strong}`}>{r.value}</td>
            {withPrev ? <td className={styles.num}>{r.previous ?? "—"}</td> : null}
            {withPrev ? <DeltaCell value={r.delta} invert={r.invert} /> : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MiniList({ title, items, labelFor = (k) => k, max = 6 }) {
  const list = (items || []).slice(0, max);
  if (!list.length) return null;
  const top = Math.max(...list.map((i) => Number(i.value) || 0), 1);
  return (
    <div className={styles.miniList}>
      <h4>{title}</h4>
      {list.map((i) => (
        <div key={i.key} className={styles.miniRow}>
          <span className={styles.miniLabel}>{labelFor(i.key)}</span>
          <span className={styles.miniBar}>
            <span style={{ width: `${Math.max(3, ((Number(i.value) || 0) / top) * 100)}%` }} />
          </span>
          <span className={styles.num}>{i.value}</span>
        </div>
      ))}
    </div>
  );
}

function FindingBlock({ f, t }) {
  return (
    <div className={`${styles.finding} ${styles[`f_${f.level}`]}`} data-kpi-block="item">
      <div className={styles.findingTitle}>
        {f.title}
        <span className={styles.findingDomain}>{t.domains[f.domain]}</span>
      </div>
      {f.detail ? <div className={styles.findingDetail}>{f.detail}</div> : null}
      {f.action ? (
        <div className={styles.findingAction}>
          <strong>{t.doc.recommendation} :</strong> {f.action}
        </div>
      ) : null}
    </div>
  );
}

function DomainSection({ domain, children, t, score, data, hub, locale }) {
  return (
    <section className={styles.section}>
      <header className={styles.sectionHead} data-kpi-block="section">
        <ScoreRing score={score} size={46} stroke={5} />
        <div>
          <h3>{t.domains[domain]}</h3>
          <p>{domainLines(domain, data, hub, t, locale).join(" · ")}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

export default function KpiReportDocument({
  data,
  hub,
  scores,
  findings,
  headline,
  t,
  locale,
  localeTag,
  options,
  periodText,
}) {
  const {
    template,
    sections,
    showFindings,
    showCharts,
    showComparison,
    showDetails,
    title,
    comment,
  } = options;
  const isClient = template === "client";
  const support = data?.support?.cockpit || {};
  const devices = data?.devices?.cockpit || data?.infrastructure?.cockpit || {};
  const satisfaction = data?.support?.satisfaction || {};
  const p = hub?.prestations;
  const c = hub?.cyber;
  const s = hub?.supervision;
  const r = hub?.reports;
  const visibleFindings = findings.filter((f) => sections.includes(f.domain));
  const concise = template === "executive";
  const allIssues = visibleFindings.filter((f) => f.level === "critical" || f.level === "warning");
  const issues = concise ? allIssues.slice(0, 5) : allIssues;
  const infos = concise ? [] : visibleFindings.filter((f) => f.level === "info");
  const strengths = visibleFindings.filter((f) => f.level === "good").slice(0, concise ? 3 : 10);
  const nextSteps = [...new Set(allIssues.map((f) => f.action).filter(Boolean))].slice(
    0,
    concise ? 5 : 8,
  );
  const has = (d) => sections.includes(d);
  const levelText = (score) => {
    const lvl = scoreLevel(score);
    return { good: "●", warning: "●", critical: "●", none: "○" }[lvl];
  };

  return (
    <div className={styles.doc}>
      <div className={styles.cover} data-kpi-block="item">
        <div className={styles.kicker}>{t.studio.templates[template]?.label}</div>
        <h1>{title}</h1>
        <div className={styles.coverMeta}>
          <span>
            <Icon icon="mdi:calendar-range" aria-hidden /> {periodText}
          </span>
          <span>
            <Icon icon="mdi:domain" aria-hidden /> {hub?.filters?.clientName || t.studio.scopeAll}
          </span>
        </div>
        {comment ? <p className={styles.comment}>{comment}</p> : null}
      </div>

      <section className={styles.section}>
        <h2 data-kpi-block="section">{t.doc.summary}</h2>
        <div className={styles.summary} data-kpi-block="item">
          <div className={styles.summaryScore}>
            <ScoreRing score={scores.global} size={104} stroke={10} />
            <span>{t.doc.globalScore}</span>
          </div>
          <div className={styles.summaryText}>
            <p className={styles.headline}>{headline}</p>
            <table className={styles.table}>
              <tbody>
                {sections.map((d) => (
                  <tr key={d}>
                    <td>
                      <span className={styles[`lvl_${scoreLevel(scores[d])}`]}>
                        {levelText(scores[d])}
                      </span>{" "}
                      {t.domains[d]}
                    </td>
                    <td className={`${styles.num} ${styles.strong}`}>
                      {scores[d] == null ? "—" : `${scores[d]} / 100`}
                    </td>
                    <td className={styles.muted}>
                      {domainLines(d, data, hub, t, locale)[0] || ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {showFindings && issues.length ? (
        <section className={styles.section}>
          <h2 data-kpi-block="section">{t.doc.priorities}</h2>
          {issues.map((f, i) => (
            <FindingBlock key={`i${i}`} f={f} t={t} />
          ))}
          {infos.map((f, i) => (
            <FindingBlock key={`n${i}`} f={f} t={t} />
          ))}
        </section>
      ) : null}
      {showFindings && strengths.length ? (
        <section className={styles.section}>
          <h2 data-kpi-block="section">{t.doc.strengths}</h2>
          {strengths.map((f, i) => (
            <FindingBlock key={`g${i}`} f={f} t={t} />
          ))}
        </section>
      ) : null}

      {has("support") ? (
        <DomainSection
          domain="support"
          t={t}
          score={scores.support}
          data={data}
          hub={hub}
          locale={locale}
        >
          <div data-kpi-block="item">
            <FiguresTable
              t={t}
              showComparison={showComparison}
              rows={[
                {
                  label: t.doc.tickets,
                  value: num(support.volume?.created, localeTag),
                  delta: support.deltas?.createdPct,
                },
                {
                  label: t.doc.ticketsClosed,
                  value: num(support.volume?.closed, localeTag),
                  delta: support.deltas?.closedPct,
                },
                { label: t.doc.sla, value: pct(support.sla?.metPct) },
                {
                  label: t.doc.firstResponse,
                  value: formatHoursValue(support.timing?.firstResponse?.median, locale),
                },
                {
                  label: t.doc.resolution,
                  value: formatHoursValue(support.timing?.resolution?.median, locale),
                },
                { label: t.doc.backlog, value: num(support.volume?.backlog?.total, localeTag) },
                { label: t.doc.backlogOld, value: num(support.volume?.backlog?.over30, localeTag) },
                { label: t.doc.reopen, value: pct(support.volume?.reopenRate) },
                satisfaction.responses
                  ? {
                      label: t.doc.satisfaction,
                      value: `${num(satisfaction.avgRating, localeTag)} / 5 (${satisfaction.responses})`,
                    }
                  : null,
              ]}
            />
          </div>
          {showCharts && support.volume?.createdResolved?.length ? (
            <div className={styles.chart} data-kpi-block="item">
              <TrendChart
                width={CHART_WIDTH}
                height={170}
                rows={support.volume.createdResolved.map((row) => ({
                  bucket: row.period,
                  created: row.created,
                  resolved: row.resolved,
                }))}
                keys={["created", "resolved"]}
                bucket="month"
                localeTag={localeTag}
                bars
              />
            </div>
          ) : null}
          {showDetails ? (
            <div className={styles.twoCols} data-kpi-block="item">
              <MiniList
                title={t.domains.support}
                items={(support.categories || []).map((cat) => ({
                  key: cat.label || cat.key,
                  value: cat.count,
                }))}
              />
              {!isClient ? (
                <MiniList
                  title={t.reports.byClient}
                  items={(support.clients || []).map((cl) => ({
                    key: cl.label || cl.name,
                    value: cl.tickets,
                  }))}
                />
              ) : null}
            </div>
          ) : null}
        </DomainSection>
      ) : null}

      {has("prestations") && p?.available ? (
        <DomainSection
          domain="prestations"
          t={t}
          score={scores.prestations}
          data={data}
          hub={hub}
          locale={locale}
        >
          <div data-kpi-block="item">
            <FiguresTable
              t={t}
              showComparison={showComparison}
              rows={[
                {
                  label: t.prestations.created,
                  value: num(p.current?.created, localeTag),
                  previous: num(p.previous?.created, localeTag),
                  delta: p.deltas?.created,
                },
                {
                  label: t.prestations.closed,
                  value: num(p.current?.closed, localeTag),
                  previous: num(p.previous?.closed, localeTag),
                  delta: p.deltas?.closed,
                },
                { label: t.prestations.open, value: num(p.current?.open, localeTag) },
                {
                  label: t.prestations.lead,
                  value:
                    p.current?.avgLeadDays == null
                      ? "—"
                      : `${p.current.avgLeadDays} ${t.prestations.days}`,
                  previous:
                    p.previous?.avgLeadDays == null
                      ? "—"
                      : `${p.previous.avgLeadDays} ${t.prestations.days}`,
                  delta: p.deltas?.avgLeadDays,
                  invert: true,
                },
                { label: t.prestations.tasks, value: pct(p.tasks?.percent) },
                p.credits
                  ? { label: t.prestations.creditsUsed, value: num(p.credits.used, localeTag) }
                  : null,
                p.credits?.remaining != null
                  ? {
                      label: t.prestations.creditsLeft,
                      value: `${p.credits.remaining} / ${p.credits.initial}`,
                    }
                  : null,
                p.planning
                  ? {
                      label: t.prestations.planningEvents,
                      value: `${p.planning.events} (${p.planning.hours} h)`,
                    }
                  : null,
              ]}
            />
          </div>
          {showCharts ? (
            <div className={styles.chart} data-kpi-block="item">
              <TrendChart
                width={CHART_WIDTH}
                height={160}
                rows={mergeSeries({ created: p.trend?.created, closed: p.trend?.closed })}
                keys={["created", "closed"]}
                bucket={p.trend?.bucket}
                localeTag={localeTag}
                emptyLabel={t.doc.noData}
                bars
              />
            </div>
          ) : null}
          {showDetails && p.oldest?.length ? (
            <div data-kpi-block="item">
              <h4 className={styles.h4}>{t.prestations.oldest}</h4>
              <table className={styles.table}>
                <tbody>
                  {p.oldest.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {row.number ? `${row.number} · ` : ""}
                        {row.title}
                      </td>
                      {!isClient ? <td>{row.client}</td> : null}
                      <td className={styles.num}>
                        {row.ageDays} {t.prestations.days}
                      </td>
                      <td className={styles.num}>
                        {row.progress == null ? "—" : `${row.progress} %`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </DomainSection>
      ) : null}

      {has("cyber") && c?.available ? (
        <DomainSection
          domain="cyber"
          t={t}
          score={scores.cyber}
          data={data}
          hub={hub}
          locale={locale}
        >
          <div className={styles.twoCols} data-kpi-block="item">
            <FiguresTable
              t={t}
              showComparison={false}
              rows={[
                { label: t.cyber.backups, value: pct(c.backups?.successRate) },
                { label: t.cyber.backupAlerts, value: num(c.backupAlerts, localeTag) },
                { label: t.cyber.gaps, value: num(c.gaps?.count, localeTag) },
                c.certificates
                  ? {
                      label: `${t.cyber.certificates} · ${t.cyber.within30}`,
                      value: (c.certificates.expired || 0) + (c.certificates.within30 || 0),
                    }
                  : null,
                c.domains
                  ? {
                      label: `${t.cyber.domains} · ${t.cyber.within30}`,
                      value: (c.domains.expired || 0) + (c.domains.within30 || 0),
                    }
                  : null,
                c.campaigns ? { label: t.cyber.campaignsActive, value: c.campaigns.active } : null,
              ]}
            />
            <MiniList
              title={t.cyber.coverage}
              items={(c.coverage || []).map((row) => ({
                key: t.cyber.coverageKeys[row.key] || row.key,
                value: row.total ? Math.round((row.covered / row.total) * 100) : 0,
              }))}
            />
          </div>
          {showDetails && c.backups?.worst?.length ? (
            <div data-kpi-block="item">
              <h4 className={styles.h4}>{t.cyber.worst}</h4>
              <table className={styles.table}>
                <tbody>
                  {c.backups.worst.map((w) => (
                    <tr key={`${w.name}-${w.client}`}>
                      <td>{w.name}</td>
                      {!isClient ? <td>{w.client}</td> : null}
                      <td className={styles.num}>
                        {w.hours == null ? t.cyber.never : `${w.hours} ${t.cyber.hours}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </DomainSection>
      ) : null}

      {has("parc") ? (
        <DomainSection
          domain="parc"
          t={t}
          score={scores.parc}
          data={data}
          hub={hub}
          locale={locale}
        >
          <div className={styles.twoCols} data-kpi-block="item">
            <FiguresTable
              t={t}
              showComparison={false}
              rows={[
                { label: t.doc.fleet, value: num(devices.overview?.fleetTotal, localeTag) },
                {
                  label: t.doc.healthParc,
                  value:
                    devices.overview?.healthScore == null
                      ? "—"
                      : `${devices.overview.healthScore} / 100`,
                },
                { label: t.doc.offline, value: num(devices.overview?.offline, localeTag) },
                {
                  label: t.doc.unsupervised,
                  value: num(devices.overview?.unsupervised, localeTag),
                },
                {
                  label: t.doc.warrantyExpired,
                  value: num(devices.lifecycle?.warrantyExpired, localeTag),
                },
                { label: t.doc.renewal12, value: num(devices.renewalHorizon?.months12, localeTag) },
              ]}
            />
            <MiniList
              title={t.doc.fleet}
              items={(devices.overview?.byType || []).map((row) => ({
                key: row.label || row.key,
                value: row.value,
              }))}
            />
          </div>
        </DomainSection>
      ) : null}

      {has("supervision") && s?.available ? (
        <DomainSection
          domain="supervision"
          t={t}
          score={scores.supervision}
          data={data}
          hub={hub}
          locale={locale}
        >
          <div data-kpi-block="item">
            <FiguresTable
              t={t}
              showComparison={showComparison}
              rows={[
                {
                  label: t.supervision.created,
                  value: num(s.current?.created, localeTag),
                  previous: num(s.previous?.created, localeTag),
                  delta: s.deltas?.created,
                  invert: true,
                },
                {
                  label: t.supervision.criticalSeries,
                  value: num(s.current?.critical, localeTag),
                  previous: num(s.previous?.critical, localeTag),
                  delta: s.deltas?.critical,
                  invert: true,
                },
                {
                  label: t.supervision.mtta,
                  value: formatMinutes(s.current?.mttaMinutes, locale),
                  previous: formatMinutes(s.previous?.mttaMinutes, locale),
                  delta: s.deltas?.mttaMinutes,
                  invert: true,
                },
                {
                  label: t.supervision.mttr,
                  value: formatMinutes(s.current?.mttrMedianMinutes, locale),
                  previous: formatMinutes(s.previous?.mttrMedianMinutes, locale),
                  delta: s.deltas?.mttrMinutes,
                  invert: true,
                },
                s.availability?.latest != null
                  ? { label: t.supervision.availability, value: pct(s.availability.latest) }
                  : null,
                { label: t.supervision.active, value: num(s.active?.total, localeTag) },
                { label: t.supervision.withTicket, value: num(s.current?.withTicket, localeTag) },
              ]}
            />
          </div>
          {showCharts && s.trend?.rows?.length ? (
            <div className={styles.chart} data-kpi-block="item">
              <TrendChart
                width={CHART_WIDTH}
                height={160}
                rows={s.trend.rows.map((row) => ({
                  bucket: row.bucket,
                  critical: row.critical,
                  warning: row.warning,
                }))}
                keys={["critical", "warning"]}
                colors={["#dc2626", "#d97706"]}
                bucket={s.trend.bucket}
                localeTag={localeTag}
                bars
                stacked
              />
            </div>
          ) : null}
          {showDetails ? (
            <div className={styles.twoCols} data-kpi-block="item">
              <MiniList title={t.supervision.byHost} items={s.byHost} />
              <MiniList title={t.supervision.byService} items={s.byService} />
            </div>
          ) : null}
        </DomainSection>
      ) : null}

      {has("reports") && r?.available && !isClient ? (
        <DomainSection
          domain="reports"
          t={t}
          score={scores.reports}
          data={data}
          hub={hub}
          locale={locale}
        >
          <div className={styles.twoCols} data-kpi-block="item">
            <FiguresTable
              t={t}
              showComparison={showComparison}
              rows={[
                {
                  label: t.reports.created,
                  value: num(r.current?.created, localeTag),
                  previous: num(r.previous?.created, localeTag),
                  delta: r.deltas?.created,
                },
                { label: t.reports.total, value: num(r.current?.total, localeTag) },
                r.clientsWithout
                  ? { label: t.reports.without, value: r.clientsWithout.count }
                  : null,
              ]}
            />
            <MiniList
              title={t.reports.byType}
              items={r.byType}
              labelFor={(k) => t.reports.types[k] || k}
            />
          </div>
        </DomainSection>
      ) : null}

      {nextSteps.length ? (
        <section className={styles.section}>
          <h2 data-kpi-block="section">{t.doc.nextSteps}</h2>
          <ol className={styles.steps} data-kpi-block="item">
            {nextSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
      ) : null}

      <p className={styles.method} data-kpi-block="item">
        {t.doc.method}
      </p>
    </div>
  );
}
