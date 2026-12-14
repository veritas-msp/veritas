import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  cancelRmmJob,
  createRmmJob,
  fetchRmmJob,
  fetchRmmJobs,
  fetchRmmScripts,
} from "../../../api/rmm";
import { useCan } from "../../../contexts/PermissionsContext";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { interpolate } from "../../../i18n/translate";
import {
  Badge,
  Btn,
  BtnIcon,
  ConfirmModal,
  Field,
  FormGrid,
  Input,
  Modal,
  Select,
  Table,
  Textarea,
} from "../../AdminPage/AdminUi";
import { getRmmActionsCopy } from "./rmmActionsI18n";
import rmmStyles from "./RmmMonitoringPanel.module.css";
import styles from "./RmmActionsPanel.module.css";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";

const MIN_AGENT_VERSION_FOR_ACTIONS = "1.2.0";
const FINAL = new Set(["succeeded", "failed", "cancelled", "expired", "lost"]);
const SHELLS = {
  windows: ["powershell", "cmd"],
  linux: ["bash", "sh"],
  macos: ["zsh", "bash", "sh"],
};
const STATUS_VARIANT = {
  queued: "muted",
  sent: "default",
  succeeded: "success",
  failed: "warn",
  cancelled: "muted",
  expired: "warn",
  lost: "warn",
};

function versionAtLeast(current, min) {
  const a = String(current || "")
    .split(/[^\d]+/)
    .filter(Boolean)
    .map(Number);
  const b = String(min).split(".").map(Number);
  if (!a.length) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if ((a[i] || 0) > (b[i] || 0)) return true;
    if ((a[i] || 0) < (b[i] || 0)) return false;
  }
  return true;
}

function formatDate(value, locale) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString(locale, { dateStyle: "short", timeStyle: "medium" });
}

function durationSeconds(job) {
  const start = job.started_at || job.sent_at;
  if (!start || !job.finished_at) return null;
  return Math.max(0, Math.round((new Date(job.finished_at) - new Date(start)) / 1000));
}

/**
 * Queues a job and follows it until the agent answers (or the page is left).
 * Returns the final job, or null when it timed out on the client side.
 */
function useJobRunner(agentId, copy) {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  return useCallback(
    async (kind, payload, { quiet = false, maxWaitMs = 10 * 60 * 1000 } = {}) => {
      let job;
      try {
        job = await createRmmJob(agentId, kind, payload);
      } catch (err) {
        toast.error(err.message || copy.toast.error);
        return null;
      }
      if (!quiet) toast.info(copy.toast.queued);
      const started = Date.now();
      let delay = 1500;
      while (alive.current && Date.now() - started < maxWaitMs) {
        await new Promise((resolve) => setTimeout(resolve, delay));
        delay = Math.min(5000, delay + 500);
        try {
          job = await fetchRmmJob(job.id);
        } catch {
          continue;
        }
        if (FINAL.has(job.status)) {
          if (job.status === "succeeded") {
            if (!quiet) toast.success(copy.toast.done);
          } else if (job.status !== "cancelled") {
            toast.error(
              interpolate(copy.toast.failed, { error: job.error || copy.status[job.status] }),
            );
          }
          return job;
        }
      }
      if (alive.current && job && !FINAL.has(job.status)) {
        toast.error(copy.toast.noAnswer);
      }
      return job;
    },
    [agentId, copy],
  );
}

/** Value a column sorts on: its sortValue, or the raw field. Empty values sort last. */
function sortValueOf(column, row) {
  const value = column.sortValue ? column.sortValue(row) : row[column.key];
  return value == null || value === "" ? null : value;
}

const textCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * The shared table with clickable headers: a click sorts by that column, a second click
 * reverses. Numbers start from the biggest, text from A. Columns with sortable: false
 * (actions) stay fixed.
 */
function SortableTable({ columns, rows, defaultSort, ...rest }) {
  const [sort, setSort] = useState(defaultSort || { key: columns[0]?.key, dir: "asc" });
  const sortedRows = useMemo(() => {
    const column = columns.find((c) => c.key === sort.key);
    if (!column) return rows;
    const factor = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = sortValueOf(column, a);
      const vb = sortValueOf(column, b);
      if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1;
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * factor;
      return textCollator.compare(String(va), String(vb)) * factor;
    });
  }, [columns, rows, sort]);

  const toggle = (column) =>
    setSort((prev) => {
      if (prev.key === column.key)
        return { key: column.key, dir: prev.dir === "asc" ? "desc" : "asc" };
      const sample = rows.map((row) => sortValueOf(column, row)).find((v) => v != null);
      return { key: column.key, dir: typeof sample === "number" ? "desc" : "asc" };
    });

  const sortableColumns = columns.map((column) =>
    column.sortable === false || !column.label
      ? column
      : {
          ...column,
          sortable: true,
          onSort: () => toggle(column),
          sortIndicator: (
            <Icon
              icon={
                sort.key !== column.key
                  ? "mdi:unfold-more-horizontal"
                  : sort.dir === "asc"
                    ? "mdi:chevron-up"
                    : "mdi:chevron-down"
              }
              className={sort.key === column.key ? styles.sortActive : styles.sortIdle}
              aria-hidden
            />
          ),
        },
  );

  return <Table columns={sortableColumns} rows={sortedRows} {...rest} />;
}

function JobOutput({ job, copy }) {
  if (!job) return null;
  const running = !FINAL.has(job.status);
  return (
    <div className={styles.output}>
      <div className={styles.outputHead}>
        <Badge variant={STATUS_VARIANT[job.status] || "default"}>
          {copy.status[job.status] || job.status}
        </Badge>
        <span className={styles.outputLabel}>{job.label}</span>
        {job.exit_code != null ? (
          <span className={styles.muted}>
            {interpolate(copy.history.exitCode, { code: job.exit_code })}
          </span>
        ) : null}
        {durationSeconds(job) != null ? (
          <span className={styles.muted}>
            {interpolate(copy.common.seconds, { n: durationSeconds(job) })}
          </span>
        ) : null}
      </div>
      {running ? (
        <p className={styles.runningLine}>
          <Icon icon="mdi:loading" className={styles.spin} aria-hidden />
          {job.status === "queued" ? copy.waitingAgent : copy.running}
        </p>
      ) : null}
      {job.error && job.status !== "succeeded" ? (
        <p className={styles.errorLine}>{job.error}</p>
      ) : null}
      {!running ? (
        <pre className={styles.pre}>{job.output?.trim() || copy.history.noOutput}</pre>
      ) : null}
    </div>
  );
}

