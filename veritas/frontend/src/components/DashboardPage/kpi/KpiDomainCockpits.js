import {
  BarList,
  Card,
  Empty,
  HourHeatmap,
  KpiTile,
  SectionHead,
  Stat,
  TrendChart,
  fmtNumber,
  mergeSeries,
} from "./KpiBlocks";
import { fill } from "./kpiHubI18n";
import { formatMinutes } from "./kpiInsights";
import styles from "./kpi.module.css";

const pctLabel = (value) =>
  value === null || value === undefined || !Number.isFinite(Number(value)) ? "—" : `${value} %`;

function Unavailable({ hub, t }) {
  return <Empty>{hub?.error ? t.hubError : t.empty}</Empty>;
}

// ---------------------------------------------------------------- Prestations

export function KpiPrestationsCockpit({ hub, t, localeTag }) {
  const p = hub?.prestations;
  if (!p?.available) return <Unavailable hub={p} t={t} />;
  const tp = t.prestations;
  const trend = mergeSeries({ created: p.trend?.created, closed: p.trend?.closed });
  const agingItems = ["under7", "under30", "under90", "over90"].map((k) => ({
    key: k,
    value: p.aging?.[k] || 0,
  }));
  return (
    <div className={styles.stack}>
      <div className={styles.grid}>
        <KpiTile
          icon="mdi:briefcase-plus-outline"
          label={tp.created}
          value={fmtNumber(p.current?.created, localeTag)}
          delta={p.deltas?.created}
          deltaLabel={t.vsPrevious}
        />
        <KpiTile
          icon="mdi:briefcase-check-outline"
          label={tp.closed}
          value={fmtNumber(p.current?.closed, localeTag)}
          delta={p.deltas?.closed}
          deltaLabel={t.vsPrevious}
          foot={`${fmtNumber(p.current?.open, localeTag)} ${tp.open.toLowerCase()}`}
        />
        <KpiTile
          icon="mdi:timer-sand"
          label={tp.lead}
          value={p.current?.avgLeadDays ?? "—"}
          unit={p.current?.avgLeadDays != null ? tp.days : null}
          delta={p.deltas?.avgLeadDays}
          invert
          deltaLabel={t.vsPrevious}
          foot={fill(tp.leadFoot, {
            m: p.current?.medianLeadDays != null ? `${p.current.medianLeadDays} ${tp.days}` : "—",
          })}
        />
        <KpiTile
          icon="mdi:format-list-checks"
          label={tp.tasks}
          value={pctLabel(p.tasks?.percent)}
          foot={fill(tp.tasksFoot, { done: p.tasks?.done || 0, total: p.tasks?.total || 0 })}
          level={p.tasks?.percent != null && p.tasks.percent < 40 ? "warning" : undefined}
        />
      </div>
      <div className={styles.grid2}>
        <Card icon="mdi:chart-areaspline" title={tp.trend}>
          <TrendChart
            rows={trend}
            keys={["created", "closed"]}
            names={{ created: tp.createdSeries, closed: tp.closedSeries }}
            bucket={p.trend?.bucket}
            localeTag={localeTag}
            emptyLabel={t.empty}
            bars
          />
        </Card>
        <Card icon="mdi:clock-alert-outline" title={tp.aging}>
          <BarList items={agingItems} labelFor={(k) => tp.agingBuckets[k]} emptyLabel={t.empty} />
        </Card>
      </div>
      <Card icon="mdi:sort-clock-ascending-outline" title={tp.oldest}>
        {p.oldest?.length ? (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{tp.colTitle}</th>
                <th>{tp.colClient}</th>
                <th className={styles.num}>{tp.colAge}</th>
                <th>{tp.colProgress}</th>
              </tr>
            </thead>
            <tbody>
              {p.oldest.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.number ? <strong>{row.number} </strong> : null}
                    {row.title}
                  </td>
                  <td>{row.client}</td>
                  <td className={styles.num}>
                    {row.ageDays} {tp.days}
                  </td>
                  <td>
                    {row.progress == null ? (
                      "—"
                    ) : (
                      <>
                        <span className={styles.progress}>
                          <span style={{ width: `${row.progress}%` }} />
                        </span>
                        {row.progress} %
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>{t.empty}</Empty>
        )}
      </Card>
      <div className={styles.grid3}>
        <Card icon="mdi:shape-outline" title={tp.byCategory}>
          <BarList items={p.byCategory} emptyLabel={t.empty} />
        </Card>
        <Card icon="mdi:domain" title={tp.byClient}>
          <BarList items={p.byClient} emptyLabel={t.empty} />
        </Card>
        <Card icon="mdi:ticket-percent-outline" title={tp.credits}>
          {p.credits ? (
            <>
              <Stat label={tp.creditsUsed} value={fmtNumber(p.credits.used, localeTag)} />
              <Stat
                label={tp.creditsTickets}
                value={fmtNumber(p.credits.ticketsCharged, localeTag)}
              />
              <Stat
                label={tp.creditsLeft}
                value={
                  p.credits.remaining == null
                    ? "—"
                    : `${fmtNumber(p.credits.remaining, localeTag)} / ${fmtNumber(p.credits.initial, localeTag)}`
                }
              />
              <Stat label={tp.creditsLow} value={fmtNumber(p.credits.lowPacks, localeTag)} />
            </>
          ) : (
            <Empty>{t.empty}</Empty>
          )}
          {p.planning ? (
            <>
              <SectionHead icon="mdi:calendar-check-outline" title={tp.planning} />
              <Stat label={tp.planningEvents} value={fmtNumber(p.planning.events, localeTag)} />
              <Stat
                label={tp.planningHours}
                value={`${fmtNumber(p.planning.hours, localeTag)} h`}
              />
            </>
          ) : null}
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Cybersécurité

function ExpiryCard({ icon, title, item, tc, t }) {
  return (
    <Card icon={icon} title={title}>
      {item ? (
        <>
          <Stat label={tc.total} value={item.total} />
          <Stat label={tc.expired} value={item.expired} />
          <Stat label={tc.within30} value={item.within30} />
          <Stat label={tc.within90} value={item.within90} />
          {item.soonest?.length ? (
            <table className={styles.table} style={{ marginTop: "0.5rem" }}>
              <tbody>
                {item.soonest.map((row) => (
                  <tr key={`${row.name}-${row.client}`}>
                    <td>
                      {row.name}
                      {row.client ? (
                        <span className={styles.findingDomain}>{row.client}</span>
                      ) : null}
                    </td>
                    <td className={styles.num}>
                      {row.days < 0
                        ? fill(tc.agoDays, { n: -row.days })
                        : fill(tc.inDays, { n: row.days })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </>
      ) : (
        <Empty>{t.empty}</Empty>
      )}
    </Card>
  );
}

export function KpiCyberCockpit({ hub, t, localeTag }) {
  const c = hub?.cyber;
  if (!c?.available) return <Unavailable hub={c} t={t} />;
  const tc = t.cyber;
  const b = c.backups || {};
  const expiringSoon =
    (c.certificates?.expired || 0) +
    (c.certificates?.within30 || 0) +
    (c.domains?.expired || 0) +
    (c.domains?.within30 || 0);
  const coverage = (c.coverage || []).map((row) => ({
    key: row.key,
    value: row.total ? Math.round((row.covered / row.total) * 100) : 0,
    covered: row.covered,
    total: row.total,
  }));
  return (
    <div className={styles.stack}>
      <div className={styles.grid}>
        <KpiTile
          icon="mdi:backup-restore"
          label={tc.backups}
          value={pctLabel(b.successRate)}
          foot={fill(tc.backupsFoot, { ok: b.ok || 0, total: b.total || 0 })}
          level={
            b.total
              ? b.successRate >= 95
                ? "good"
                : b.successRate >= 80
                  ? "warning"
                  : "critical"
              : undefined
          }
        />
        <KpiTile
          icon="mdi:database-alert-outline"
          label={tc.backupAlerts}
          value={fmtNumber(c.backupAlerts, localeTag)}
          level={c.backupAlerts >= 10 ? "warning" : undefined}
        />
        <KpiTile
          icon="mdi:shield-off-outline"
          label={tc.gaps}
          value={fmtNumber(c.gaps?.count, localeTag)}
          foot={tc.gapsFoot}
          level={c.gaps?.count ? "critical" : "good"}
        />
        <KpiTile
          icon="mdi:certificate-outline"
          label={tc.expiring}
          value={fmtNumber(expiringSoon, localeTag)}
          foot={tc.expiringFoot}
          level={expiringSoon ? "warning" : undefined}
        />
      </div>
      <div className={styles.grid2}>
        <Card icon="mdi:backup-restore" title={tc.backupState}>
          {b.total ? (
            <>
              <BarList
                items={["ok", "late", "stale", "never"].map((k) => ({ key: k, value: b[k] || 0 }))}
                labelFor={(k) => tc.states[k]}
                emptyLabel={t.empty}
              />
              {b.worst?.length ? (
                <>
                  <SectionHead icon="mdi:alert-outline" title={tc.worst} />
                  <table className={styles.table}>
                    <tbody>
                      {b.worst.map((w) => (
                        <tr key={`${w.name}-${w.client}`}>
                          <td>
                            {w.name}
                            {w.client ? (
                              <span className={styles.findingDomain}>{w.client}</span>
                            ) : null}
                          </td>
                          <td className={styles.num}>
                            {w.hours == null ? tc.never : `${w.hours} ${tc.hours}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : null}
            </>
          ) : (
            <Empty>{t.empty}</Empty>
          )}
        </Card>
        <Card icon="mdi:shield-check-outline" title={tc.coverage}>
          {coverage.length ? (
            <div className={styles.barList}>
              {coverage.map((row) => (
                <div key={row.key} className={styles.barRow}>
                  <span className={styles.barLabel}>{tc.coverageKeys[row.key] || row.key}</span>
                  <span className={styles.barValue}>
                    {row.value} %{" "}
                    <span className={styles.cardNote}>
                      ({row.covered}/{row.total})
                    </span>
                  </span>
                  <span className={styles.barTrack}>
                    <span
                      className={styles.barFill}
                      style={{ width: `${Math.max(2, row.value)}%` }}
                    />
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <Empty>{t.empty}</Empty>
          )}
          {c.gaps?.list?.length ? (
            <>
              <SectionHead icon="mdi:shield-alert-outline" title={tc.gapsTitle} />
              <table className={styles.table}>
                <tbody>
                  {c.gaps.list.map((g) => (
                    <tr key={g.client}>
                      <td>{g.client}</td>
                      <td>{g.missing.map((m) => tc.missing[m] || m).join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}
        </Card>
      </div>
      <div className={styles.grid3}>
        <ExpiryCard
          icon="mdi:certificate-outline"
          title={tc.certificates}
          item={c.certificates}
          tc={tc}
          t={t}
        />
        <ExpiryCard icon="mdi:web" title={tc.domains} item={c.domains} tc={tc} t={t} />
        <Card icon="mdi:school-outline" title={tc.campaigns}>
          {c.campaigns ? (
            <>
              <Stat label={tc.campaignsActive} value={c.campaigns.active} />
              <Stat label={tc.campaignsTotal} value={c.campaigns.total} />
              <Stat label={tc.campaignsProgress} value={pctLabel(c.campaigns.avgProgress)} />
            </>
          ) : (
            <Empty>{t.empty}</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Supervision

export function KpiSupervisionCockpit({ hub, t, localeTag, locale }) {
  const s = hub?.supervision;
  if (!s?.available) return <Unavailable hub={s} t={t} />;
  const ts = t.supervision;
  const trendRows = (s.trend?.rows || []).map((r) => ({
    bucket: new Date(r.bucket).toISOString(),
    critical: r.critical,
    warning: r.warning,
  }));
  const availRows = (s.availability?.weeks || []).map((w) => ({
    bucket: new Date(w.week).toISOString(),
    availability: w.availability,
  }));
  return (
    <div className={styles.stack}>
      <div className={styles.grid}>
        <KpiTile
          icon="mdi:bell-ring-outline"
          label={ts.created}
          value={fmtNumber(s.current?.created, localeTag)}
          delta={s.deltas?.created}
          invert
          deltaLabel={t.vsPrevious}
          foot={fill(ts.critical, { n: s.current?.critical || 0 })}
        />
        <KpiTile
          icon="mdi:hand-back-right-outline"
          label={ts.mtta}
          value={formatMinutes(s.current?.mttaMinutes, locale)}
          delta={s.deltas?.mttaMinutes}
          invert
          deltaLabel={t.vsPrevious}
          foot={ts.mttaFoot}
          level={s.current?.mttaMinutes > 60 ? "warning" : undefined}
        />
        <KpiTile
          icon="mdi:check-decagram-outline"
          label={ts.mttr}
          value={formatMinutes(s.current?.mttrMedianMinutes, locale)}
          delta={s.deltas?.mttrMinutes}
          invert
          deltaLabel={t.vsPrevious}
          foot={fill(ts.mttrFoot, { avg: formatMinutes(s.current?.mttrMinutes, locale) })}
        />
        <KpiTile
          icon="mdi:alarm-light-outline"
          label={ts.active}
          value={fmtNumber(s.active?.total, localeTag)}
          foot={fill(ts.activeFoot, {
            open: s.active?.open || 0,
            acked: s.active?.acked || 0,
            linked: s.active?.linked || 0,
          })}
          level={s.active?.critical ? "critical" : s.active?.total ? "warning" : "good"}
        />
      </div>
      <div className={styles.grid2}>
        <Card icon="mdi:chart-bar-stacked" title={ts.trend}>
          <TrendChart
            rows={trendRows}
            keys={["critical", "warning"]}
            names={{ critical: ts.criticalSeries, warning: ts.warningSeries }}
            colors={["#dc2626", "#d97706"]}
            bucket={s.trend?.bucket}
            localeTag={localeTag}
            emptyLabel={t.empty}
            bars
            stacked
          />
        </Card>
        <Card
          icon="mdi:server-network"
          title={ts.availabilityTrend}
          note={
            s.availability?.average != null
              ? fill(ts.availabilityFoot, { avg: `${s.availability.average} %` })
              : null
          }
        >
          <TrendChart
            rows={availRows}
            keys={["availability"]}
            yDomain={[(min) => Math.max(0, Math.floor(min - 1)), 100]}
            ySuffix=" %"
            names={{ availability: ts.availability }}
            colors={["#16a34a"]}
            bucket="week"
            localeTag={localeTag}
            emptyLabel={t.empty}
          />
        </Card>
      </div>
      <div className={styles.grid2}>
        <Card icon="mdi:server" title={ts.byHost}>
          <BarList
            items={s.byHost}
            emptyLabel={t.empty}
            secondary={{ field: "critical", label: ts.crit }}
            max={10}
          />
        </Card>
        <Card icon="mdi:cog-outline" title={ts.byService}>
          <BarList
            items={s.byService}
            emptyLabel={t.empty}
            secondary={{ field: "critical", label: ts.crit }}
            max={10}
          />
        </Card>
      </div>
      <div className={styles.grid3}>
        <Card icon="mdi:domain" title={ts.byClient}>
          <BarList
            items={s.byClient}
            emptyLabel={t.empty}
            secondary={{ field: "critical", label: ts.crit }}
          />
        </Card>
        <Card icon="mdi:source-branch" title={ts.bySource}>
          <BarList items={s.bySource} emptyLabel={t.empty} />
          <SectionHead icon="mdi:clipboard-check-outline" title={ts.followUp} />
          <Stat
            label={ts.withTicket}
            value={`${s.current?.withTicket || 0}${s.current?.ticketRate != null ? ` (${s.current.ticketRate} %)` : ""}`}
          />
          {s.recurring ? <Stat label={ts.recurring} value={s.recurring.alerts} /> : null}
          {s.maintenance ? (
            <>
              <Stat label={ts.maintenanceActive} value={s.maintenance.active} />
              <Stat label={ts.maintenanceIndef} value={s.maintenance.indefinite} />
              <Stat label={ts.maintenanceCreated} value={s.maintenance.createdInPeriod} />
            </>
          ) : null}
        </Card>
        <Card icon="mdi:clock-outline" title={ts.byHour}>
          <HourHeatmap rows={s.byHour} />
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Rapports

export function KpiReportsCockpit({ hub, t, localeTag, formatDate }) {
  const r = hub?.reports;
  if (!r?.available) return <Unavailable hub={r} t={t} />;
  const tr = t.reports;
  const trendRows = (r.trend?.rows || []).map((row) => ({
    bucket: new Date(row.bucket).toISOString(),
    value: row.value,
  }));
  return (
    <div className={styles.stack}>
      <div className={styles.grid}>
        <KpiTile
          icon="mdi:file-chart-outline"
          label={tr.created}
          value={fmtNumber(r.current?.created, localeTag)}
          delta={r.deltas?.created}
          deltaLabel={t.vsPrevious}
        />
        <KpiTile
          icon="mdi:folder-file-outline"
          label={tr.total}
          value={fmtNumber(r.current?.total, localeTag)}
        />
        <KpiTile
          icon="mdi:account-eye-outline"
          label={tr.shared}
          value={fmtNumber(r.current?.sharedWithClient, localeTag)}
        />
        <KpiTile
          icon="mdi:calendar-clock"
          label={tr.last}
          value={r.current?.lastAt ? formatDate(r.current.lastAt) : "—"}
        />
      </div>
      <div className={styles.grid2}>
        <Card icon="mdi:chart-bar" title={tr.trend}>
          <TrendChart
            rows={trendRows}
            keys={["value"]}
            names={{ value: tr.created }}
            bucket={r.trend?.bucket}
            localeTag={localeTag}
            emptyLabel={t.empty}
            bars
          />
        </Card>
        <Card icon="mdi:domain-off" title={tr.without}>
          {r.clientsWithout ? (
            r.clientsWithout.count ? (
              <>
                <Stat label={tr.without} value={r.clientsWithout.count} />
                <p className={styles.findingDetail}>{r.clientsWithout.list.join(", ")}</p>
              </>
            ) : (
              <Empty>{tr.allCovered}</Empty>
            )
          ) : (
            <Empty>{t.empty}</Empty>
          )}
        </Card>
      </div>
      <div className={styles.grid3}>
        <Card icon="mdi:shape-outline" title={tr.byType}>
          <BarList items={r.byType} labelFor={(k) => tr.types[k] || k} emptyLabel={t.empty} />
        </Card>
        <Card icon="mdi:domain" title={tr.byClient}>
          <BarList items={r.byClient} emptyLabel={t.empty} />
        </Card>
        <Card icon="mdi:account-edit-outline" title={tr.byAuthor}>
          <BarList items={r.byAuthor} emptyLabel={t.empty} />
        </Card>
      </div>
    </div>
  );
}
