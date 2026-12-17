import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { UiKitButton } from "../../UiKit";
import ConfirmModal from "../../Misc/ConfirmModal/ConfirmModal";
import ContextMenu from "../../Misc/ContextMenu/ContextMenu";
import { usePermissions } from "../../../contexts/PermissionsContext";
import { useAppFormatters, useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { showError, showSuccess } from "../../../utils/toast";
import {
  addCampaignEvent,
  captureCampaign,
  deleteCampaign,
  finishCampaign,
  launchCampaign,
  pauseCampaign,
  reopenCampaign,
  resetCampaign,
  resumeCampaign,
} from "../../../api/campaigns";
import {
  BarList,
  InsightList,
  IntegrationDetailShell,
  IntegrationDetailSkeleton,
  IntegrationEmptyState,
  KeyValueGrid,
  KpiGrid,
  KpiTile,
  Meter,
  Section,
  SyncButton,
  Timeline,
  formatRelative,
  integrationDetailStyles as kit,
  useIntegrationCopy,
} from "../../IntegrationDetail";
import CampaignWizard from "../CampaignWizard";
import CampaignReportTab from "../campaignReport/CampaignReportTab";
import { campaignErrorMessage, getCampaignCopy, interpolate } from "../campaignI18n";
import {
  ENFORCEMENT_ICONS,
  EVENT_META,
  LEVEL_META,
  LEVEL_ORDER,
  METHOD_META,
  METHOD_ORDER,
  OUTCOME_META,
  STATUS_META,
  buildProgressSeries,
  daysUntilEnd,
  eventDate,
  formatDelta,
  formatRate,
  isExternalCommunication,
  latestSummary,
  rateDelta,
  rateToneForTarget,
} from "../campaignModel";
import CampaignAccountsTab from "./CampaignAccountsTab";
import CampaignCommsTab from "./CampaignCommsTab";
import CampaignPlanTab from "./CampaignPlanTab";
import CampaignPostureTab from "./CampaignPostureTab";
import CampaignProgressChart from "./CampaignProgressChart";
import { getCampaignDetailCopy } from "./campaignDetailI18n";
import { useCampaignDetail } from "./useCampaignDetail";
import styles from "./campaignDetail.module.css";

const LIFECYCLE = ["scoping", "diagnostic", "launch", "followUp", "closing", "report"];
const TIMELINE_TONE = { accent: "info", good: "good", warn: "warn", danger: "danger" };

function lifecycleIndex(detail) {
  const { campaign, summaries, events } = detail;
  if (campaign.status === "en_preparation") return summaries.current ? 2 : 1;
  if (campaign.status === "active" || campaign.status === "suspendue") return 3;
  const published = events.some((e) => e.type === "report_published" || e.type === "report_sent");
  return published ? 6 : 5;
}

function Lifecycle({ copy, index }) {
  return (
    <ol className={styles.lifecycle} aria-label={copy.lifecycle.title}>
      {LIFECYCLE.map((key, i) => {
        const state = i < index ? styles.done : i === index ? styles.current : "";
        return (
          <li
            key={key}
            className={`${styles.lifecycleStep} ${state}`}
            aria-current={i === index ? "step" : undefined}
          >
            <span className={styles.lifecycleBar} aria-hidden />
            <span className={styles.lifecycleLabel}>
              {i < index ? <Icon icon="mdi:check" aria-hidden /> : null}
              {copy.lifecycle.steps[key]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function eventItem(event, shared, formatDate) {
  const meta = EVENT_META[event.type] || { icon: "mdi:circle-small", tone: null };
  const p = event.payload || {};
  const parts = [];
  if (p.rate != null && p.population != null) {
    parts.push(
      interpolate(shared.eventDetails.rate, {
        rate: Math.round(p.rate),
        covered: p.covered ?? "—",
        population: p.population,
      }),
    );
  }
  const external = isExternalCommunication(event);
  if (external) {
    if (p.subject) parts.push(`« ${p.subject} »`);
    parts.push(shared.channels[p.channel] || shared.channels.other);
    parts.push(interpolate(shared.eventDetails.occurredOn, { date: formatDate(eventDate(event)) }));
    if (p.recipientsText) parts.push(p.recipientsText);
  } else if (event.type === "communication") {
    if (p.subject) parts.push(`« ${p.subject} »`);
    parts.push(interpolate(shared.eventDetails.recipients, { sent: p.sent ?? 0 }));
    if (p.failed) parts.push(interpolate(shared.eventDetails.failed, { failed: p.failed }));
  }
  if (event.type === "excluded" || event.type === "included") {
    if (p.reason) parts.push(shared.exclusionReasons[p.reason] || p.reason);
    if (Array.isArray(p.accounts)) parts.push(p.accounts.join(", "));
    if (p.note) parts.push(p.note);
  }
  if (event.type === "updated" && Array.isArray(p.fields)) {
    parts.push(p.fields.map((field) => shared.eventDetails.fields[field] || field).join(", "));
  }
  if (event.type === "step_completed" && p.step) parts.push(p.step);
  if (event.type === "sync_failed")
    parts.push(shared.errors[`capture_${p.code}`] || p.message || "");
  if ((event.type === "report_published" || event.type === "report_sent") && p.fileName) {
    parts.push(p.fileName);
  }
  if (event.type === "paused" && p.reason) parts.push(p.reason);
  if (p.text) parts.push(p.text);
  if (event.actor_name) parts.push(event.actor_name);
  return {
    id: event.id,
    at: event.created_at,
    tone: TIMELINE_TONE[meta.tone],
    icon: meta.icon,
    title: external ? shared.events.communicationExternal : shared.events[event.type] || event.type,
    detail: parts.filter(Boolean).join(" · "),
  };
}

function nextAction(detail, summary) {
  const { campaign, objectives } = detail;
  if (campaign.status === "en_preparation")
    return detail.summaries.current ? "reviewScope" : "needDiagnostic";
  if (campaign.status === "suspendue") return "paused";
  if (campaign.status === "inactive") return "finished";
  if (objectives?.allMet) return "readyToClose";
  const days = daysUntilEnd(campaign.end_date);
  if (days != null && days < 0) return "overdue";
  return summary ? "followUp" : "needDiagnostic";
}

/* ------------------------------------------------------------------ */
/* Vue d'ensemble                                                      */
/* ------------------------------------------------------------------ */

function OverviewTab({ copy, shared, detail, canManage, busy, actions, goTo, onConfigure }) {
  const { formatDate } = useAppFormatters();
  const { campaign, summaries, objectives, comparison, insights } = detail;
  const summary = latestSummary(detail);
  const config = campaign.config;
  const target = config.objectives.usersRate;
  const start = summaries.start;
  const nextKey = nextAction(detail, summary);
  const next = copy.next[nextKey];
  const o = copy.overview;
  const days = daysUntilEnd(campaign.end_date);
  const adminsPending = summary ? summary.admins - summary.adminsCovered : 0;
  const series = useMemo(
    () => buildProgressSeries(detail.points, campaign, target),
    [detail.points, campaign, target],
  );
  const nextTone =
    nextKey === "readyToClose" || nextKey === "finished"
      ? "good"
      : nextKey === "overdue" || nextKey === "paused"
        ? "warn"
        : null;

  const nextButtons = {
    needDiagnostic: canManage ? (
      <SyncButton
        busy={busy === "capture"}
        onClick={actions.capture}
        label={copy.actions.diagnostic}
        busyLabel={copy.actions.capturing}
        icon="mdi:stethoscope"
      />
    ) : null,
    reviewScope: (
      <>
        <UiKitButton
          variant="secondary"
          icon="mdi:account-search-outline"
          onClick={() => goTo("accounts", "all")}
        >
          {copy.tabs.accounts}
        </UiKitButton>
        {canManage ? (
          <UiKitButton
            variant="primary"
            icon="mdi:rocket-launch-outline"
            onClick={() => actions.ask("launch")}
          >
            {copy.actions.launch}
          </UiKitButton>
        ) : null}
      </>
    ),
    followUp: (
      <>
        <UiKitButton
          variant="secondary"
          icon="mdi:account-clock-outline"
          onClick={() => goTo("accounts", "actionable")}
        >
          {copy.tabs.accounts}
        </UiKitButton>
        <UiKitButton
          variant="primary"
          icon="mdi:email-fast-outline"
          onClick={() => goTo("communication")}
        >
          {copy.tabs.communication}
        </UiKitButton>
      </>
    ),
    readyToClose: canManage ? (
      <UiKitButton
        variant="primary"
        icon="mdi:flag-checkered"
        onClick={() => actions.ask("finish")}
      >
        {copy.actions.finish}
      </UiKitButton>
    ) : null,
    overdue: canManage ? (
      <>
        <UiKitButton variant="secondary" icon="mdi:calendar-edit" onClick={() => onConfigure(1)}>
          {copy.actions.configure}
        </UiKitButton>
        <UiKitButton
          variant="primary"
          icon="mdi:flag-checkered"
          onClick={() => actions.ask("finish")}
        >
          {copy.actions.finish}
        </UiKitButton>
      </>
    ) : null,
    paused: canManage ? (
      <UiKitButton variant="primary" icon="mdi:play" onClick={actions.resume}>
        {copy.actions.resume}
      </UiKitButton>
    ) : null,
    finished: (
      <UiKitButton variant="primary" icon="mdi:file-chart-outline" onClick={() => goTo("report")}>
        {copy.actions.report}
      </UiKitButton>
    ),
  }[nextKey];

  const delta = rateDelta(start?.rate, summary?.rate);
  const insightItems = (insights || []).map((item, index) => {
    const text = shared.insights[item.id] || { title: item.id, text: "" };
    const [tab, filter] = String(item.target || "").split(":");
    return {
      id: `${item.id}-${index}`,
      tone: item.tone,
      icon:
        item.tone === "danger"
          ? "mdi:alert-octagon-outline"
          : item.tone === "warn"
            ? "mdi:alert-outline"
            : item.tone === "good"
              ? "mdi:check-decagram-outline"
              : "mdi:information-outline",
      title: interpolate(text.title, { count: item.count ?? "" }),
      detail: text.text,
      onAction: item.target ? () => goTo(tab === "users" ? "accounts" : tab, filter) : undefined,
      actionLabel: item.target
        ? copy.tabs[tab === "users" ? "accounts" : tab] || copy.tabs.accounts
        : undefined,
    };
  });

  const scopeText = interpolate(o.strategy.scopeText, {
    guests: config.scope.includeGuests ? o.strategy.scopeGuests : "",
    unlicensed: config.scope.includeUnlicensed ? o.strategy.scopeUnlicensed : "",
    service: config.scope.excludeServiceAccounts ? o.strategy.scopeService : "",
  });
  const exclusionCount = Object.keys(config.scope.exclusions || {}).length;

  return (
    <div className={kit.stack}>
      <div className={`${styles.nextCard} ${nextTone ? styles[`nextCard_${nextTone}`] : ""}`}>
        <span className={styles.nextIcon} aria-hidden>
          <Icon icon={STATUS_META[campaign.status]?.icon || "mdi:flag-outline"} />
        </span>
        <div className={styles.nextText}>
          <span className={styles.nextEyebrow}>{copy.next.title}</span>
          <h2 className={styles.nextTitle}>
            {interpolate(next.title, { pending: summary?.pending ?? 0 })}
          </h2>
          <p className={styles.nextBody}>
            {interpolate(next.text, {
              population: summary?.population ?? 0,
              covered: summary?.covered ?? 0,
            })}
          </p>
        </div>
        {nextButtons ? <div className={styles.nextActions}>{nextButtons}</div> : null}
      </div>
      <Lifecycle copy={copy} index={lifecycleIndex(detail)} />

      {summary ? (
        <KpiGrid min={180}>
          <KpiTile
            icon="mdi:shield-account-outline"
            label={copy.kpi.covered}
            value={formatRate(summary.rate)}
            sub={[
              interpolate(copy.kpi.coveredSub, {
                covered: summary.covered,
                population: summary.population,
              }),
              delta != null && campaign.launched_at
                ? interpolate(copy.kpi.sinceStart, { delta: formatDelta(delta) })
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            tone={rateToneForTarget(summary.rate, target)}
          />
          <KpiTile
            icon="mdi:shield-crown-outline"
            label={copy.kpi.admins}
            value={summary.admins ? formatRate(summary.adminRate) : "—"}
            sub={
              summary.admins
                ? interpolate(copy.kpi.adminsSub, {
                    covered: summary.adminsCovered,
                    total: summary.admins,
                  })
                : copy.kpi.noAdmins
            }
            tone={
              summary.admins
                ? rateToneForTarget(summary.adminRate, config.objectives.adminsRate)
                : null
            }
            onClick={adminsPending ? () => goTo("accounts", "adminsPending") : undefined}
          />
          <KpiTile
            icon="mdi:account-clock-outline"
            label={copy.kpi.pending}
            value={summary.pending}
            sub={adminsPending ? interpolate(copy.kpi.pendingSub, { admins: adminsPending }) : null}
            tone={summary.pending ? (adminsPending ? "danger" : "warn") : "good"}
            onClick={summary.pending ? () => goTo("accounts", "actionable") : undefined}
          />
          {comparison?.hasStart ? (
            <KpiTile
              icon="mdi:account-plus-outline"
              label={copy.kpi.enrolled}
              value={(comparison.totals.enrolled || 0) + (comparison.totals.upgraded || 0)}
              tone="accent"
              onClick={() => goTo("accounts", "enrolled")}
            />
          ) : null}
          <KpiTile
            icon="mdi:shield-key-outline"
            label={copy.kpi.phishingResistant}
            value={formatRate(summary.phishingResistantRate)}
            sub={interpolate(copy.kpi.phishingResistantSub, { count: summary.phishingResistant })}
          />
          <KpiTile
            icon="mdi:calendar-clock"
            label={copy.kpi.deadline}
            value={campaign.end_date ? formatDate(campaign.end_date) : "—"}
            sub={
              days == null
                ? shared.common.notScheduled
                : campaign.status === "inactive"
                  ? shared.statuses.inactive
                  : days < 0
                    ? interpolate(shared.common.overdue, { count: -days })
                    : days === 0
                      ? shared.common.dueToday
                      : interpolate(shared.common.daysLeft, { count: days })
            }
            tone={campaign.status !== "inactive" && days != null && days < 0 ? "danger" : null}
          />
        </KpiGrid>
      ) : null}

      {summary ? (
        <div className={kit.gridMain}>
          <Section
            title={o.progressTitle}
            description={o.progressDescription}
            icon="mdi:chart-line"
          >
            {series.length >= 2 ? (
              <CampaignProgressChart
                data={series}
                target={target}
                labels={{
                  users: o.seriesUsers,
                  admins: o.seriesAdmins,
                  planned: o.seriesPlanned,
                  target: shared.common.target,
                }}
              />
            ) : (
              <p className={kit.note}>{o.progressEmpty}</p>
            )}
          </Section>
          <Section title={o.objectivesTitle} icon="mdi:bullseye-arrow">
            <div className={kit.stack}>
              {objectives ? (
                <>
                  <Meter
                    label={o.objectiveUsers}
                    value={summary.rate ?? 0}
                    max={100}
                    target={target}
                    tone={objectives.users.met ? "good" : rateToneForTarget(summary.rate, target)}
                    valueLabel={`${formatRate(summary.rate)} / ${target} %`}
                  />
                  <p className={kit.note}>
                    {objectives.users.met
                      ? o.objectiveMet
                      : interpolate(o.objectiveMissing, { count: objectives.users.missing })}
                  </p>
                  {summary.admins ? (
                    <>
                      <Meter
                        label={o.objectiveAdmins}
                        value={summary.adminRate ?? 0}
                        max={100}
                        target={config.objectives.adminsRate}
                        tone={objectives.admins.met ? "good" : "danger"}
                        valueLabel={`${formatRate(summary.adminRate)} / ${config.objectives.adminsRate} %`}
                      />
                      <p className={kit.note}>
                        {objectives.admins.met
                          ? o.objectiveMet
                          : interpolate(o.objectiveMissing, { count: objectives.admins.missing })}
                      </p>
                    </>
                  ) : null}
                  {objectives.phishingResistantAdmins ? (
                    <Meter
                      label={o.objectivePhishing}
                      value={objectives.phishingResistantAdmins.value ?? 0}
                      max={100}
                      target={100}
                      tone={objectives.phishingResistantAdmins.met ? "good" : "warn"}
                      valueLabel={formatRate(objectives.phishingResistantAdmins.value)}
                    />
                  ) : null}
                </>
              ) : null}
            </div>
          </Section>
        </div>
      ) : null}

      <div className={kit.grid2}>
        <Section title={o.insightsTitle} icon="mdi:lightbulb-on-outline">
          {summary ? (
            <InsightList items={insightItems} emptyTitle={o.insightsEmpty} />
          ) : (
            <p className={kit.note}>{o.insightsNoData}</p>
          )}
        </Section>
        <Section
          title={o.strategyTitle}
          icon={ENFORCEMENT_ICONS[config.enforcement.mode]}
          action={
            canManage ? (
              <UiKitButton variant="ghost" icon="mdi:pencil-outline" onClick={() => onConfigure(2)}>
                {o.strategyEdit}
              </UiKitButton>
            ) : null
          }
        >
          <KeyValueGrid
            min={170}
            items={[
              {
                key: "mode",
                label: o.strategy.mode,
                value: shared.enforcementModes[config.enforcement.mode].label,
              },
              {
                key: "strength",
                label: o.strategy.strength,
                value: shared.strengths[config.enforcement.strength],
              },
              {
                key: "methods",
                label: o.strategy.methods,
                value: config.methods.allowed.map((m) => shared.methods[m] || m).join(", "),
              },
              {
                key: "preferred",
                label: o.strategy.preferred,
                value: shared.methods[config.methods.preferred],
              },
              {
                key: "legacy",
                label: o.strategy.legacy,
                value: config.enforcement.blockLegacyAuth
                  ? o.strategy.legacyBlocked
                  : o.strategy.legacyAllowed,
              },
              {
                key: "nudge",
                label: o.strategy.nudge,
                value: config.enforcement.registrationCampaign ? o.strategy.on : o.strategy.off,
              },
              {
                key: "grace",
                label: o.strategy.grace,
                value: interpolate(o.strategy.graceDays, {
                  count: config.enforcement.gracePeriodDays,
                }),
              },
              { key: "scope", label: o.strategy.scope, value: scopeText },
              {
                key: "exclusions",
                label: o.strategy.exclusions,
                value: interpolate(o.strategy.exclusionsCount, { count: exclusionCount }),
              },
            ]}
          />
          {config.enforcement.notes ? <p className={kit.note}>{config.enforcement.notes}</p> : null}
        </Section>
      </div>

      {summary ? (
        <div className={kit.grid2}>
          <Section
            title={o.levelsTitle}
            description={o.levelsDescription}
            icon="mdi:shield-half-full"
          >
            <BarList
              total={summary.population}
              items={LEVEL_ORDER.map((level) => ({
                key: level,
                label: shared.levels[level],
                value: summary.levels[level] || 0,
                icon: LEVEL_META[level].icon,
                tone: LEVEL_META[level].tone,
              }))}
              onSelect={(item) =>
                item.key === "none"
                  ? goTo("accounts", "actionable")
                  : item.key === "phone"
                    ? goTo("accounts", "phoneOnly")
                    : undefined
              }
            />
          </Section>
          <Section title={o.methodsTitle} icon="mdi:key-chain">
            <BarList
              total={summary.population}
              items={METHOD_ORDER.map((method) => ({
                key: method,
                label: shared.methods[method],
                value: summary.methods[method] || 0,
                icon: METHOD_META[method].icon,
              }))}
            />
          </Section>
        </div>
      ) : null}

      {start && summary && campaign.launched_at ? (
        <div className={kit.grid2}>
          <Section title={o.comparisonTitle} icon="mdi:compare-horizontal">
            <table className={styles.compare}>
              <thead>
                <tr>
                  <th scope="col" />
                  <th scope="col">{shared.common.start}</th>
                  <th scope="col">
                    {campaign.status === "inactive" ? shared.common.end : shared.common.current}
                  </th>
                  <th scope="col">{shared.common.delta}</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["rate", (s) => s.rate, true],
                  ["covered", (s) => s.covered, false],
                  ["population", (s) => s.population, false],
                  ["adminRate", (s) => s.adminRate, true],
                  ["phishing", (s) => s.phishingResistant, false],
                  ["pending", (s) => s.pending, false],
                ].map(([key, pick, isRate]) => {
                  const a = pick(start);
                  const b = pick(summary);
                  const d = rateDelta(a, b);
                  const good = key === "pending" ? d < 0 : d > 0;
                  const neutral = key === "population";
                  return (
                    <tr key={key}>
                      <th scope="row">{o.compareRows[key]}</th>
                      <td>{isRate ? formatRate(a) : (a ?? "—")}</td>
                      <td>{isRate ? formatRate(b) : (b ?? "—")}</td>
                      <td
                        className={d && !neutral ? (good ? styles.deltaUp : styles.deltaDown) : ""}
                      >
                        {formatDelta(d)}
                        {isRate && d != null ? ` ${shared.common.points}` : ""}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {start.legacy ? <p className={styles.legacyNotice}>{o.legacyNotice}</p> : null}
          </Section>
          {comparison?.hasStart ? (
            <Section title={o.outcomesTitle} icon="mdi:account-switch-outline">
              <BarList
                items={[
                  "enrolled",
                  "upgraded",
                  "alreadyCovered",
                  "pending",
                  "regressed",
                  "left",
                ].map((key) => ({
                  key,
                  label: shared.outcomes[key],
                  value: comparison.totals[key] || 0,
                  icon: OUTCOME_META[key].icon,
                  tone: OUTCOME_META[key].tone || "muted",
                }))}
                onSelect={(item) =>
                  goTo(
                    "accounts",
                    item.key === "pending"
                      ? "actionable"
                      : item.key === "upgraded"
                        ? "enrolled"
                        : item.key === "alreadyCovered"
                          ? "covered"
                          : item.key === "left"
                            ? "all"
                            : item.key,
                  )
                }
              />
            </Section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Journal                                                             */
/* ------------------------------------------------------------------ */

function JournalTab({ copy, shared, campaign, events, canManage, onEventsChange }) {
  const { formatDate } = useAppFormatters();
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const items = useMemo(
    () => events.map((event) => eventItem(event, shared, formatDate)),
    [events, shared, formatDate],
  );
  const add = async (event) => {
    event.preventDefault();
    if (!text.trim()) return;
    setSaving(true);
    try {
      const result = await addCampaignEvent(campaign.id, { type: "note", text: text.trim() });
      onEventsChange(result.events);
      setText("");
      showSuccess(copy.journal.added);
    } catch (err) {
      showError(campaignErrorMessage(err, shared));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className={kit.stack}>
      {canManage ? (
        <Section title={copy.journal.addTitle} icon="mdi:note-plus-outline">
          <form className={styles.noteComposer} onSubmit={add}>
            <textarea
              className={styles.textarea}
              placeholder={copy.journal.placeholder}
              value={text}
              maxLength={4000}
              onChange={(e) => setText(e.target.value)}
              aria-label={copy.journal.placeholder}
            />
            <div className={styles.formActions}>
              <UiKitButton variant="secondary" type="submit" disabled={saving || !text.trim()}>
                {copy.journal.add}
              </UiKitButton>
            </div>
          </form>
        </Section>
      ) : null}
      <Section title={copy.journal.history} icon="mdi:history">
        <Timeline items={items} limit={200} emptyLabel={copy.journal.empty} />
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

const DIALOGS = {
  launch: { icon: "mdi:rocket-launch-outline", title: "launchTitle", text: "launchText" },
  finish: { icon: "mdi:flag-checkered", title: "finishTitle", text: "finishText" },
  finishLatest: { icon: "mdi:history", title: "finishTitle", text: null },
  pause: { icon: "mdi:pause-circle-outline", title: "pauseTitle", text: "pauseText" },
  reopen: { icon: "mdi:restore", title: "reopenTitle", text: "reopenText" },
  reset: { icon: "mdi:backup-restore", title: "resetTitle", text: "resetText", danger: true },
  delete: { icon: "mdi:trash-can-outline", title: "deleteTitle", text: "deleteText", danger: true },
};

export default function CampaignDetailPage({ onNavigate, campaignData }) {
  const locale = useAppLocale();
  const copy = useMemo(() => getCampaignDetailCopy(locale), [locale]);
  const shared = useMemo(() => getCampaignCopy(locale), [locale]);
  const kitCopy = useIntegrationCopy();
  const { formatDate, formatDateTime } = useAppFormatters();
  const { can } = usePermissions();
  const canManage = can("clients_detail.campaigns");
  const state = useCampaignDetail(campaignData);
  const {
    detail,
    loading,
    error,
    usersData,
    usersLoading,
    busy,
    run,
    applyDetail,
    setEvents,
    setSteps,
  } = state;
  const [tab, setTab] = useState("overview");
  const [accountFilter, setAccountFilter] = useState("actionable");
  const [dialog, setDialog] = useState(null);
  const [wizard, setWizard] = useState(null);
  const [menu, setMenu] = useState(null);

  const campaign = detail?.campaign || null;

  useEffect(() => {
    if (!campaign || !window.updateTabTitle) return;
    window.updateTabTitle("CampaignDetail", {
      id: campaign.id,
      campaignId: campaign.id,
      name: campaign.name,
      clientName: campaign.client_name,
      client_id: campaign.client_id,
    });
  }, [campaign]);

  const goTo = useCallback((nextTab, filter) => {
    if (nextTab === "accounts" && filter) setAccountFilter(filter);
    setTab(nextTab);
  }, []);

  const perform = useCallback(
    async (key, task, { toast, refreshUsers = true, onError } = {}) => {
      setDialog(null);
      const result = await run(key, task, { refreshUsers });
      if (result.ok) {
        if (toast) showSuccess(toast);
      } else if (onError) {
        onError(result.error);
      } else {
        showError(campaignErrorMessage(result.error, shared));
      }
      return result;
    },
    [run, shared],
  );

  const actions = useMemo(
    () => ({
      ask: (key) => setDialog(key),
      capture: () =>
        perform("capture", () => captureCampaign(campaign.id), {
          toast:
            campaign.status === "en_preparation" ? copy.toasts.diagnostic : copy.toasts.captured,
        }),
      resume: () =>
        perform("resume", () => resumeCampaign(campaign.id), {
          toast: copy.toasts.resumed,
          refreshUsers: false,
        }),
    }),
    [campaign, copy, perform],
  );

  const confirmDialog = async () => {
    const id = campaign.id;
    switch (dialog) {
      case "launch":
        await perform("launch", () => launchCampaign(id), { toast: copy.toasts.launched });
        break;
      case "finish":
        if (
          (
            await perform("finish", () => finishCampaign(id), {
              toast: copy.toasts.finished,
              onError: (err) => {
                if (String(err?.code || "").startsWith("capture_") && detail.summaries.current) {
                  setDialog("finishLatest");
                } else {
                  showError(campaignErrorMessage(err, shared));
                }
              },
            })
          ).ok
        ) {
          setTab("report");
        }
        break;
      case "finishLatest":
        if (
          (
            await perform("finish", () => finishCampaign(id, { useLatest: true }), {
              toast: copy.toasts.finished,
            })
          ).ok
        ) {
          setTab("report");
        }
        break;
      case "pause":
        await perform("pause", () => pauseCampaign(id), {
          toast: copy.toasts.paused,
          refreshUsers: false,
        });
        break;
      case "reopen":
        await perform("reopen", () => reopenCampaign(id), { toast: copy.toasts.reopened });
        break;
      case "reset":
        await perform("reset", () => resetCampaign(id), { toast: copy.toasts.reset });
        break;
      case "delete": {
        setDialog(null);
        try {
          await deleteCampaign(id);
          showSuccess(copy.toasts.deleted);
          onNavigate?.("Campaigns", { refresh: Date.now() });
        } catch (err) {
          showError(campaignErrorMessage(err, shared));
        }
        break;
      }
      default:
        setDialog(null);
    }
  };

  if (loading && !detail) {
    return (
      <IntegrationDetailShell
        brand="campaign"
        brandIcon="mdi:shield-lock-outline"
        eyebrow={copy.eyebrow}
        title="…"
      >
        <IntegrationDetailSkeleton blocks={4} />
      </IntegrationDetailShell>
    );
  }

  if (!detail) {
    const notFound = error?.status === 404 || error?.code === "not_found";
    return (
      <IntegrationEmptyState
        icon={notFound ? "mdi:file-question-outline" : "mdi:alert-circle-outline"}
        title={notFound ? copy.notFound : copy.loadError}
        text={notFound ? null : campaignErrorMessage(error, shared)}
        action={
          notFound ? (
            <UiKitButton variant="secondary" onClick={() => onNavigate?.("Campaigns")}>
              {copy.actions.back}
            </UiKitButton>
          ) : (
            <UiKitButton variant="secondary" onClick={state.reload}>
              {copy.actions.retry}
            </UiKitButton>
          )
        }
      />
    );
  }

  const summary = latestSummary(detail);
  const status = campaign.status;
  const pendingCount = summary?.pending ?? 0;
  const adminsPending = summary ? summary.admins - summary.adminsCovered : 0;
  const statusMeta = STATUS_META[status] || STATUS_META.en_preparation;

  const headerActions = [];
  if (canManage) {
    if (status === "en_preparation") {
      headerActions.push(
        <UiKitButton
          key="cfg"
          variant="ghost"
          icon="mdi:tune-variant"
          onClick={() => setWizard({ step: 0 })}
        >
          {copy.actions.configure}
        </UiKitButton>,
        <SyncButton
          key="diag"
          busy={busy === "capture"}
          onClick={actions.capture}
          label={detail.summaries.current ? copy.actions.diagnosticAgain : copy.actions.diagnostic}
          busyLabel={copy.actions.capturing}
          icon="mdi:stethoscope"
        />,
        <UiKitButton
          key="launch"
          variant="primary"
          icon="mdi:rocket-launch-outline"
          disabled={Boolean(busy)}
          onClick={() => setDialog("launch")}
        >
          {copy.actions.launch}
        </UiKitButton>,
      );
    } else if (status === "active") {
      headerActions.push(
        <SyncButton
          key="capture"
          busy={busy === "capture"}
          onClick={actions.capture}
          label={copy.actions.capture}
          busyLabel={copy.actions.capturing}
        />,
        <UiKitButton
          key="finish"
          variant="primary"
          icon="mdi:flag-checkered"
          disabled={Boolean(busy)}
          onClick={() => setDialog("finish")}
        >
          {copy.actions.finish}
        </UiKitButton>,
      );
    } else if (status === "suspendue") {
      headerActions.push(
        <UiKitButton
          key="resume"
          variant="primary"
          icon="mdi:play"
          disabled={Boolean(busy)}
          onClick={actions.resume}
        >
          {copy.actions.resume}
        </UiKitButton>,
      );
    } else if (status === "inactive") {
      headerActions.push(
        <UiKitButton
          key="report"
          variant="primary"
          icon="mdi:file-chart-outline"
          onClick={() => setTab("report")}
        >
          {copy.actions.report}
        </UiKitButton>,
      );
    }
    headerActions.push(
      <UiKitButton
        key="more"
        square
        variant="ghost"
        icon="mdi:dots-horizontal"
        aria-label={copy.actions.more}
        title={copy.actions.more}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setMenu({ x: rect.right - 220, y: rect.bottom + 6 });
        }}
      />,
    );
  }

  const menuItems = [
    status !== "en_preparation"
      ? {
          key: "cfg",
          label: copy.actions.configure,
          icon: "mdi:tune-variant",
          onSelect: () => setWizard({ step: 0 }),
        }
      : null,
    status === "active"
      ? {
          key: "pause",
          label: copy.actions.pause,
          icon: "mdi:pause",
          onSelect: () => setDialog("pause"),
        }
      : null,
    status === "suspendue"
      ? {
          key: "finish",
          label: copy.actions.finish,
          icon: "mdi:flag-checkered",
          onSelect: () => setDialog("finish"),
        }
      : null,
    status === "inactive"
      ? {
          key: "reopen",
          label: copy.actions.reopen,
          icon: "mdi:restore",
          onSelect: () => setDialog("reopen"),
        }
      : null,
    status !== "en_preparation"
      ? {
          key: "reset",
          label: copy.actions.reset,
          icon: "mdi:backup-restore",
          onSelect: () => setDialog("reset"),
        }
      : null,
    { key: "sep", separator: true },
    {
      key: "delete",
      label: copy.actions.delete,
      icon: "mdi:trash-can-outline",
      danger: true,
      onSelect: () => setDialog("delete"),
    },
  ].filter(Boolean);

  const tabs = [
    { id: "overview", label: copy.tabs.overview, icon: "mdi:view-dashboard-outline" },
    {
      id: "accounts",
      label: copy.tabs.accounts,
      icon: "mdi:account-multiple-outline",
      count: pendingCount || undefined,
      countTone: adminsPending ? "danger" : pendingCount ? "warn" : undefined,
    },
    { id: "plan", label: copy.tabs.plan, icon: "mdi:format-list-checks" },
    { id: "communication", label: copy.tabs.communication, icon: "mdi:email-outline" },
    { id: "posture", label: copy.tabs.posture, icon: "mdi:shield-search" },
    { id: "journal", label: copy.tabs.journal, icon: "mdi:history" },
    { id: "report", label: copy.tabs.report, icon: "mdi:file-chart-outline" },
  ];

  const meta = [
    { key: "status", icon: statusMeta.icon, label: shared.statuses[status] || status },
    detail.tenant?.defaultDomain || detail.tenant?.name
      ? {
          key: "tenant",
          icon: "mdi:microsoft",
          label: interpolate(copy.meta.tenant, {
            name: detail.tenant.defaultDomain || detail.tenant.name,
          }),
          title: detail.tenant.id,
        }
      : null,
    {
      key: "period",
      icon: "mdi:calendar-range",
      label:
        campaign.start_date || campaign.end_date
          ? interpolate(copy.meta.period, {
              start: campaign.start_date ? formatDate(campaign.start_date) : "…",
              end: campaign.end_date ? formatDate(campaign.end_date) : "…",
            })
          : copy.meta.noPeriod,
    },
    {
      key: "capture",
      icon: "mdi:sync",
      label: campaign.last_capture_at
        ? interpolate(copy.meta.lastCapture, {
            when: formatRelative(campaign.last_capture_at, kitCopy),
          })
        : copy.meta.neverCaptured,
      title: campaign.last_capture_at ? formatDateTime(campaign.last_capture_at) : undefined,
    },
  ];

  const lastFailure = detail.events.find((event) => event.type === "sync_failed");
  const lastSuccess = detail.events.find((event) =>
    ["synced", "launched", "finished", "diagnostic"].includes(event.type),
  );
  const alert =
    status === "active" &&
    lastFailure &&
    (!lastSuccess || lastFailure.created_at > lastSuccess.created_at)
      ? {
          tone: "warn",
          text: `${shared.events.sync_failed} — ${shared.errors[`capture_${lastFailure.payload?.code}`] || shared.errors.capture_error}`,
          action: canManage ? (
            <UiKitButton variant="secondary" onClick={actions.capture} disabled={Boolean(busy)}>
              {copy.actions.retry}
            </UiKitButton>
          ) : null,
        }
      : null;

  const dialogDef = dialog ? DIALOGS[dialog] : null;
  const exclusions = Object.values(campaign.config.scope.exclusions || {});
  let dialogMessage = "";
  if (dialog === "launch") {
    dialogMessage = copy.dialogs.launchText;
    if (!exclusions.some((entry) => entry.reason === "breakGlass"))
      dialogMessage += ` ${copy.dialogs.launchNoBreakGlass}`;
  } else if (dialog === "finish") {
    dialogMessage = copy.dialogs.finishText;
    if (detail.objectives && !detail.objectives.allMet)
      dialogMessage += ` ${copy.dialogs.finishNotMet}`;
  } else if (dialog === "finishLatest") {
    dialogMessage = interpolate(copy.dialogs.finishLatestText, {
      date: formatDateTime(detail.summaries.current?.capturedAt),
    });
  } else if (dialogDef?.text) {
    dialogMessage = interpolate(copy.dialogs[dialogDef.text], { name: campaign.name });
  }

  return (
    <>
      <IntegrationDetailShell
        brand="campaign"
        brandIcon="mdi:shield-lock-outline"
        eyebrow={copy.eyebrow}
        title={campaign.name}
        client={{ id: campaign.client_id, name: campaign.client_name }}
        onOpenClient={
          onNavigate
            ? () =>
                onNavigate("ContratDetail", {
                  clientId: campaign.client_id,
                  name: campaign.client_name,
                })
            : undefined
        }
        meta={meta}
        actions={headerActions.length ? headerActions : null}
        alert={alert}
        tabs={tabs}
        activeTab={tab}
        onTabChange={setTab}
        tabsLabel={campaign.name}
        fill={tab === "communication"}
      >
        {tab === "overview" ? (
          <OverviewTab
            copy={copy}
            shared={shared}
            detail={detail}
            canManage={canManage}
            busy={busy}
            actions={actions}
            goTo={goTo}
            onConfigure={(step) => setWizard({ step })}
          />
        ) : null}
        {tab === "accounts" ? (
          <CampaignAccountsTab
            copy={copy}
            shared={shared}
            usersData={usersData}
            usersLoading={usersLoading}
            campaign={campaign}
            canManage={canManage}
            filter={accountFilter}
            onFilterChange={setAccountFilter}
            onDetail={(next) => applyDetail(next, { refreshUsers: true })}
          />
        ) : null}
        {tab === "plan" ? (
          <CampaignPlanTab
            copy={copy}
            shared={shared}
            campaign={campaign}
            steps={detail.steps}
            canManage={canManage}
            onStepsChange={setSteps}
          />
        ) : null}
        {tab === "communication" ? (
          <CampaignCommsTab
            copy={copy}
            shared={shared}
            campaign={campaign}
            usersData={usersData}
            events={detail.events}
            canManage={canManage}
            onEventsChange={setEvents}
          />
        ) : null}
        {tab === "posture" ? (
          <CampaignPostureTab copy={copy} shared={shared} detail={detail} />
        ) : null}
        {tab === "journal" ? (
          <JournalTab
            copy={copy}
            shared={shared}
            campaign={campaign}
            events={detail.events}
            canManage={canManage}
            onEventsChange={setEvents}
          />
        ) : null}
        {tab === "report" ? (
          <CampaignReportTab
            detail={detail}
            usersData={usersData}
            canManage={canManage}
            onDetailChange={(next) => applyDetail(next)}
            onEventsChange={setEvents}
          />
        ) : null}
      </IntegrationDetailShell>

      <ConfirmModal
        open={Boolean(dialogDef)}
        title={dialogDef ? copy.dialogs[dialogDef.title] : ""}
        message={dialogMessage}
        confirmLabel={
          dialog === "delete"
            ? copy.actions.delete
            : dialog === "launch"
              ? copy.actions.launch
              : dialog === "finish" || dialog === "finishLatest"
                ? copy.actions.finish
                : dialog
                  ? copy.actions[dialog]
                  : ""
        }
        variant={dialogDef?.danger ? "danger" : "default"}
        icon={dialogDef?.icon}
        loading={Boolean(busy)}
        onClose={() => setDialog(null)}
        onConfirm={confirmDialog}
      />

      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems}
          onClose={() => setMenu(null)}
          ariaLabel={copy.actions.more}
        />
      ) : null}

      {wizard ? (
        <CampaignWizard
          open
          campaign={campaign}
          initialStep={wizard.step}
          onClose={() => setWizard(null)}
          onSaved={(next) => {
            applyDetail(next, { refreshUsers: true });
            setWizard(null);
            showSuccess(copy.toasts.saved);
          }}
        />
      ) : null}
    </>
  );
}
