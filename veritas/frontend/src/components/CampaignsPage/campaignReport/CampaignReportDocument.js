/**
 * Rapport client d'une campagne MFA (aperçu + PDF). Document toujours clair : il est imprimé.
 * Chaque bloc porte `data-report-block` pour que la pagination évite de le couper.
 */
import { forwardRef, useMemo } from "react";
import { Icon } from "@iconify/react";
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import ReportBrandingChrome from "../../ReportsPage/ReportBrandingChrome";
import { useAppFormatters, useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { getCampaignCopy } from "../campaignI18n";
import {
  ENFORCEMENT_ICONS,
  EVENT_META,
  LEVEL_META,
  LEVEL_ORDER,
  METHOD_META,
  METHOD_ORDER,
  OUTCOME_META,
  buildProgressSeries,
  eventDate,
  formatDelta,
  formatRate,
  isExternalCommunication,
  rateDelta,
  stepKind,
} from "../campaignModel";
import { getCampaignReportCopy, interpolate } from "./campaignReportI18n";
import {
  adminRows,
  buildDraftSummary,
  campaignDurationDays,
  chunk,
  clientTimeline,
  exclusionRows,
  isStaleSignIn,
  methodRows,
  normalizeClosingDraft,
  remainingRows,
  resolveReportSnapshots,
} from "./campaignReportModel";
import styles from "./campaignReport.module.css";

const CHART_WIDTH = 700;
const CHART_HEIGHT = 230;
/** Palette validée (mode clair, document imprimé). */
const SERIES = { primary: "#2b5fab", secondary: "#c47a2b", reference: "#7b8798" };
const INK = { text: "#1c2b42", muted: "#5c6b82", grid: "#dbe3ee" };
const TABLE_CHUNK = 18;
const MAX_LIST_ROWS = 150;
const OUTCOMES_SHOWN = ["enrolled", "upgraded", "alreadyCovered", "regressed", "pending", "left"];
const INSIGHT_ICONS = {
  danger: "mdi:alert-circle-outline",
  warn: "mdi:alert-outline",
  info: "mdi:information-outline",
  good: "mdi:check-circle-outline",
};

function useNumber(locale) {
  return useMemo(() => {
    const format = new Intl.NumberFormat(locale === "en" ? "en-GB" : "fr-FR");
    return (value) =>
      value == null || !Number.isFinite(Number(value)) ? "—" : format.format(Number(value));
  }, [locale]);
}

function SectionTitle({ index, icon, children }) {
  return (
    <h2 className={styles.sectionHead} data-report-block="section">
      <span className={styles.sectionIndex}>{index}</span>
      <Icon icon={icon} className={styles.sectionIcon} aria-hidden />
      {children}
    </h2>
  );
}

function Block({ className = "", children }) {
  return (
    <div className={`${styles.block} ${className}`.trim()} data-report-block="item">
      {children}
    </div>
  );
}

/** Tableau découpé en morceaux pour que la pagination ne coupe jamais une ligne. */
function ChunkedTable({ columns, rows, rowKey, caption }) {
  return chunk(rows, TABLE_CHUNK).map((part, partIndex) => (
    <Block key={partIndex}>
      {caption && partIndex === 0 ? <h3 className={styles.subhead}>{caption}</h3> : null}
      <table className={styles.table}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} className={column.className}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {part.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column) => (
                <td key={column.key} className={column.className}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Block>
  ));
}

function LevelBadge({ level, shared }) {
  const meta = LEVEL_META[level] || LEVEL_META.none;
  return (
    <span className={`${styles.pill} ${styles[`pill_${meta.tone || "neutral"}`]}`}>
      <Icon icon={meta.icon} aria-hidden />
      {shared.levelsShort[level] || level}
    </span>
  );
}

function methodLabels(methods, shared) {
  const list = (methods || []).filter((method) => shared.methods[method]);
  return list.length ? list.map((method) => shared.methods[method]).join(", ") : "—";
}

function AccountCell({ row }) {
  return (
    <span className={styles.cellMain}>
      <strong>{row.name || row.upn}</strong>
      {row.upn && row.upn !== row.name ? <small>{row.upn}</small> : null}
    </span>
  );
}

function Legend({ items }) {
  return (
    <div className={styles.legend}>
      {items.map((item) => (
        <span key={item.label} className={styles.legendItem}>
          <span
            className={item.dashed ? styles.swatchDashed : styles.swatch}
            style={item.dashed ? { borderColor: item.color } : { background: item.color }}
            aria-hidden
          />
          {item.label}
        </span>
      ))}
    </div>
  );
}

/** Barres horizontales départ / arrivée (deux séries, une couleur chacune). */
function CompareBars({ rows, startLabel, endLabel, showStart, formatNumber }) {
  const max = Math.max(1, ...rows.map((row) => Math.max(row.start || 0, row.end || 0)));
  return (
    <>
      {showStart ? (
        <Legend
          items={[
            { label: startLabel, color: SERIES.secondary },
            { label: endLabel, color: SERIES.primary },
          ]}
        />
      ) : null}
      <div className={styles.bars}>
        {rows.map((row) => (
          <div key={row.key} className={styles.barRow}>
            <span className={styles.barLabel}>
              {row.icon ? <Icon icon={row.icon} className={styles[row.tone]} aria-hidden /> : null}
              {row.label}
            </span>
            <span className={styles.barTracks}>
              {showStart ? (
                <span className={styles.barTrack} title={`${startLabel} : ${row.start ?? 0}`}>
                  <span
                    className={styles.barFill}
                    style={{
                      width: `${((row.start || 0) / max) * 100}%`,
                      background: SERIES.secondary,
                    }}
                  />
                  <span className={styles.barValue}>{formatNumber(row.start ?? 0)}</span>
                </span>
              ) : null}
              <span className={styles.barTrack} title={`${endLabel} : ${row.end ?? 0}`}>
                <span
                  className={styles.barFill}
                  style={{ width: `${((row.end || 0) / max) * 100}%`, background: SERIES.primary }}
                />
                <span className={styles.barValue}>{formatNumber(row.end ?? 0)}</span>
              </span>
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function ProgressChart({ series, target, rcopy, formatDate }) {
  const r = rcopy.doc.results;
  const hasPlanned = series.some((point) => point.planned != null);
  const hasAdmins = series.some((point) => point.adminRate != null);
  const legend = [{ label: r.curveUsers, color: SERIES.primary }];
  if (hasAdmins) legend.push({ label: r.curveAdmins, color: SERIES.secondary });
  if (hasPlanned) legend.push({ label: r.curvePlanned, color: SERIES.reference, dashed: true });
  return (
    <>
      <Legend items={legend} />
      <LineChart
        width={CHART_WIDTH}
        height={CHART_HEIGHT}
        data={series}
        margin={{ top: 12, right: 24, bottom: 4, left: 0 }}
      >
        <CartesianGrid vertical={false} stroke={INK.grid} />
        <XAxis
          dataKey="t"
          type="number"
          scale="time"
          domain={["dataMin", "dataMax"]}
          tickFormatter={(value) => formatDate(value)}
          tick={{ fill: INK.muted, fontSize: 11 }}
          stroke={INK.grid}
          minTickGap={36}
        />
        <YAxis
          domain={[0, 100]}
          ticks={[0, 25, 50, 75, 100]}
          tickFormatter={(value) => `${value} %`}
          tick={{ fill: INK.muted, fontSize: 11 }}
          stroke={INK.grid}
          width={48}
        />
        <Tooltip
          labelFormatter={(value) => formatDate(value)}
          formatter={(value, name) => [formatRate(value, 1), name]}
          contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: INK.grid }}
        />
        <ReferenceLine
          y={target}
          stroke={INK.muted}
          strokeDasharray="2 4"
          label={{
            value: interpolate(r.curveTarget, { target: formatRate(target) }),
            position: "insideTopLeft",
            fill: INK.muted,
            fontSize: 11,
          }}
        />
        {hasPlanned ? (
          <Line
            dataKey="planned"
            name={r.curvePlanned}
            stroke={SERIES.reference}
            strokeWidth={1.5}
            strokeDasharray="5 4"
            dot={false}
            isAnimationActive={false}
          />
        ) : null}
        {hasAdmins ? (
          <Line
            dataKey="adminRate"
            name={r.curveAdmins}
            stroke={SERIES.secondary}
            strokeWidth={2}
            dot={{ r: 3, strokeWidth: 2, fill: "#fff" }}
            isAnimationActive={false}
            connectNulls
          />
        ) : null}
        <Line
          dataKey="rate"
          name={r.curveUsers}
          stroke={SERIES.primary}
          strokeWidth={2}
          dot={{ r: 3, strokeWidth: 2, fill: "#fff" }}
          isAnimationActive={false}
          connectNulls
        />
      </LineChart>
    </>
  );
}

function yesNo(value, posture) {
  if (value == null) return posture.unknown;
  return value ? posture.yes : posture.no;
}

function onOff(value, posture) {
  if (value == null) return posture.unknown;
  return value ? posture.on : posture.off;
}

function registrationCampaignLabel(state, posture) {
  if (!state) return posture.unknown;
  if (state === "enabled") return posture.on;
  if (state === "disabled") return posture.off;
  return posture.msManaged;
}

function eventDetail(event, shared, formatNumber) {
  const payload = event.payload || {};
  const details = shared.eventDetails;
  if (["launched", "finished", "diagnostic", "synced"].includes(event.type) && payload.population) {
    return interpolate(details.rate, {
      rate: formatRate(payload.rate),
      covered: formatNumber(payload.covered),
      population: formatNumber(payload.population),
    });
  }
  if (isExternalCommunication(event)) {
    const channel = shared.channels[payload.channel] || shared.channels.other;
    return [payload.subject, channel, payload.recipientsText].filter(Boolean).join(" · ");
  }
  if (event.type === "communication") {
    const parts = [payload.subject, interpolate(details.recipients, { sent: payload.sent || 0 })];
    return parts.filter(Boolean).join(" · ");
  }
  if (event.type === "excluded" || event.type === "included") {
    return interpolate(details.accounts, { count: payload.count || 0 });
  }
  if (event.type === "step_completed") return payload.step || "";
  return "";
}

const CampaignReportDocument = forwardRef(function CampaignReportDocument(
  { detail, usersData = null, closing: closingOverride = null, branding = null },
  ref,
) {
  const locale = useAppLocale();
  const { formatDate } = useAppFormatters();
  const shared = useMemo(() => getCampaignCopy(locale), [locale]);
  const rcopy = useMemo(() => getCampaignReportCopy(locale), [locale]);
  const formatNumber = useNumber(locale);
  const doc = rcopy.doc;

  const campaign = useMemo(() => detail?.campaign || {}, [detail?.campaign]);
  const config = campaign.config || {};
  const objectivesConfig = config.objectives || {};
  const scope = config.scope || {};
  const enforcement = config.enforcement || {};
  const methodsConfig = config.methods || {};
  const closing = normalizeClosingDraft(closingOverride || campaign.closing || {});
  const { before, after, mode } = resolveReportSnapshots(detail);
  const showStart = Boolean(before) && mode !== "diagnostic";
  const target = objectivesConfig.usersRate ?? 95;
  const endLabel = mode === "final" ? doc.results.end : doc.results.current;
  const objectives = detail?.objectives || null;
  const comparison = detail?.comparison || null;
  const totals = comparison?.hasStart ? comparison.totals : null;
  const postureNow = detail?.postureSummary || null;
  const postureStart = showStart ? detail?.startPostureSummary || null : null;
  const rawPosture = detail?.posture || null;

  const summaryText =
    closing.summary.trim() ||
    buildDraftSummary({
      detail,
      closing,
      reportCopy: rcopy,
      sharedCopy: shared,
      formatDate,
    });
  const series = useMemo(
    () => buildProgressSeries(detail?.points || [], campaign, target),
    [detail?.points, campaign, target],
  );
  const methods = methodRows(showStart ? before : null, after, METHOD_ORDER);
  const admins = adminRows(usersData);
  const remaining = remainingRows(usersData);
  const exclusions = exclusionRows(detail, usersData);
  const breakGlass = exclusions.filter((row) => row.reason === "breakGlass");
  const timeline = clientTimeline(detail?.events);
  const steps = Array.isArray(detail?.steps) ? detail.steps : [];
  const insights = Array.isArray(detail?.insights) ? detail.insights : [];
  const durationDays = campaignDurationDays(campaign);

  const periodLabel = campaign.start_date
    ? campaign.end_date
      ? interpolate(doc.period, {
          start: formatDate(campaign.start_date),
          end: formatDate(campaign.end_date),
        })
      : interpolate(doc.periodOpen, { start: formatDate(campaign.start_date) })
    : "";

  if (!after) return null;

  const tone = (met) => (met ? styles.good : styles.danger);
  const pctCell = (value) => formatRate(value, value != null && value % 1 ? 1 : 0);
  const countDelta = (from, to) => {
    if (from == null || to == null) return "—";
    const diff = to - from;
    return diff === 0 ? "±0" : `${diff > 0 ? "+" : "−"}${formatNumber(Math.abs(diff))}`;
  };
  const rateDeltaCell = (from, to) => {
    const delta = rateDelta(from, to);
    return delta == null ? "—" : `${formatDelta(delta)} ${shared.common.points}`;
  };

  const comparisonRows = [
    ["population", "count"],
    ["covered", "count"],
    ["rate", "rate"],
    ["admins", "count"],
    ["adminsCovered", "count"],
    ["adminRate", "rate"],
    ["phishingResistant", "count"],
    ["passwordless", "count"],
    ["excluded", "count"],
  ];

  const postureRows = [
    ["license", (p) => (p?.license ? shared.licenseTiers[p.license] || p.license : null)],
    ["securityDefaults", (p) => onOff(p?.securityDefaults, doc.posture)],
    ["enforcement", (p) => (p ? shared.postureEnforcement[p.enforcement] : null)],
    ["caEnabled", (p) => (p?.caAvailable ? formatNumber(p.caEnabled) : null)],
    ["caMfaAll", (p) => (p?.caAvailable ? formatNumber(p.caMfaAllUsers) : null)],
    ["caReportOnly", (p) => (p?.caAvailable ? formatNumber(p.caReportOnly) : null)],
    ["legacyBlocked", (p) => (p ? yesNo(p.legacyAuthBlocked, doc.posture) : null)],
    ["sms", (p) => (p ? yesNo(p.smsEnabled, doc.posture) : null)],
    [
      "registrationCampaign",
      (p) => (p ? registrationCampaignLabel(p.registrationCampaign, doc.posture) : null),
    ],
    [
      "secureScore",
      (p) =>
        p?.secureScore
          ? `${formatNumber(Math.round(p.secureScore.current))} / ${formatNumber(
              Math.round(p.secureScore.max),
            )} (${formatRate(p.secureScore.rate)})`
          : null,
    ],
    ["mfaSignIns", (p) => (p?.mfaSignInRate != null ? formatRate(p.mfaSignInRate) : null)],
    ["legacySignIns", (p) => (p?.legacySignIns != null ? formatNumber(p.legacySignIns) : null)],
  ];

  const caPolicies = rawPosture?.conditionalAccess?.available
    ? rawPosture.conditionalAccess.policies || []
    : null;
  const scoreControls = rawPosture?.secureScore?.available
    ? [...(rawPosture.secureScore.controls || [])]
        .sort((a, b) => (b.max || 0) - (a.max || 0))
        .slice(0, 20)
    : [];
  const legacyUsers = rawPosture?.signIns?.available ? rawPosture.signIns.legacyUsers || [] : [];
  const sources = detail?.sources || null;

  let sectionIndex = 0;
  const nextIndex = () => {
    sectionIndex += 1;
    return sectionIndex;
  };

  return (
    <ReportBrandingChrome
      ref={ref}
      branding={branding}
      clientName={campaign.client_name || ""}
      periodLabel={periodLabel}
      reportType="audit"
      reportLabel={doc.reportLabel}
      className={styles.chromeLight}
    >
      <article className={styles.doc}>
        <Block className={styles.cover}>
          <p className={styles.kicker}>{doc.kicker}</p>
          <h1 className={styles.title}>{campaign.name}</h1>
          <div className={styles.coverMeta}>
            {detail?.tenant?.name || detail?.tenant?.defaultDomain ? (
              <span>
                <Icon icon="mdi:microsoft" aria-hidden />
                {[detail.tenant.name, detail.tenant.defaultDomain].filter(Boolean).join(" · ")}
              </span>
            ) : null}
            <span>
              <Icon icon="mdi:flag-outline" aria-hidden />
              {interpolate(doc.statusLine, {
                status: (shared.statuses[campaign.status] || "").toLowerCase(),
              })}
            </span>
            {durationDays ? (
              <span>
                <Icon icon="mdi:calendar-range" aria-hidden />
                {interpolate(doc.kpi.durationValue, { count: durationDays })}
              </span>
            ) : null}
          </div>
          {mode !== "final" ? (
            <p className={styles.stamp}>
              <Icon icon="mdi:progress-clock" aria-hidden />
              {mode === "diagnostic" ? doc.diagnosticStamp : doc.provisionalStamp}
            </p>
          ) : null}
        </Block>

        {/* 1. Synthèse */}
        <section className={styles.section}>
          <SectionTitle index={nextIndex()} icon="mdi:text-box-check-outline">
            {doc.sections.summary}
          </SectionTitle>
          <Block>
            <div className={styles.kpis}>
              <div className={styles.kpi}>
                <span className={styles.kpiLabel}>{doc.kpi.coverage}</span>
                <span className={styles.kpiValue}>
                  {showStart ? (
                    <span className={styles.kpiFrom}>{formatRate(before.rate)} → </span>
                  ) : null}
                  {formatRate(after.rate)}
                </span>
                <span className={styles.kpiSub}>
                  {interpolate(doc.kpi.of, {
                    covered: formatNumber(after.covered),
                    population: formatNumber(after.population),
                  })}
                </span>
              </div>
              <div className={styles.kpi}>
                <span className={styles.kpiLabel}>{doc.kpi.admins}</span>
                <span className={styles.kpiValue}>
                  {showStart ? (
                    <span className={styles.kpiFrom}>{formatRate(before.adminRate)} → </span>
                  ) : null}
                  {formatRate(after.adminRate)}
                </span>
                <span className={styles.kpiSub}>
                  {interpolate(doc.kpi.of, {
                    covered: formatNumber(after.adminsCovered),
                    population: formatNumber(after.admins),
                  })}
                </span>
              </div>
              <div className={styles.kpi}>
                <span className={styles.kpiLabel}>{doc.kpi.phishingResistant}</span>
                <span className={styles.kpiValue}>{formatNumber(after.phishingResistant)}</span>
                <span className={styles.kpiSub}>{formatRate(after.phishingResistantRate)}</span>
              </div>
              <div className={styles.kpi}>
                <span className={styles.kpiLabel}>{doc.kpi.objective}</span>
                <span className={`${styles.kpiValue} ${tone(objectives?.users?.met)}`}>
                  <Icon
                    icon={
                      objectives?.users?.met ? "mdi:check-circle-outline" : "mdi:progress-alert"
                    }
                    aria-hidden
                  />
                  {objectives?.users?.met ? doc.kpi.objectiveMet : doc.kpi.objectiveMissed}
                </span>
                <span className={styles.kpiSub}>
                  {interpolate(doc.kpi.target, { target: formatRate(target) })}
                </span>
              </div>
            </div>
            {totals ? (
              <div className={styles.kpiStrip}>
                <span>
                  <strong>{formatNumber(totals.enrolled)}</strong> {doc.kpi.enrolled}
                </span>
                <span>
                  <strong>{formatNumber(totals.upgraded)}</strong> {doc.kpi.upgraded}
                </span>
                <span>
                  <strong>{formatNumber(after.pending)}</strong> {doc.kpi.pending}
                </span>
              </div>
            ) : null}
          </Block>
          {summaryText ? (
            <Block>
              <p className={styles.summaryText}>{summaryText}</p>
            </Block>
          ) : null}
        </section>

        {/* 2. Contexte et objectifs */}
        <section className={styles.section}>
          <SectionTitle index={nextIndex()} icon="mdi:target">
            {doc.sections.context}
          </SectionTitle>
          <Block>
            <dl className={styles.kv}>
              <dt>{doc.context.client}</dt>
              <dd>{campaign.client_name || "—"}</dd>
              <dt>{doc.context.tenant}</dt>
              <dd>{detail?.tenant?.name || "—"}</dd>
              <dt>{doc.context.domain}</dt>
              <dd>{detail?.tenant?.defaultDomain || "—"}</dd>
              <dt>{doc.context.license}</dt>
              <dd>
                {postureNow?.license
                  ? shared.licenseTiers[postureNow.license] || postureNow.license
                  : "—"}
              </dd>
              <dt>{doc.context.period}</dt>
              <dd>{periodLabel || "—"}</dd>
              {campaign.launched_at ? (
                <>
                  <dt>{doc.context.launched}</dt>
                  <dd>{formatDate(campaign.launched_at)}</dd>
                </>
              ) : null}
              {campaign.finished_at ? (
                <>
                  <dt>{doc.context.finished}</dt>
                  <dd>{formatDate(campaign.finished_at)}</dd>
                </>
              ) : null}
              {showStart ? (
                <>
                  <dt>{doc.context.capturedStart}</dt>
                  <dd>{formatDate(before.capturedAt)}</dd>
                </>
              ) : null}
              <dt>{mode === "final" ? doc.context.capturedEnd : doc.context.capturedLatest}</dt>
              <dd>{formatDate(after.capturedAt)}</dd>
            </dl>
          </Block>
          <Block>
            <h3 className={styles.subhead}>{doc.context.scopeTitle}</h3>
            <ul className={styles.scopeList}>
              {[
                [doc.context.scopeMembers, true],
                [doc.context.scopeAdmins, true],
                [doc.context.scopeGuests, Boolean(scope.includeGuests)],
                [doc.context.scopeUnlicensed, Boolean(scope.includeUnlicensed)],
                [doc.context.scopeService, !scope.excludeServiceAccounts],
              ].map(([label, included]) => (
                <li key={label} className={included ? styles.scopeIn : styles.scopeOut}>
                  <Icon
                    icon={included ? "mdi:check-circle-outline" : "mdi:minus-circle-outline"}
                    aria-hidden
                  />
                  {label}
                  <em>{included ? doc.context.included : doc.context.excluded}</em>
                </li>
              ))}
              {exclusions.length ? (
                <li className={styles.scopeOut}>
                  <Icon icon="mdi:account-cancel-outline" aria-hidden />
                  {interpolate(doc.context.manualExclusions, { count: exclusions.length })}
                </li>
              ) : null}
            </ul>
          </Block>
          {objectives ? (
            <Block>
              <h3 className={styles.subhead}>{doc.context.objectivesTitle}</h3>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{doc.context.objective}</th>
                    <th className={styles.num}>{doc.context.target}</th>
                    <th className={styles.num}>{doc.context.reached}</th>
                    <th>{doc.context.status}</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["users", doc.context.objUsers],
                    ["admins", doc.context.objAdmins],
                    ["phishingResistantAdmins", doc.context.objPhishing],
                  ]
                    .filter(([key]) => objectives[key])
                    .map(([key, label]) => {
                      const entry = objectives[key];
                      return (
                        <tr key={key}>
                          <td>{label}</td>
                          <td className={styles.num}>{formatRate(entry.target)}</td>
                          <td className={styles.num}>{pctCell(entry.value)}</td>
                          <td className={tone(entry.met)}>
                            <Icon
                              icon={entry.met ? "mdi:check-circle-outline" : "mdi:progress-alert"}
                              aria-hidden
                            />{" "}
                            {entry.met
                              ? doc.context.met
                              : interpolate(doc.context.missed, { missing: entry.missing })}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </Block>
          ) : null}
        </section>

        {/* 3. Solutions retenues */}
        <section className={styles.section}>
          <SectionTitle index={nextIndex()} icon="mdi:shield-lock-outline">
            {doc.sections.solutions}
          </SectionTitle>
          <Block className={styles.enforcementCard}>
            <Icon
              icon={ENFORCEMENT_ICONS[enforcement.mode] || ENFORCEMENT_ICONS.undecided}
              className={styles.enforcementIcon}
              aria-hidden
            />
            <div>
              <p className={styles.enforcementLabel}>{doc.solutions.enforcement}</p>
              <p className={styles.enforcementTitle}>
                {shared.enforcementModes[enforcement.mode]?.label ||
                  shared.enforcementModes.undecided.label}
              </p>
              <p className={styles.enforcementText}>
                {shared.enforcementModes[enforcement.mode]?.text ||
                  shared.enforcementModes.undecided.text}
              </p>
              {enforcement.notes ? <p className={styles.note}>{enforcement.notes}</p> : null}
            </div>
          </Block>
          <Block>
            <dl className={styles.kv}>
              <dt>{doc.solutions.strength}</dt>
              <dd>{shared.strengths[enforcement.strength] || "—"}</dd>
              <dt>{doc.solutions.methodsAllowed}</dt>
              <dd>
                <span className={styles.chips}>
                  {(methodsConfig.allowed || []).map((method) => (
                    <span
                      key={method}
                      className={`${styles.chip} ${
                        method === methodsConfig.preferred ? styles.chipPreferred : ""
                      }`}
                    >
                      <Icon icon={METHOD_META[method]?.icon || "mdi:key-outline"} aria-hidden />
                      {shared.methods[method] || method}
                    </span>
                  ))}
                </span>
              </dd>
              <dt>{doc.solutions.methodPreferred}</dt>
              <dd>{shared.methods[methodsConfig.preferred] || "—"}</dd>
              <dt>{doc.solutions.legacy}</dt>
              <dd>
                {enforcement.blockLegacyAuth ? doc.solutions.planned : doc.solutions.notPlanned}
              </dd>
              <dt>{doc.solutions.registrationCampaign}</dt>
              <dd>
                {enforcement.registrationCampaign
                  ? doc.solutions.planned
                  : doc.solutions.notPlanned}
              </dd>
              <dt>{doc.solutions.gracePeriod}</dt>
              <dd>
                {interpolate(doc.solutions.gracePeriodValue, {
                  count: enforcement.gracePeriodDays ?? 0,
                })}
              </dd>
              <dt>{doc.solutions.applied}</dt>
              <dd className={closing.enforcementApplied ? styles.good : undefined}>
                {closing.enforcementApplied
                  ? closing.enforcementDate
                    ? interpolate(doc.solutions.appliedOn, {
                        date: formatDate(closing.enforcementDate),
                      })
                    : doc.solutions.appliedYes
                  : doc.solutions.notApplied}
              </dd>
            </dl>
            {methodsConfig.notes ? (
              <p className={styles.note}>
                <strong>{doc.solutions.notes} : </strong>
                {methodsConfig.notes}
              </p>
            ) : null}
          </Block>
          <Block>
            <h3 className={styles.subhead}>{doc.solutions.breakGlass}</h3>
            <p className={styles.paragraph}>
              {breakGlass.length
                ? interpolate(doc.solutions.breakGlassText, {
                    count: breakGlass.length,
                    list: breakGlass.map((row) => row.upn || row.name).join(", "),
                  })
                : doc.solutions.breakGlassNone}
            </p>
          </Block>
          {closing.decisions.length ? (
            <Block>
              <h3 className={styles.subhead}>{doc.solutions.decisions}</h3>
              <ul className={styles.list}>
                {closing.decisions.map((decision) => (
                  <li key={decision}>{decision}</li>
                ))}
              </ul>
            </Block>
          ) : null}
        </section>

        {/* 4. Résultats */}
        <section className={styles.section}>
          <SectionTitle index={nextIndex()} icon="mdi:chart-line">
            {doc.sections.results}
          </SectionTitle>
          <Block>
            <h3 className={styles.subhead}>{doc.results.tableTitle}</h3>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{doc.results.indicator}</th>
                  {showStart ? <th className={styles.num}>{doc.results.start}</th> : null}
                  <th className={styles.num}>{endLabel}</th>
                  {showStart ? <th className={styles.num}>{doc.results.delta}</th> : null}
                </tr>
              </thead>
              <tbody>
                {comparisonRows.map(([key, kind]) => (
                  <tr key={key}>
                    <td>{doc.results[key]}</td>
                    {showStart ? (
                      <td className={styles.num}>
                        {kind === "rate" ? pctCell(before[key]) : formatNumber(before[key])}
                      </td>
                    ) : null}
                    <td className={`${styles.num} ${styles.strong}`}>
                      {kind === "rate" ? pctCell(after[key]) : formatNumber(after[key])}
                    </td>
                    {showStart ? (
                      <td className={styles.num}>
                        {kind === "rate"
                          ? rateDeltaCell(before[key], after[key])
                          : countDelta(before[key], after[key])}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </Block>
          <Block className={styles.chart}>
            <h3 className={styles.subhead}>{doc.results.curveTitle}</h3>
            {series.length >= 2 ? (
              <ProgressChart
                series={series}
                target={target}
                rcopy={rcopy}
                formatDate={formatDate}
              />
            ) : (
              <p className={styles.muted}>{doc.results.curveEmpty}</p>
            )}
          </Block>
          <Block>
            <h3 className={styles.subhead}>{doc.results.outcomesTitle}</h3>
            {totals ? (
              <CompareBars
                rows={OUTCOMES_SHOWN.filter((key) => key !== "left" || totals.left > 0).map(
                  (key) => ({
                    key,
                    label: shared.outcomes[key],
                    icon: OUTCOME_META[key]?.icon,
                    tone: OUTCOME_META[key]?.tone || "neutral",
                    end: totals[key] || 0,
                  }),
                )}
                showStart={false}
                endLabel={endLabel}
                formatNumber={formatNumber}
              />
            ) : (
              <p className={styles.muted}>{doc.results.outcomesNoStart}</p>
            )}
          </Block>
          <Block>
            <h3 className={styles.subhead}>{doc.results.levelsTitle}</h3>
            <CompareBars
              rows={LEVEL_ORDER.map((level) => ({
                key: level,
                label: shared.levels[level],
                icon: LEVEL_META[level].icon,
                tone: LEVEL_META[level].tone || "neutral",
                start: showStart ? before.levels?.[level] || 0 : null,
                end: after.levels?.[level] || 0,
              }))}
              showStart={showStart}
              startLabel={doc.results.start}
              endLabel={endLabel}
              formatNumber={formatNumber}
            />
          </Block>
          <Block>
            <h3 className={styles.subhead}>{doc.results.methodsTitle}</h3>
            {methods.length ? (
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{doc.results.method}</th>
                    {showStart ? <th className={styles.num}>{doc.results.start}</th> : null}
                    <th className={styles.num}>{endLabel}</th>
                    {showStart ? <th className={styles.num}>{doc.results.delta}</th> : null}
                    <th className={styles.num}>{doc.results.share}</th>
                  </tr>
                </thead>
                <tbody>
                  {methods.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <Icon
                          icon={METHOD_META[row.key]?.icon || "mdi:key-outline"}
                          className={styles.rowIcon}
                          aria-hidden
                        />
                        {shared.methods[row.key] || row.key}
                      </td>
                      {showStart ? <td className={styles.num}>{formatNumber(row.start)}</td> : null}
                      <td className={`${styles.num} ${styles.strong}`}>{formatNumber(row.end)}</td>
                      {showStart ? (
                        <td className={styles.num}>{countDelta(row.start, row.end)}</td>
                      ) : null}
                      <td className={styles.num}>{formatRate(row.share)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className={styles.muted}>{doc.results.noMethods}</p>
            )}
          </Block>
        </section>

        {/* 5. Administrateurs */}
        <section className={styles.section}>
          <SectionTitle index={nextIndex()} icon="mdi:shield-account-outline">
            {doc.sections.admins}
          </SectionTitle>
          <Block>
            <p className={styles.paragraph}>
              {interpolate(doc.admins.intro, {
                covered: formatNumber(after.adminsCovered),
                admins: formatNumber(after.admins),
              })}
            </p>
          </Block>
          {!usersData ? (
            <Block>
              <p className={styles.muted}>{doc.admins.loading}</p>
            </Block>
          ) : admins.length ? (
            <ChunkedTable
              rows={admins}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: "name",
                  label: doc.admins.name,
                  render: (row) => (
                    <>
                      <AccountCell row={row} />
                      {row.scopeReason === "excluded" ? (
                        <small className={styles.cellNote}>
                          {interpolate(doc.admins.excludedNote, {
                            reason:
                              shared.exclusionReasons[row.exclusion?.reason] ||
                              shared.scopeReasons.excluded,
                          })}
                        </small>
                      ) : null}
                    </>
                  ),
                },
                {
                  key: "roles",
                  label: doc.admins.roles,
                  className: styles.small,
                  render: (row) => (row.roles || []).join(", ") || "—",
                },
                {
                  key: "level",
                  label: doc.admins.level,
                  render: (row) => <LevelBadge level={row.level} shared={shared} />,
                },
                {
                  key: "methods",
                  label: doc.admins.methods,
                  className: styles.small,
                  render: (row) => methodLabels(row.methods, shared),
                },
              ]}
            />
          ) : (
            <Block>
              <p className={styles.muted}>{doc.admins.none}</p>
            </Block>
          )}
        </section>

        {/* 6. Configuration du tenant */}
        {postureNow ? (
          <section className={styles.section}>
            <SectionTitle index={nextIndex()} icon="mdi:cog-outline">
              {doc.sections.posture}
            </SectionTitle>
            <Block>
              <p className={styles.paragraph}>{doc.posture.intro}</p>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{doc.posture.setting}</th>
                    {postureStart ? <th>{doc.results.start}</th> : null}
                    <th>{endLabel}</th>
                  </tr>
                </thead>
                <tbody>
                  {postureRows.map(([key, read]) => (
                    <tr key={key}>
                      <td>{doc.posture[key]}</td>
                      {postureStart ? <td>{read(postureStart) ?? doc.posture.unknown}</td> : null}
                      <td className={styles.strong}>{read(postureNow) ?? doc.posture.unknown}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Block>
            {caPolicies ? (
              caPolicies.length ? (
                <ChunkedTable
                  caption={doc.posture.caTitle}
                  rows={caPolicies}
                  rowKey={(row) => row.id}
                  columns={[
                    { key: "name", label: doc.posture.caName, render: (row) => row.name },
                    {
                      key: "state",
                      label: doc.posture.caState,
                      className: styles.nowrap,
                      render: (row) => shared.caStates[row.state] || row.state,
                    },
                    {
                      key: "control",
                      label: doc.posture.caControl,
                      className: styles.nowrap,
                      render: (row) =>
                        row.requiresMfa
                          ? row.strength || doc.posture.caMfa
                          : row.block
                            ? doc.posture.caBlock
                            : doc.posture.caOther,
                    },
                    {
                      key: "target",
                      label: doc.posture.caTarget,
                      className: styles.small,
                      render: (row) =>
                        row.allUsers
                          ? doc.posture.caAllUsers
                          : [
                              row.roleCount
                                ? interpolate(doc.posture.caRoles, { count: row.roleCount })
                                : null,
                              row.groupCount
                                ? interpolate(doc.posture.caGroups, { count: row.groupCount })
                                : null,
                              row.userCount
                                ? interpolate(doc.posture.caUsers, { count: row.userCount })
                                : null,
                            ]
                              .filter(Boolean)
                              .join(", ") || "—",
                    },
                    {
                      key: "exclusions",
                      label: doc.posture.caExclusions,
                      className: styles.num,
                      render: (row) => formatNumber(row.excludedCount || 0),
                    },
                  ]}
                />
              ) : (
                <Block>
                  <h3 className={styles.subhead}>{doc.posture.caTitle}</h3>
                  <p className={styles.muted}>{doc.posture.caNone}</p>
                </Block>
              )
            ) : rawPosture?.conditionalAccess ? (
              <Block>
                <h3 className={styles.subhead}>{doc.posture.caTitle}</h3>
                <p className={styles.muted}>
                  {interpolate(doc.posture.caUnavailable, {
                    reason:
                      shared.postureErrors[rawPosture.conditionalAccess.error] ||
                      shared.postureErrors.error,
                  })}
                </p>
              </Block>
            ) : null}
            {scoreControls.length ? (
              <ChunkedTable
                caption={`${doc.posture.scoreTitle} — ${interpolate(doc.posture.scoreValue, {
                  current: formatNumber(Math.round(rawPosture.secureScore.current)),
                  max: formatNumber(Math.round(rawPosture.secureScore.max)),
                  rate: formatRate(postureNow.secureScore?.rate),
                })}`}
                rows={scoreControls}
                rowKey={(row) => row.id}
                columns={[
                  { key: "title", label: doc.posture.control, render: (row) => row.title },
                  {
                    key: "points",
                    label: doc.posture.points,
                    className: `${styles.num} ${styles.nowrap}`,
                    render: (row) =>
                      row.max
                        ? `${formatNumber(Math.round(row.score * 10) / 10)} / ${formatNumber(row.max)}`
                        : formatNumber(Math.round(row.score * 10) / 10),
                  },
                ]}
              />
            ) : null}
            {legacyUsers.length ? (
              <ChunkedTable
                caption={doc.posture.legacyTitle}
                rows={legacyUsers.slice(0, 15)}
                rowKey={(row) => row.upn}
                columns={[
                  { key: "upn", label: doc.posture.legacyAccount, render: (row) => row.upn },
                  {
                    key: "apps",
                    label: doc.posture.legacyApps,
                    className: styles.small,
                    render: (row) => (row.apps || []).join(", "),
                  },
                  {
                    key: "count",
                    label: doc.posture.legacyCount,
                    className: styles.num,
                    render: (row) => formatNumber(row.count),
                  },
                ]}
              />
            ) : null}
            {legacyUsers.length > 15 ? (
              <Block>
                <p className={styles.muted}>
                  {interpolate(doc.posture.legacyMore, { count: legacyUsers.length - 15 })}
                </p>
              </Block>
            ) : null}
          </section>
        ) : null}

        {/* 7. Comptes restants et exclusions */}
        <section className={styles.section}>
          <SectionTitle index={nextIndex()} icon="mdi:account-clock-outline">
            {doc.sections.remaining}
          </SectionTitle>
          <Block>
            <h3 className={styles.subhead}>{doc.remaining.pendingTitle}</h3>
            <p className={styles.paragraph}>
              {!usersData
                ? doc.admins.loading
                : remaining.length
                  ? interpolate(doc.remaining.pendingIntro, { count: remaining.length })
                  : doc.remaining.none}
            </p>
          </Block>
          {remaining.length ? (
            <ChunkedTable
              rows={remaining.slice(0, MAX_LIST_ROWS)}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: "account",
                  label: doc.remaining.account,
                  render: (row) => (
                    <>
                      <AccountCell row={row} />
                      {row.admin ? (
                        <span className={styles.tag}>{shared.common.admins}</span>
                      ) : null}
                    </>
                  ),
                },
                {
                  key: "situation",
                  label: doc.remaining.situation,
                  render: (row) => (
                    <span className={row.outcome === "regressed" ? styles.danger : undefined}>
                      {shared.outcomesShort[row.outcome] || row.outcome}
                    </span>
                  ),
                },
                {
                  key: "signin",
                  label: doc.remaining.lastSignIn,
                  className: styles.nowrap,
                  render: (row) => (
                    <>
                      {row.lastSignIn
                        ? formatDate(row.lastSignIn)
                        : sources?.signInActivity === false
                          ? doc.remaining.unknownSignIn
                          : doc.remaining.never}
                      {isStaleSignIn(row) ? (
                        <small className={styles.cellNote}>{doc.remaining.stale}</small>
                      ) : null}
                    </>
                  ),
                },
              ]}
            />
          ) : null}
          {remaining.length > MAX_LIST_ROWS ? (
            <Block>
              <p className={styles.muted}>
                {interpolate(doc.remaining.more, { count: remaining.length - MAX_LIST_ROWS })}
              </p>
            </Block>
          ) : null}
          <Block>
            <h3 className={styles.subhead}>{doc.remaining.exclusionsTitle}</h3>
            <p className={styles.paragraph}>
              {exclusions.length ? doc.remaining.exclusionsIntro : doc.remaining.noExclusions}
            </p>
          </Block>
          {exclusions.length ? (
            <ChunkedTable
              rows={exclusions}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: "account",
                  label: doc.remaining.account,
                  render: (row) => <AccountCell row={row} />,
                },
                {
                  key: "reason",
                  label: doc.remaining.reason,
                  render: (row) => shared.exclusionReasons[row.reason] || row.reason,
                },
                {
                  key: "note",
                  label: doc.remaining.note,
                  className: styles.small,
                  render: (row) => row.note || "—",
                },
              ]}
            />
          ) : null}
        </section>

        {/* 8. Déroulement */}
        <section className={styles.section}>
          <SectionTitle index={nextIndex()} icon="mdi:timeline-clock-outline">
            {doc.sections.timeline}
          </SectionTitle>
          <Block>
            <h3 className={styles.subhead}>{doc.timeline.eventsTitle}</h3>
          </Block>
          {timeline.length ? (
            chunk(timeline, TABLE_CHUNK).map((part, partIndex) => (
              <Block key={partIndex}>
                <ol className={styles.timeline}>
                  {part.map((event) => {
                    const meta = EVENT_META[event.type] || EVENT_META.note;
                    const extra = eventDetail(event, shared, formatNumber);
                    return (
                      <li key={event.id} className={styles.timelineItem}>
                        <span className={styles.timelineDate}>{formatDate(eventDate(event))}</span>
                        <Icon
                          icon={meta.icon}
                          className={`${styles.timelineIcon} ${meta.tone ? styles[meta.tone] || "" : ""}`}
                          aria-hidden
                        />
                        <span className={styles.timelineBody}>
                          <strong>
                            {isExternalCommunication(event)
                              ? shared.events.communicationExternal
                              : shared.events[event.type] || event.type}
                          </strong>
                          {extra ? <small>{extra}</small> : null}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </Block>
            ))
          ) : (
            <Block>
              <p className={styles.muted}>{doc.timeline.none}</p>
            </Block>
          )}
          {steps.length ? (
            <ChunkedTable
              caption={doc.timeline.stepsTitle}
              rows={steps}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: "step",
                  label: doc.timeline.step,
                  render: (row) => row.name,
                },
                {
                  key: "kind",
                  label: doc.timeline.kind,
                  className: styles.small,
                  render: (row) => shared.stepKinds[stepKind(row)],
                },
                {
                  key: "state",
                  label: doc.timeline.state,
                  className: styles.nowrap,
                  render: (row) => (
                    <span className={row.completed ? styles.good : styles.mutedText}>
                      <Icon
                        icon={
                          row.completed
                            ? "mdi:check-circle-outline"
                            : "mdi:checkbox-blank-circle-outline"
                        }
                        aria-hidden
                      />{" "}
                      {row.completed ? doc.timeline.done : doc.timeline.open}
                    </span>
                  ),
                },
                {
                  key: "date",
                  label: doc.timeline.date,
                  className: styles.nowrap,
                  render: (row) =>
                    row.end_at || row.due_date || row.start_at
                      ? formatDate(row.end_at || row.due_date || row.start_at)
                      : "—",
                },
              ]}
            />
          ) : (
            <Block>
              <h3 className={styles.subhead}>{doc.timeline.stepsTitle}</h3>
              <p className={styles.muted}>{doc.timeline.noSteps}</p>
            </Block>
          )}
        </section>

        {/* 9. Recommandations */}
        <section className={styles.section}>
          <SectionTitle index={nextIndex()} icon="mdi:lightbulb-on-outline">
            {doc.sections.recommendations}
          </SectionTitle>
          <Block>
            <p className={styles.paragraph}>
              {insights.length ? doc.recommendations.intro : doc.recommendations.none}
            </p>
          </Block>
          {insights.map((insight) => {
            const text = shared.insights[insight.id];
            if (!text) return null;
            return (
              <Block
                key={insight.id}
                className={`${styles.insight} ${styles[`insight_${insight.tone}`] || ""}`}
              >
                <Icon
                  icon={INSIGHT_ICONS[insight.tone] || INSIGHT_ICONS.info}
                  className={styles.insightIcon}
                  aria-hidden
                />
                <span>
                  <strong>{interpolate(text.title, { count: insight.count ?? "" })}</strong>
                  <small>{text.text}</small>
                </span>
              </Block>
            );
          })}
          {closing.nextSteps.length ? (
            <Block>
              <h3 className={styles.subhead}>{doc.recommendations.nextSteps}</h3>
              <ol className={styles.list}>
                {closing.nextSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </Block>
          ) : null}
        </section>

        {/* 10. Annexe */}
        <section className={`${styles.section} ${styles.appendix}`}>
          <SectionTitle index={nextIndex()} icon="mdi:book-open-variant">
            {doc.sections.appendix}
          </SectionTitle>
          {[
            ["snapshotsTitle", "snapshots"],
            ["countsTitle", "counts"],
            ["phishingTitle", "phishing"],
          ].map(([title, body]) => (
            <Block key={title}>
              <h3 className={styles.subhead}>{doc.appendix[title]}</h3>
              <p className={styles.paragraph}>{doc.appendix[body]}</p>
            </Block>
          ))}
          {sources ? (
            <Block>
              <h3 className={styles.subhead}>{doc.appendix.sourcesTitle}</h3>
              <ul className={styles.list}>
                <li>
                  {sources.registration === "perUser"
                    ? doc.appendix.sourcePerUser
                    : doc.appendix.sourceReport}
                </li>
                <li>
                  {sources.signInActivity
                    ? doc.appendix.sourceSignInOn
                    : doc.appendix.sourceSignInOff}
                </li>
                <li>
                  {sources.administrators
                    ? doc.appendix.sourceAdminsOn
                    : doc.appendix.sourceAdminsOff}
                </li>
              </ul>
            </Block>
          ) : null}
        </section>
      </article>
    </ReportBrandingChrome>
  );
});

export default CampaignReportDocument;