/** Why a listing job gave nothing, to show in place of the list. */
function jobFailureText(job, copy) {
  if (!job) return copy.toast.error;
  if (!FINAL.has(job.status)) return copy.toast.noAnswer;
  return interpolate(copy.toast.failed, {
    error: job.error || copy.status[job.status] || job.status,
  });
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className={styles.search}>
      <Icon icon="mdi:magnify" aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

function EmptyState({ icon, text, children }) {
  return (
    <div className={styles.empty}>
      <Icon icon={icon} className={styles.emptyIcon} aria-hidden />
      <p className={styles.muted}>{text}</p>
      {children}
    </div>
  );
}

// ---------- Scripts ----------

/** "1 min 05", "42 s": how long a script has been running or took. */
function formatElapsed(totalSeconds, copy) {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return interpolate(copy.common.seconds, { n: s });
  const m = Math.floor(s / 60);
  if (s % 60 === 0) return interpolate(copy.runs.minutesOnly, { m });
  const rest = String(s % 60).padStart(2, "0");
  return interpolate(copy.runs.minutes, { m, s: rest });
}

/** Where a script run stands, in words, plus the progress bar to draw. */
function describeRun(job, now, copy) {
  if (job.status === "queued") return { text: copy.runs.waiting, bar: "indeterminate" };
  if (job.status === "sent" && !job.started_at) {
    return { text: copy.runs.sent, bar: "indeterminate" };
  }
  if (job.status === "sent") {
    const elapsed = (now - new Date(job.started_at).getTime()) / 1000;
    const limit = Number(job.timeout_seconds) || 0;
    return {
      text: interpolate(copy.runs.runningFor, { t: formatElapsed(elapsed, copy) }),
      hint: limit ? interpolate(copy.runs.maxTime, { t: formatElapsed(limit, copy) }) : null,
      bar: limit ? Math.min(98, (elapsed / limit) * 100) : "indeterminate",
    };
  }
  const took = durationSeconds(job);
  if (job.status === "succeeded") {
    return {
      text:
        took != null
          ? interpolate(copy.runs.doneIn, { t: formatElapsed(took, copy) })
          : copy.status.succeeded,
    };
  }
  if (job.status === "failed" && job.exit_code != null) {
    return { text: interpolate(copy.runs.failedCode, { code: job.exit_code }) };
  }
  return { text: copy.status[job.status] || job.status };
}

function ScriptCodeModal({ script, copy, onClose }) {
  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(script.body || "");
      toast.success(copy.library.copied);
    } catch {
      toast.error(copy.toast.error);
    }
  };
  return (
    <Modal
      open={Boolean(script)}
      onClose={onClose}
      title={script?.name}
      subtitle={script?.description || undefined}
      icon="mdi:script-text-outline"
      width="1100px"
    >
      {script ? (
        <div className={styles.codeView}>
          <div className={styles.previewHead}>
            <Badge variant="muted">{script.shell}</Badge>
            <span className={styles.muted}>
              {interpolate(copy.library.timeout, { n: script.timeout_seconds })}
            </span>
            <span className={styles.toolbarSpacer} />
            <Btn size="sm" variant="secondary" icon="mdi:content-copy" onClick={copyCode}>
              {copy.library.copy}
            </Btn>
          </div>
          <pre className={`${styles.pre} ${styles.preCodeLarge}`}>{script.body}</pre>
        </div>
      ) : null}
    </Modal>
  );
}

/**
 * Scripts launched on this machine: live state (waiting, running for…, progress against the
 * time limit) and their output as soon as they end. Refreshes on its own while one runs.
 */
function ScriptRuns({
  agentId,
  copy,
  locale,
  refreshKey,
  focusId,
  onFocus,
  limit = 15,
  heading = true,
}) {
  const [runs, setRuns] = useState(null);
  const [details, setDetails] = useState({});
  const [now, setNow] = useState(() => Date.now());
  const fetchedFinal = useRef(new Set());

  const load = useCallback(async () => {
    try {
      setRuns(await fetchRmmJobs(agentId, { limit, kinds: ["script"] }));
    } catch {
      setRuns((prev) => prev || []);
    }
  }, [agentId, limit]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const anyActive = Boolean(runs?.some((j) => !FINAL.has(j.status)));
  useEffect(() => {
    if (!anyActive) return undefined;
    const poll = setInterval(load, 2500);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [anyActive, load]);

  // The open run's output: fetched once it has ended (the list does not carry it).
  const focused = runs?.find((j) => j.id === focusId) || null;
  useEffect(() => {
    if (!focused || !FINAL.has(focused.status) || fetchedFinal.current.has(focused.id)) return;
    fetchedFinal.current.add(focused.id);
    fetchRmmJob(focused.id)
      .then((job) => setDetails((prev) => ({ ...prev, [job.id]: job })))
      .catch(() => fetchedFinal.current.delete(focused.id));
  }, [focused]);

  const cancel = async (job) => {
    try {
      await cancelRmmJob(job.id);
      toast.info(copy.toast.cancelled);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <section className={styles.runs} aria-label={copy.runs.title}>
      {heading ? (
        <div className={styles.runsHead}>
          <h4 className={styles.sectionTitle}>{copy.runs.title}</h4>
          <BtnIcon icon="mdi:refresh" title={copy.history.refresh} onClick={load} />
        </div>
      ) : (
        <div className={styles.toolbar}>
          <Btn icon="mdi:refresh" variant="secondary" onClick={load}>
            {copy.history.refresh}
          </Btn>
        </div>
      )}
      {runs && runs.length === 0 ? (
        heading ? (
          <p className={styles.muted}>{copy.runs.empty}</p>
        ) : (
          <EmptyState icon="mdi:clipboard-text-clock-outline" text={copy.runs.empty} />
        )
      ) : null}
      <ul className={styles.runList}>
        {(runs || []).map((job) => {
          const state = describeRun(job, now, copy);
          const active = !FINAL.has(job.status);
          const open = job.id === focusId;
          const detail = details[job.id];
          const indeterminate = state.bar === "indeterminate";
          return (
            <li key={job.id} className={`${styles.run} ${open ? styles.runOpen : ""}`.trim()}>
              <button
                type="button"
                className={styles.runMain}
                onClick={() => onFocus(open ? null : job.id)}
                aria-expanded={open}
              >
                <span className={styles.runTop}>
                  <Badge variant={STATUS_VARIANT[job.status] || "default"}>
                    {active ? (
                      <Icon icon="mdi:loading" className={styles.spin} aria-hidden />
                    ) : null}
                    {copy.status[job.status] || job.status}
                  </Badge>
                  <strong className={styles.runName}>{job.payload?.name || job.label}</strong>
                  <span className={styles.runWhen}>
                    {formatDate(job.created_at, locale)}
                    {job.created_by_name ? ` · ${job.created_by_name}` : ""}
                  </span>
                  <Icon
                    icon={open ? "mdi:chevron-up" : "mdi:chevron-down"}
                    className={styles.runChevron}
                    aria-hidden
                  />
                </span>
                <span className={styles.runState}>
                  {state.text}
                  {state.hint ? <span className={styles.muted}> · {state.hint}</span> : null}
                </span>
                {state.bar != null ? (
                  <span
                    className={`${styles.runBar} ${indeterminate ? styles.runBarIndeterminate : ""}`.trim()}
                    role="progressbar"
                    aria-label={state.text}
                    aria-valuenow={indeterminate ? undefined : Math.round(Number(state.bar))}
                  >
                    <span
                      className={styles.runBarFill}
                      style={indeterminate ? undefined : { width: `${state.bar}%` }}
                    />
                  </span>
                ) : null}
              </button>
              {job.status === "queued" ? (
                <div className={styles.runActions}>
                  <Btn size="sm" variant="secondary" onClick={() => cancel(job)}>
                    {copy.runs.cancel}
                  </Btn>
                </div>
              ) : null}
              {open ? (
                <div className={styles.runOutput}>
                  {active ? (
                    <p className={styles.runningLine}>
                      <Icon icon="mdi:loading" className={styles.spin} aria-hidden />
                      {copy.runs.outputLater}
                    </p>
                  ) : !detail ? (
                    <p className={styles.runningLine}>
                      <Icon icon="mdi:loading" className={styles.spin} aria-hidden />
                      {copy.runs.outputLoading}
                    </p>
                  ) : (
                    <>
                      {detail.error && detail.status !== "succeeded" ? (
                        <p className={styles.errorLine}>{detail.error}</p>
                      ) : null}
                      <pre className={styles.pre}>
                        {detail.output?.trim() || copy.history.noOutput}
                      </pre>
                    </>
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Every script run on this machine, succeeded or failed, with its output one click away. */
function ScriptResultsTab({ copy, locale, agentId, refreshKey }) {
  const [focusId, setFocusId] = useState(null);
  return (
    <ScriptRuns
      agentId={agentId}
      copy={copy}
      locale={locale}
      refreshKey={refreshKey}
      focusId={focusId}
      onFocus={setFocusId}
      limit={50}
      heading={false}
    />
  );
}

function ScriptsTab({ copy, locale, platform, canAct, agentId, onJobCreated, account, hostname }) {
  const [scripts, setScripts] = useState([]);
  const [mode, setMode] = useState("library");
  const [scriptId, setScriptId] = useState("");
  const [shell, setShell] = useState(SHELLS[platform]?.[0] || "bash");
  const [body, setBody] = useState("");
  const [timeoutSeconds, setTimeoutSeconds] = useState(300);
  const [confirming, setConfirming] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [runsKey, setRunsKey] = useState(0);
  const [focusId, setFocusId] = useState(null);

  useEffect(() => {
    fetchRmmScripts()
      .then((rows) =>
        setScripts((rows || []).filter((s) => s.platform === "any" || s.platform === platform)),
      )
      .catch(() => setScripts([]));
  }, [platform]);

  const [filter, setFilter] = useState("");
  const selected = scripts.find((s) => s.id === scriptId) || null;
  const canRun =
    canAct && !launching && (mode === "library" ? Boolean(selected) : body.trim().length > 0);
  const visibleScripts = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return scripts.filter(
      (s) => !q || `${s.name} ${s.description || ""}`.toLowerCase().includes(q),
    );
  }, [scripts, filter]);

  // Launch, then hand over to the run list: several scripts can run side by side.
  const run = async () => {
    setConfirming(false);
    setLaunching(true);
    const payload =
      mode === "library"
        ? { scriptId: selected.id, name: selected.name }
        : { shell, body, timeoutSeconds: Number(timeoutSeconds) || 300 };
    try {
      const job = await createRmmJob(agentId, "script", payload);
      setFocusId(job?.id || null);
      setRunsKey((k) => k + 1);
      onJobCreated?.();
    } catch (err) {
      toast.error(err.message || copy.toast.error);
    } finally {
      setLaunching(false);
    }
  };

  // The run button sits with what it runs: the chosen script's card, or under the free script.
  const runButton = canAct ? (
    <Btn icon="mdi:play" disabled={!canRun} onClick={() => setConfirming(true)}>
      {launching ? <Icon icon="mdi:loading" className={styles.spin} /> : null}
      {copy.scripts.run}
    </Btn>
  ) : null;

  return (
    <div className={styles.stack}>
      <div className={styles.toolbar}>
        <div className={styles.segment}>
          <Btn
            size="sm"
            variant={mode === "library" ? "primary" : "secondary"}
            onClick={() => setMode("library")}
          >
            {copy.scripts.library}
          </Btn>
          <Btn
            size="sm"
            variant={mode === "free" ? "primary" : "secondary"}
            onClick={() => setMode("free")}
          >
            {copy.scripts.free}
          </Btn>
        </div>
      </div>
      <div className={styles.library}>
        {mode === "library" ? (
          <div className={`${styles.pane} ${styles.libraryList}`}>
            {scripts.length === 0 ? (
              <EmptyState icon="mdi:script-text-outline" text={copy.scripts.noScript} />
            ) : (
              <>
                <div className={styles.paneHead}>
                  <SearchBox
                    value={filter}
                    onChange={setFilter}
                    placeholder={copy.library.search}
                  />
                </div>
                <ul className={styles.scriptList}>
                  {visibleScripts.map((s) => (
                    <li key={s.id} className={styles.scriptRow}>
                      <button
                        type="button"
                        className={`${styles.scriptItem} ${s.id === scriptId ? styles.scriptItemActive : ""}`}
                        onClick={() => setScriptId(s.id)}
                      >
                        <span className={styles.scriptItemName}>{s.name}</span>
                        {s.description ? (
                          <span className={styles.scriptItemDesc}>{s.description}</span>
                        ) : null}
                      </button>
                      <button
                        type="button"
                        className={styles.scriptView}
                        onClick={() => setViewing(s)}
                        title={copy.library.view}
                        aria-label={`${copy.library.view} : ${s.name}`}
                      >
                        <Icon icon="mdi:magnify" aria-hidden />
                      </button>
                    </li>
                  ))}
                  {visibleScripts.length === 0 ? (
                    <li className={styles.muted}>{copy.library.empty}</li>
                  ) : null}
                </ul>
              </>
            )}
          </div>
        ) : (
          <div className={`${styles.pane} ${styles.libraryList} ${styles.freeScript}`}>
            <FormGrid cols={2}>
              <Field label={copy.scripts.shell}>
                <Select value={shell} onChange={(e) => setShell(e.target.value)}>
                  {(SHELLS[platform] || ["bash"]).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={copy.scripts.timeout}>
                <Input
                  type="number"
                  min={10}
                  max={3600}
                  value={timeoutSeconds}
                  onChange={(e) => setTimeoutSeconds(e.target.value)}
                />
              </Field>
            </FormGrid>
            <Textarea
              className={styles.code}
              rows={12}
              spellCheck={false}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={
                shell === "powershell"
                  ? copy.scripts.placeholderPowershell
                  : copy.scripts.placeholderBash
              }
            />
            {runButton ? <div className={styles.paneFooter}>{runButton}</div> : null}
          </div>
        )}
        <div className={`${styles.pane} ${styles.libraryPreview}`}>
          {mode === "library" && selected ? (
            <div className={styles.selectedScript}>
              <strong className={styles.selectedName}>{selected.name}</strong>
              <div className={styles.previewHead}>
                <Badge variant="muted">{selected.shell}</Badge>
                <span className={styles.muted}>
                  {interpolate(copy.library.timeout, { n: selected.timeout_seconds })}
                </span>
              </div>
              {selected.description ? <p className={styles.muted}>{selected.description}</p> : null}
              <div className={styles.selectedActions}>
                {runButton}
                <Btn variant="secondary" icon="mdi:magnify" onClick={() => setViewing(selected)}>
                  {copy.library.view}
                </Btn>
              </div>
            </div>
          ) : mode === "library" && scripts.length > 0 ? (
            <div className={`${styles.selectedScript} ${styles.selectedEmpty}`}>
              <Icon icon="mdi:gesture-tap" className={styles.emptyIcon} aria-hidden />
              <p className={styles.muted}>{copy.library.pick}</p>
            </div>
          ) : null}
          <ScriptRuns
            agentId={agentId}
            copy={copy}
            locale={locale}
            refreshKey={runsKey}
            focusId={focusId}
            onFocus={setFocusId}
          />
        </div>
      </div>
      <ScriptCodeModal script={viewing} copy={copy} onClose={() => setViewing(null)} />
      <ConfirmModal
        open={confirming}
        title={copy.scripts.confirmTitle}
        icon="mdi:script-text-play-outline"
        message={interpolate(copy.scripts.confirmMessage, { account, host: hostname })}
        confirmLabel={copy.scripts.run}
        confirmVariant="primary"
        onConfirm={run}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}

// ---------- Services ----------

function ServicesTab({ copy, platform, canAct, runJob }) {
  const [services, setServices] = useState(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [hideSystem, setHideSystem] = useState(true);
  const [pending, setPending] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const job = await runJob("services.list", {}, { quiet: true, maxWaitMs: 120000 });
    if (job?.status === "succeeded") setServices(job.result?.services || []);
    else setLoadError(jobFailureText(job, copy));
    setLoading(false);
  }, [runJob, copy]);

  const control = async (service, action) => {
    setPending(`${service.name}:${action}`);
    const job = await runJob(
      "service.control",
      { name: service.name, action },
      { maxWaitMs: 180000 },
    );
    setPending(null);
    if (job?.status === "succeeded") load();
  };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (services || [])
      .filter((s) => !(hideSystem && s.system))
      .filter((s) => !q || `${s.name} ${s.displayName}`.toLowerCase().includes(q))
      .map((s) => ({ ...s, id: s.name }));
  }, [services, query, hideSystem]);

  const loadButton = (
    <Btn
      icon={services ? "mdi:refresh" : "mdi:cog-play-outline"}
      variant={services ? "secondary" : "primary"}
      disabled={loading}
      onClick={load}
    >
      {loading ? <Icon icon="mdi:loading" className={styles.spin} /> : null}
      {services ? copy.services.refresh : copy.services.load}
    </Btn>
  );

  return (
    <div className={styles.stack}>
      {services ? (
        <div className={styles.toolbar}>
          {loadButton}
          <SearchBox value={query} onChange={setQuery} placeholder={copy.services.search} />
          {platform === "macos" ? (
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={hideSystem}
                onChange={(e) => setHideSystem(e.target.checked)}
              />
              {copy.services.hideSystem}
            </label>
          ) : null}
          <span className={styles.muted}>{rows.length}</span>
        </div>
      ) : null}
      {!services ? (
        <EmptyState
          icon={loadError ? "mdi:alert-circle-outline" : "mdi:cogs"}
          text={loadError || copy.services.empty}
        >
          {loadButton}
        </EmptyState>
      ) : (
        <div className={styles.tableScroll}>
          <SortableTable
            defaultSort={{ key: "displayName", dir: "asc" }}
            columns={[
              {
                key: "displayName",
                label: copy.services.colName,
                sortValue: (s) => s.displayName || s.name,
                render: (s) => (
                  <span className={styles.nameCell}>
                    <strong>{s.displayName || s.name}</strong>
                    {s.displayName && s.displayName !== s.name ? (
                      <span className={styles.muted}>{s.name}</span>
                    ) : null}
                  </span>
                ),
              },
              {
                key: "status",
                label: copy.services.colStatus,
                width: 120,
                sortValue: (s) => copy.services.status[s.status] || s.status,
                render: (s) => (
                  <Badge
                    variant={
                      s.status === "running" ? "success" : s.status === "failed" ? "warn" : "muted"
                    }
                  >
                    {copy.services.status[s.status] || s.status}
                  </Badge>
                ),
              },
              {
                key: "startType",
                label: copy.services.colStart,
                width: 110,
                render: (s) => s.startType || "-",
              },
              {
                key: "actions",
                label: "",
                width: 120,
                render: (s) =>
                  canAct ? (
                    <span className={styles.rowActions}>
                      {s.status === "running" ? (
                        <>
                          <BtnIcon
                            icon="mdi:restart"
                            title={copy.services.restart}
                            disabled={Boolean(pending)}
                            onClick={() => control(s, "restart")}
                          />
                          <BtnIcon
                            icon="mdi:stop"
                            title={copy.services.stop}
                            variant="danger"
                            disabled={Boolean(pending)}
                            onClick={() => control(s, "stop")}
                          />
                        </>
                      ) : (
                        <BtnIcon
                          icon="mdi:play"
                          title={copy.services.start}
                          disabled={Boolean(pending)}
                          onClick={() => control(s, "start")}
                        />
                      )}
                      {pending?.startsWith(`${s.name}:`) ? (
                        <Icon icon="mdi:loading" className={styles.spin} />
                      ) : null}
                    </span>
                  ) : null,
              },
            ]}
            rows={rows}
          />
        </div>
      )}
    </div>
  );
}

// ---------- Processes ----------

function ProcessesTab({ copy, canAct, runJob }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [toKill, setToKill] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const job = await runJob("processes.list", {}, { quiet: true, maxWaitMs: 120000 });
    if (job?.status === "succeeded") setData(job.result || { processes: [] });
    else setLoadError(jobFailureText(job, copy));
    setLoading(false);
  }, [runJob, copy]);

  const kill = async () => {
    const target = toKill;
    setToKill(null);
    const job = await runJob(
      "process.kill",
      { pid: target.pid, name: target.name },
      { maxWaitMs: 120000 },
    );
    if (job?.status === "succeeded") load();
  };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.processes || [])
      .filter((p) => !q || `${p.name} ${p.pid}`.toLowerCase().includes(q))
      .slice(0, 300)
      .map((p) => ({ ...p, id: String(p.pid) }));
  }, [data, query]);

  const loadButton = (
    <Btn
      icon={data ? "mdi:refresh" : "mdi:format-list-bulleted"}
      variant={data ? "secondary" : "primary"}
      disabled={loading}
      onClick={load}
    >
      {loading ? <Icon icon="mdi:loading" className={styles.spin} /> : null}
      {data ? copy.processes.refresh : copy.processes.load}
    </Btn>
  );

  return (
    <div className={styles.stack}>
      {data ? (
        <div className={styles.toolbar}>
          {loadButton}
          <SearchBox value={query} onChange={setQuery} placeholder={copy.processes.search} />
          <span className={styles.muted}>
            {interpolate(copy.processes.summary, {
              count: data.processes?.length || 0,
              cores: data.cores || "?",
            })}
          </span>
        </div>
      ) : null}
      {!data ? (
        <EmptyState
          icon={loadError ? "mdi:alert-circle-outline" : "mdi:chip"}
          text={loadError || copy.processes.empty}
        >
          {loadButton}
        </EmptyState>
      ) : (
        <div className={styles.tableScroll}>
          <SortableTable
            defaultSort={{ key: "cpuPct", dir: "desc" }}
            columns={[
              {
                key: "name",
                label: copy.processes.colName,
                render: (p) => <strong>{p.name}</strong>,
              },
              { key: "pid", label: copy.processes.colPid, width: 90 },
              {
                key: "cpuPct",
                label: copy.processes.colCpu,
                width: 90,
                render: (p) => (p.cpuPct == null ? "-" : `${p.cpuPct} %`),
              },
              {
                key: "memoryMB",
                label: copy.processes.colMemory,
                width: 110,
                render: (p) => (p.memoryMB == null ? "-" : `${p.memoryMB} Mo`),
              },
              {
                key: "actions",
                label: "",
                width: 60,
                render: (p) =>
                  canAct ? (
                    <BtnIcon
                      icon="mdi:close-octagon-outline"
                      variant="danger"
                      title={copy.processes.kill}
                      onClick={() => setToKill(p)}
                    />
                  ) : null,
              },
            ]}
            rows={rows}
          />
        </div>
      )}
      <ConfirmModal
        open={Boolean(toKill)}
        title={copy.processes.killTitle}
        message={
          toKill
            ? interpolate(copy.processes.killMessage, { name: toKill.name, pid: toKill.pid })
            : ""
        }
        confirmLabel={copy.processes.kill}
        onConfirm={kill}
        onClose={() => setToKill(null)}
      />
    </div>
  );
}

// ---------- OS updates ----------

function UpdatesTab({ copy, locale, platform, canAct, runJob, updates, collectedAt }) {
  const [reboot, setReboot] = useState(false);
  const [confirmScope, setConfirmScope] = useState(null);
  const [job, setJob] = useState(null);
  const pendingCount = Number(updates?.pendingCount ?? updates?.pendingItems?.length ?? NaN);
  const securityCount = updates?.securityCount;
  const items = updates?.pendingItems || [];

  const install = async () => {
    const scope = confirmScope;
    setConfirmScope(null);
    setJob({
      status: "queued",
      label: scope === "all" ? copy.updates.installAll : copy.updates.installSecurity,
    });
    const result = await runJob(
      "updates.install",
      { scope, reboot: reboot ? "if_required" : "never" },
      { quiet: true, maxWaitMs: 3 * 60 * 60 * 1000 },
    );
    setJob(result);
  };

  return (
    <div className={styles.stack}>
      <div className={styles.kpis}>
        <div className={`${styles.kpi} ${pendingCount > 0 ? styles.kpiWarn : ""}`}>
          <span className={styles.kpiLabel}>{copy.kpi.pending}</span>
          <strong className={styles.kpiValue}>
            {Number.isNaN(pendingCount) ? "?" : pendingCount}
          </strong>
        </div>
        <div className={`${styles.kpi} ${securityCount > 0 ? styles.kpiDanger : ""}`}>
          <span className={styles.kpiLabel}>{copy.kpi.security}</span>
          <strong className={styles.kpiValue}>{securityCount ?? "-"}</strong>
        </div>
        <div className={styles.kpi}>
          <span className={styles.kpiLabel}>{copy.kpi.lastScan}</span>
          <strong className={styles.kpiValueSmall}>{formatDate(collectedAt, locale)}</strong>
        </div>
      </div>
      {Number.isNaN(pendingCount) || pendingCount === 0 ? (
        <p className={styles.muted}>
          {Number.isNaN(pendingCount) ? copy.updates.unknown : copy.updates.none}
        </p>
      ) : null}
      {canAct ? (
        <div className={styles.toolbar}>
          <Btn
            icon="mdi:shield-check-outline"
            onClick={() => setConfirmScope("security")}
            disabled={job && !FINAL.has(job.status)}
          >
            {copy.updates.installSecurity}
          </Btn>
          <Btn
            icon="mdi:download-multiple"
            variant="secondary"
            onClick={() => setConfirmScope("all")}
            disabled={job && !FINAL.has(job.status)}
          >
            {copy.updates.installAll}
          </Btn>
          <label className={styles.check}>
            <input type="checkbox" checked={reboot} onChange={(e) => setReboot(e.target.checked)} />
            {copy.updates.rebootIfRequired}
          </label>
        </div>
      ) : null}
      {platform === "macos" ? <p className={styles.muted}>{copy.updates.macNote}</p> : null}
      <JobOutput job={job} copy={copy} />
      {items.length > 0 ? (
        <>
          <h4 className={styles.sectionTitle}>{copy.updates.list}</h4>
          <div className={styles.tableScroll}>
            <Table
              columns={[
                { key: "title", label: copy.software.colName, render: (u) => u.title },
                {
                  key: "severity",
                  label: copy.kpi.security,
                  width: 120,
                  render: (u) =>
                    u.severity ? (
                      <Badge variant="warn">
                        {u.severity === "security" ? copy.kpi.security : u.severity}
                      </Badge>
                    ) : (
                      "-"
                    ),
                },
                { key: "kb", label: "KB", width: 120, render: (u) => u.kb || "-" },
              ]}
              rows={items.slice(0, 300).map((u, i) => ({ ...u, id: `${u.title}-${i}` }))}
            />
          </div>
        </>
      ) : null}
      <ConfirmModal
        open={Boolean(confirmScope)}
        title={copy.updates.confirmTitle}
        icon="mdi:update"
        message={confirmScope === "all" ? copy.updates.confirmAll : copy.updates.confirmSecurity}
        confirmLabel={copy.common.confirm}
        confirmVariant="primary"
        onConfirm={install}
        onClose={() => setConfirmScope(null)}
      />
    </div>
  );
}

// ---------- Software ----------

function SoftwareTab({ copy, canAct, runJob, installed, account }) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState(null);
  const [filter, setFilter] = useState("");
  const [confirm, setConfirm] = useState(null);
  const [job, setJob] = useState(null);

  const search = async (e) => {
    e?.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    const res = await runJob(
      "software.search",
      { query: query.trim() },
      { quiet: true, maxWaitMs: 180000 },
    );
    setResults(res?.status === "succeeded" ? res.result || { packages: [] } : null);
    setSearching(false);
  };

  const apply = async () => {
    const { action, pkg } = confirm;
    setConfirm(null);
    setJob({
      status: "queued",
      label: `${action === "install" ? copy.software.install : copy.software.uninstall} ${pkg.name}`,
    });
    const res = await runJob(
      action === "install" ? "software.install" : "software.uninstall",
      { id: pkg.id || pkg.name, name: pkg.name, manager: pkg.manager || undefined },
      { quiet: true, maxWaitMs: 40 * 60 * 1000 },
    );
    setJob(res);
  };

  const installedRows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (installed || [])
      .filter((s) => !q || `${s.name} ${s.publisher || ""}`.toLowerCase().includes(q))
      .slice(0, 500)
      .map((s, i) => ({ ...s, id: `${s.name}-${s.version}-${i}` }));
  }, [installed, filter]);

  return (
    <div className={styles.stack}>
      {canAct ? <h4 className={styles.sectionTitle}>{copy.software.installTitle}</h4> : null}
      {canAct ? (
        <form className={styles.toolbar} onSubmit={search}>
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder={copy.software.searchPlaceholder}
          />
          <Btn type="submit" icon="mdi:magnify" disabled={searching || query.trim().length < 2}>
            {searching ? <Icon icon="mdi:loading" className={styles.spin} /> : null}
            {copy.software.search}
          </Btn>
        </form>
      ) : null}
      <JobOutput job={job} copy={copy} />
      {results ? (
        <>
          <h4 className={styles.sectionTitle}>
            {interpolate(copy.software.results, { manager: results.manager || "-" })}
          </h4>
          {results.packages?.length ? (
            <div className={styles.tableScroll}>
              <Table
                columns={[
                  {
                    key: "name",
                    label: copy.software.colName,
                    render: (p) => (
                      <span className={styles.nameCell}>
                        <strong>{p.name}</strong>
                        {p.id && p.id !== p.name ? (
                          <span className={styles.muted}>{p.id}</span>
                        ) : null}
                      </span>
                    ),
                  },
                  {
                    key: "version",
                    label: copy.software.colVersion,
                    width: 120,
                    render: (p) => p.version || "-",
                  },
                  {
                    key: "source",
                    label: copy.software.colSource,
                    render: (p) => p.source || p.manager,
                  },
                  {
                    key: "actions",
                    label: "",
                    width: 120,
                    render: (p) => (
                      <Btn
                        size="sm"
                        icon="mdi:download"
                        onClick={() => setConfirm({ action: "install", pkg: p })}
                      >
                        {copy.software.install}
                      </Btn>
                    ),
                  },
                ]}
                rows={results.packages.map((p, i) => ({
                  ...p,
                  id: `${p.manager}-${p.id}-${i}`,
                  pkgId: p.id,
                }))}
              />
            </div>
          ) : (
            <p className={styles.muted}>{copy.software.noResult}</p>
          )}
        </>
      ) : null}

      <div className={styles.sectionHeader}>
        <h4 className={styles.sectionTitle}>
          {interpolate(copy.software.installed, { count: installed?.length || 0 })}
        </h4>
        <SearchBox
          value={filter}
          onChange={setFilter}
          placeholder={copy.software.filterInstalled}
        />
      </div>
      <div className={styles.tableScroll}>
        <Table
          columns={[
            { key: "name", label: copy.software.colName, render: (s) => <strong>{s.name}</strong> },
            {
              key: "version",
              label: copy.software.colVersion,
              width: 140,
              render: (s) => s.version || "-",
            },
            {
              key: "publisher",
              label: copy.software.colPublisher,
              render: (s) => s.publisher || s.source || "-",
            },
            {
              key: "actions",
              label: "",
              width: 60,
              render: (s) =>
                canAct ? (
                  <BtnIcon
                    icon="mdi:delete-outline"
                    variant="danger"
                    title={copy.software.uninstall}
                    onClick={() =>
                      setConfirm({
                        action: "uninstall",
                        pkg: {
                          name: s.name,
                          id: s.name,
                          manager: ["dpkg", "rpm"].includes(s.source)
                            ? undefined
                            : s.source === "homebrew"
                              ? "brew"
                              : s.source === "snap"
                                ? "snap"
                                : undefined,
                        },
                      })
                    }
                  />
                ) : null,
            },
          ]}
          rows={installedRows}
        />
      </div>
      <ConfirmModal
        open={Boolean(confirm)}
        title={
          confirm
            ? interpolate(
                confirm.action === "install"
                  ? copy.software.confirmInstall
                  : copy.software.confirmUninstall,
                {
                  name: confirm.pkg.name,
                },
              )
            : ""
        }
        icon={confirm?.action === "install" ? "mdi:download" : "mdi:delete-outline"}
        message={
          confirm
            ? interpolate(copy.software.confirmMessage, {
                manager: confirm.pkg.manager || "auto",
                account,
              })
            : ""
        }
        confirmLabel={
          confirm?.action === "install" ? copy.software.install : copy.software.uninstall
        }
        confirmVariant={confirm?.action === "install" ? "primary" : "dangerSolid"}
        onConfirm={apply}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}

// ---------- History ----------

function HistoryTab({ copy, locale, agentId, canAct, refreshKey }) {
  const [jobs, setJobs] = useState(null);
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    try {
      setJobs(await fetchRmmJobs(agentId, { limit: 100 }));
    } catch (err) {
      toast.error(err.message);
      setJobs([]);
    }
  }, [agentId]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  // Refresh while something is still running.
  useEffect(() => {
    if (!jobs?.some((j) => !FINAL.has(j.status))) return undefined;
    const t = setTimeout(load, 4000);
    return () => clearTimeout(t);
  }, [jobs, load]);

  const openJob = async (row) => {
    try {
      setOpen(await fetchRmmJob(row.id));
    } catch (err) {
      toast.error(err.message);
    }
  };

  const cancel = async (job) => {
    try {
      await cancelRmmJob(job.id);
      toast.info(copy.toast.cancelled);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className={styles.stack}>
      <div className={styles.toolbar}>
        <Btn icon="mdi:refresh" variant="secondary" onClick={load}>
          {copy.history.refresh}
        </Btn>
      </div>
      <div className={styles.tableScroll}>
        <Table
          onRowClick={openJob}
          emptyMessage={copy.history.empty}
          columns={[
            {
              key: "label",
              label: copy.history.colAction,
              render: (j) => <strong>{j.label}</strong>,
            },
            {
              key: "status",
              label: copy.history.colStatus,
              width: 120,
              render: (j) => (
                <Badge variant={STATUS_VARIANT[j.status] || "default"}>
                  {copy.status[j.status] || j.status}
                </Badge>
              ),
            },
            {
              key: "created_by_name",
              label: copy.history.colBy,
              render: (j) => j.created_by_name || "-",
            },
            {
              key: "created_at",
              label: copy.history.colDate,
              width: 170,
              render: (j) => formatDate(j.created_at, locale),
            },
            {
              key: "duration",
              label: copy.history.colDuration,
              width: 90,
              render: (j) =>
                durationSeconds(j) == null
                  ? "-"
                  : interpolate(copy.common.seconds, { n: durationSeconds(j) }),
            },
            {
              key: "actions",
              label: "",
              width: 90,
              render: (j) =>
                canAct && j.status === "queued" ? (
                  <span onClick={(e) => e.stopPropagation()} role="presentation">
                    <Btn size="sm" variant="ghost" onClick={() => cancel(j)}>
                      {copy.history.cancel}
                    </Btn>
                  </span>
                ) : null,
            },
          ]}
          rows={jobs || []}
        />
      </div>
      <Modal
        open={Boolean(open)}
        onClose={() => setOpen(null)}
        title={open?.label}
        icon="mdi:console"
        width="860px"
      >
        {open ? (
          <>
            <p className={styles.muted}>
              {open.created_by_name || "-"} · {formatDate(open.created_at, locale)}
            </p>
            {open.kind === "script" && open.payload?.body ? (
              <pre className={`${styles.pre} ${styles.preCode}`}>{open.payload.body}</pre>
            ) : null}
            <JobOutput job={open} copy={copy} />
          </>
        ) : null}
      </Modal>
    </div>
  );
}

// ---------- Panel ----------

/**
 * Remote actions on an RMM-managed computer or server (Windows, Linux, macOS).
 * @param {{ agent: { id, platform, agent_version, online, hostname }, inventory: object }} props
 */
export default function RmmActionsPanel({
  agent,
  inventory,
  onRequestAgentUpdate = null,
  agentUpdateBusy = false,
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => getRmmActionsCopy(locale), [locale]);
  const canRemote = useCan("rmm.remote_actions");
  const [tab, setTab] = useState("scripts");
  const [powerAction, setPowerAction] = useState(null);
  const [powerDelay, setPowerDelay] = useState(60);
  const [powerMessage, setPowerMessage] = useState("");
  const [historyKey, setHistoryKey] = useState(0);
  const platform = agent?.platform || inventory?.platform || "windows";
  const supported = versionAtLeast(agent?.agent_version, MIN_AGENT_VERSION_FOR_ACTIONS);
  const canAct = canRemote && supported;
  const account = platform === "windows" ? copy.accountWindows : copy.accountUnix;
  const runJobRaw = useJobRunner(agent?.id, copy);
  const runJob = useCallback(
    async (...args) => {
      const result = await runJobRaw(...args);
      setHistoryKey((k) => k + 1);
      return result;
    },
    [runJobRaw],
  );

  const power = async () => {
    const action = powerAction;
    setPowerAction(null);
    await runJob("power", {
      action,
      delaySeconds: Number(powerDelay),
      message: powerMessage || undefined,
    });
  };

  const pendingUpdates = Number(
    inventory?.updates?.pendingCount ?? inventory?.updates?.pendingItems?.length ?? 0,
  );
  const tabs = [
    { key: "scripts", label: copy.tabs.scripts, icon: "mdi:script-text-outline" },
    { key: "results", label: copy.tabs.results, icon: "mdi:clipboard-check-outline" },
    { key: "services", label: copy.tabs.services, icon: "mdi:cogs" },
    { key: "processes", label: copy.tabs.processes, icon: "mdi:chip" },
    {
      key: "updates",
      label: copy.tabs.updates,
      icon: "mdi:update",
      count: pendingUpdates > 0 ? pendingUpdates : null,
      warn: true,
    },
    {
      key: "software",
      label: copy.tabs.software,
      icon: "mdi:package-variant",
      count: inventory?.software?.length || null,
    },
    { key: "history", label: copy.tabs.history, icon: "mdi:history" },
  ];
  const activeTab = tabs.find((t) => t.key === tab) || tabs[0];

  return (
    <section className={styles.panel}>
      {/* Same header card as the other Agent RMM sections (Historique, Opérations…). */}
      <header className={rmmStyles.panelHeader}>
        <div className={rmmStyles.titleBlock}>
          <h3 className={rmmStyles.title}>
            <Icon icon="mdi:remote-desktop" className={rmmStyles.titleIcon} aria-hidden />
            {copy.title}
          </h3>
          <p className={rmmStyles.subtitle}>{interpolate(copy.subtitle, { account })}</p>
        </div>
        {canAct ? (
          <div className={styles.headerActions}>
            <Btn icon="mdi:restart" variant="secondary" onClick={() => setPowerAction("reboot")}>
              {copy.power.reboot}
            </Btn>
            <Btn icon="mdi:power" variant="secondary" onClick={() => setPowerAction("shutdown")}>
              {copy.power.shutdown}
            </Btn>
          </div>
        ) : null}
      </header>

      {!supported ? (
        <p className={styles.banner}>
          <Icon icon="mdi:update" aria-hidden />
          <span className={styles.bannerText}>
            {interpolate(copy.banner.tooOld, {
              version: agent?.agent_version || "?",
              min: MIN_AGENT_VERSION_FOR_ACTIONS,
            })}
          </span>
          {onRequestAgentUpdate ? (
            <Btn
              size="sm"
              icon="mdi:cloud-download-outline"
              disabled={agentUpdateBusy}
              onClick={onRequestAgentUpdate}
            >
              {copy.banner.updateAgent}
            </Btn>
          ) : null}
        </p>
      ) : !canRemote ? (
        <p className={styles.banner}>
          <Icon icon="mdi:lock-outline" aria-hidden />
          {copy.banner.noPermission}
        </p>
      ) : agent?.online === false ? (
        <p className={styles.banner}>
          <Icon icon="mdi:lan-disconnect" aria-hidden />
          {copy.banner.offline}
        </p>
      ) : null}

      <div className={styles.workspace}>
        <nav className={styles.rail} role="tablist" aria-label={copy.title}>
          <UiKitSlidingIndicator variant="none" className={styles.railIndicator} />
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={t.key === tab}
              className={`${styles.railItem} ${t.key === tab ? styles.railItemActive : ""}`}
              onClick={() => setTab(t.key)}
            >
              <Icon icon={t.icon} className={styles.railIcon} aria-hidden />
              <span className={styles.railText}>
                <span className={styles.railLabel}>{t.label}</span>
                <span className={styles.railHint}>{copy.tabHints[t.key]}</span>
              </span>
              {t.count != null ? (
                <span className={`${styles.railCount} ${t.warn ? styles.railCountWarn : ""}`}>
                  {t.count}
                </span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className={styles.body} role="tabpanel">
          <div className={styles.bodyHead}>
            <h4 className={styles.bodyTitle}>
              <Icon icon={activeTab.icon} aria-hidden /> {activeTab.label}
            </h4>
            <p className={styles.muted}>{copy.tabHints[activeTab.key]}</p>
          </div>
          {tab === "scripts" ? (
            <ScriptsTab
              copy={copy}
              locale={locale}
              platform={platform}
              canAct={canAct}
              agentId={agent?.id}
              onJobCreated={() => setHistoryKey((k) => k + 1)}
              account={account}
              hostname={agent?.hostname || inventory?.hostname || "?"}
            />
          ) : null}
          {tab === "services" ? (
            <ServicesTab
              copy={copy}
              platform={platform}
              canAct={canAct}
              runJob={supported ? runJob : async () => null}
            />
          ) : null}
          {tab === "processes" ? (
            <ProcessesTab
              copy={copy}
              canAct={canAct}
              runJob={supported ? runJob : async () => null}
            />
          ) : null}
          {tab === "updates" ? (
            <UpdatesTab
              copy={copy}
              locale={locale}
              platform={platform}
              canAct={canAct}
              runJob={runJob}
              updates={inventory?.updates}
              collectedAt={inventory?.collectedAt}
            />
          ) : null}
          {tab === "software" ? (
            <SoftwareTab
              copy={copy}
              canAct={canAct}
              runJob={runJob}
              installed={inventory?.software || []}
              account={account}
            />
          ) : null}
          {tab === "results" ? (
            <ScriptResultsTab
              copy={copy}
              locale={locale}
              agentId={agent?.id}
              refreshKey={historyKey}
            />
          ) : null}
          {tab === "history" ? (
            <HistoryTab
              copy={copy}
              locale={locale}
              agentId={agent?.id}
              canAct={canAct}
              refreshKey={historyKey}
            />
          ) : null}
        </div>
      </div>

      <Modal
        open={Boolean(powerAction)}
        onClose={() => setPowerAction(null)}
        title={interpolate(copy.power.title, {
          action: powerAction === "shutdown" ? copy.power.shutdown : copy.power.reboot,
        })}
        icon={powerAction === "shutdown" ? "mdi:power" : "mdi:restart"}
        width="480px"
        footer={
          <>
            <Btn variant="secondary" onClick={() => setPowerAction(null)}>
              {copy.common.cancel}
            </Btn>
            <Btn
              variant="dangerSolid"
              icon={powerAction === "shutdown" ? "mdi:power" : "mdi:restart"}
              onClick={power}
            >
              {powerAction === "shutdown" ? copy.power.shutdown : copy.power.reboot}
            </Btn>
          </>
        }
      >
        <p className={styles.muted}>
          {interpolate(copy.power.message, {
            verb: powerAction === "shutdown" ? copy.power.verbShutdown : copy.power.verbReboot,
          })}
        </p>
        <FormGrid cols={1}>
          <Field label={copy.power.delay}>
            <Select value={powerDelay} onChange={(e) => setPowerDelay(e.target.value)}>
              <option value={0}>{copy.power.delayNow}</option>
              {[1, 5, 15, 30, 60].map((n) => (
                <option key={n} value={n * 60}>
                  {interpolate(copy.power.delayMinutes, { n })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={copy.power.userMessage}>
            <Input
              value={powerMessage}
              maxLength={200}
              onChange={(e) => setPowerMessage(e.target.value)}
            />
          </Field>
        </FormGrid>
      </Modal>
    </section>
  );
}
