import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import {
  createVirtConnection,
  deleteVirtConnection,
  fetchVirtInventory,
  listHypervAgents,
  listVirtConnections,
  syncVirtConnection,
  testVirtConnection,
  updateVirtConnection,
} from "../../../api/supervision/virt";
import { fetchClientsList } from "../../../api/clients/clients";
import { interpolate } from "../../../i18n/translate";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { showError, showSuccess } from "../../../utils/toast";
import { Badge, Btn, ConfirmModal, Input, Modal, Select, Switch } from "../AdminUi";
import ClientSearchInput from "../clients/ClientSearchInput";
import { getVirtCopy } from "./virtIntegrationI18n";
import styles from "./ProxmoxIntegrationModal.module.css";
import extra from "./VirtIntegrationModal.module.css";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";

export const VIRT_PROVIDERS = ["hyperv", "aws", "azure"];

const ICONS = {
  hyperv: "mdi:microsoft-windows",
  aws: "simple-icons:amazonwebservices",
  azure: "mdi:microsoft-azure",
};

const COLORS = { hyperv: "#0078d4", aws: "#ff9900", azure: "#0089d6" };

const AWS_POLICY = JSON.stringify(
  {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Action: [
          "ec2:DescribeInstances",
          "ec2:DescribeVolumes",
          "ec2:DescribeInstanceTypes",
          "ec2:DescribeInstanceStatus",
          "backup:ListProtectedResources",
          "backup:ListBackupJobs",
          "sts:GetCallerIdentity",
        ],
        Resource: "*",
      },
    ],
  },
  null,
  2,
);

const AZURE_COMMAND =
  'az ad sp create-for-rbac --name veritas-readonly --role Reader --scopes "/subscriptions/<subscription-id>"';

const EMPTY_FORM = {
  name: "",
  clientId: "",
  secret: "",
  agentId: "",
  accessKeyId: "",
  regions: "eu-west-3",
  tenantId: "",
  appId: "",
  subscriptionId: "",
  importServers: true,
  enabled: true,
  backupMaxAgeHours: 48,
  storageWarnPercent: 85,
  storageCritPercent: 95,
  checkpointMaxAgeDays: 7,
};

const GUID_PLACEHOLDER = "00000000-0000-0000-0000-000000000000";

function formatBytes(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  const units = ["o", "Ko", "Mo", "Go", "To"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  const shown = v >= 10 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1);
  return `${shown} ${units[i]}`;
}

function formatPercent(value) {
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toFixed(n >= 10 ? 0 : 1)} %` : "—";
}

function formatDate(value, localeTag) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(localeTag, { dateStyle: "short", timeStyle: "short" });
}

function statusVariant(status) {
  if (["ok", "online", "running"].includes(status)) return "success";
  if (["partial", "stale", "missing", "error", "failed", "offline", "pending"].includes(status)) {
    return "warn";
  }
  return "muted";
}

function timeAgo(value, copy) {
  if (!value) return null;
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms)) return null;
  const min = Math.round(ms / 60000);
  if (min < 2) return copy.ago.now;
  if (min < 60) return interpolate(copy.ago.minutes, { n: String(min) });
  const h = Math.round(min / 60);
  if (h < 48) return interpolate(copy.ago.hours, { n: String(h) });
  return interpolate(copy.ago.days, { n: String(Math.round(h / 24)) });
}

function Gauge({ percent }) {
  const n = Number(percent);
  if (percent === null || percent === undefined || !Number.isFinite(n)) return null;
  const level = n >= 95 ? styles.gaugeCrit : n >= 85 ? styles.gaugeWarn : "";
  return (
    <span className={styles.gaugeWrap}>
      <span className={styles.gauge}>
        <span
          className={`${styles.gaugeFill} ${level}`}
          style={{ width: `${Math.min(100, n)}%` }}
        />
      </span>
      <span className={styles.gaugeValue}>{formatPercent(n)}</span>
    </span>
  );
}

function StateDot({ state, copy }) {
  const tone =
    state === "running" || state === "online"
      ? styles.dotOk
      : state === "offline"
        ? styles.dotCrit
        : styles.dotIdle;
  return (
    <span className={styles.state}>
      <span className={`${styles.dot} ${tone}`} aria-hidden />
      {copy.states[state] || state}
    </span>
  );
}

/** One-line description of a connection's source. */
function sourceLine(connection, agents) {
  const c = connection.config || {};
  if (connection.provider === "aws") {
    return `${c.accessKeyId || "?"} · ${(c.regions || []).join(", ")}`;
  }
  if (connection.provider === "azure") return c.subscriptionId || "";
  const agent = agents.find((a) => a.id === c.agentId);
  return agent?.hostname || c.agentId || "";
}

function Resources({ g, copy }) {
  const main = [g.vcpu ? `${g.vcpu} vCPU` : null, formatBytes(g.memBytes)].filter(Boolean);
  if (!main.length && !g.diskBytes) return <span className={styles.dim}>—</span>;
  return (
    <span className={extra.stack}>
      <span className={extra.spec}>{main.join(" · ")}</span>
      {g.diskBytes ? (
        <span className={styles.sub}>
          {interpolate(copy.disk, { size: formatBytes(g.diskBytes) })}
        </span>
      ) : null}
    </span>
  );
}

function ConnectionForm({ provider, copy, initial, clients, agents, onCancel, onSaved }) {
  const editing = Boolean(initial?.id);
  const p = copy.providers[provider];
  const f = copy.form;
  const [form, setForm] = useState(() =>
    editing
      ? {
          ...EMPTY_FORM,
          ...initial,
          ...initial.config,
          regions: (initial.config?.regions || []).join(", "),
          clientId: initial.clientId ? String(initial.clientId) : "",
          secret: "",
        }
      : EMPTY_FORM,
  );
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const set = (key) => (value) => setForm((prev) => ({ ...prev, [key]: value }));

  const config = () => {
    if (provider === "aws") return { accessKeyId: form.accessKeyId.trim(), regions: form.regions };
    if (provider === "azure") {
      return {
        tenantId: form.tenantId.trim(),
        appId: form.appId.trim(),
        subscriptionId: form.subscriptionId.trim(),
      };
    }
    return { agentId: form.agentId };
  };

  const payload = () => ({
    provider,
    name: form.name,
    config: config(),
    secret: form.secret || undefined,
    clientId: form.clientId ? Number(form.clientId) : null,
    importServers: form.importServers,
    enabled: form.enabled,
    backupMaxAgeHours: Number(form.backupMaxAgeHours),
    storageWarnPercent: Number(form.storageWarnPercent),
    storageCritPercent: Number(form.storageCritPercent),
    checkpointMaxAgeDays: Number(form.checkpointMaxAgeDays),
  });

  const missing = () => {
    const values = Object.values(config()).map((v) => String(v || "").trim());
    if (!form.name.trim() || values.some((v) => !v)) return true;
    return provider !== "hyperv" && !editing && !form.secret.trim();
  };

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testVirtConnection({
        ...payload(),
        connectionId: editing ? initial.id : undefined,
      });
      if (!result.ok) throw new Error(result.error);
      setTestResult({ ok: true, text: interpolate(f.testOk[provider], result) });
    } catch (error) {
      setTestResult({ ok: false, text: interpolate(f.testFail, { error: error.message }) });
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    if (missing()) {
      showError(f.required);
      return;
    }
    setSaving(true);
    try {
      const result = editing
        ? await updateVirtConnection(initial.id, payload())
        : await createVirtConnection(payload());
      const name = result.connection?.name || form.name;
      if (result.sync && !result.sync.ok) showError(result.sync.error);
      else if (result.sync?.status === "pending") {
        showSuccess(interpolate(copy.toastPending, { name }));
      } else showSuccess(interpolate(copy.toastSaved, { name }));
      onSaved(result.connection);
    } catch (error) {
      showError(error.message);
    } finally {
      setSaving(false);
    }
  };

  const field = (label, control, wide = false) => (
    <label className={`${styles.field} ${wide ? styles.fieldWide : ""}`}>
      <span className={styles.fieldLabel}>{label}</span>
      {control}
    </label>
  );

  const text = (key, placeholder = "", type = "text") => (
    <Input
      type={type}
      autoComplete={type === "password" ? "new-password" : "off"}
      value={form[key]}
      placeholder={placeholder}
      onChange={(e) => set(key)(e.target.value)}
    />
  );

  const secretInput = () =>
    text("secret", editing && initial.hasSecret ? f.secretKeep : "", "password");

  const option = (key, label, desc) => (
    <div className={styles.optionRow}>
      <div className={styles.optionText}>
        <span className={styles.optionLabel}>{label}</span>
        <span className={styles.optionDesc}>{desc}</span>
      </div>
      <Switch checked={Boolean(form[key])} onChange={set(key)} />
    </div>
  );

  const unitInput = (key, unit, max) => (
    <span className={styles.unitInput}>
      <Input
        type="number"
        min={1}
        max={max}
        value={form[key]}
        onChange={(e) => set(key)(e.target.value)}
      />
      <span className={styles.unit}>{unit}</span>
    </span>
  );

  // Picking the host's agent pre-fills the name and the company it belongs to.
  const pickAgent = (agentId) => {
    const agent = agents.find((a) => a.id === agentId);
    setForm((prev) => ({
      ...prev,
      agentId,
      name: prev.name || agent?.hostname || "",
      clientId: prev.clientId || (agent?.clientId ? String(agent.clientId) : ""),
    }));
  };

  return (
    <div className={styles.form}>
      <h4 className={styles.formTitle}>
        {editing ? interpolate(f.editTitle, { name: initial.name }) : p.newTitle}
      </h4>

      <section className={styles.formSection}>
        <p className={styles.sectionLabel}>{f.sectionConnection}</p>
        <div className={styles.fieldGrid}>
          {provider === "hyperv"
            ? field(
                f.agent,
                <Select value={form.agentId} onChange={(e) => pickAgent(e.target.value)}>
                  <option value="">{agents.length ? f.chooseAgent : f.noAgents}</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id} disabled={!a.supported}>
                      {a.hostname}
                      {a.clientName ? ` — ${a.clientName}` : ""}
                      {a.supported ? "" : ` (${f.agentOld})`}
                    </option>
                  ))}
                </Select>,
                true,
              )
            : null}
          {field(f.name, text("name"))}
          {field(
            f.client,
            <ClientSearchInput
              clients={clients}
              value={form.clientId}
              onChange={set("clientId")}
              placeholder={f.searchClient}
              noMatch={f.noClientMatch}
            />,
          )}
          {provider === "aws" ? (
            <>
              {field(f.accessKeyId, text("accessKeyId", "AKIA…"))}
              {field(f.secretAccessKey, secretInput())}
              {field(f.regions, text("regions", "eu-west-3, eu-west-1"), true)}
            </>
          ) : null}
          {provider === "azure" ? (
            <>
              {field(f.tenantId, text("tenantId", GUID_PLACEHOLDER))}
              {field(f.subscriptionId, text("subscriptionId", GUID_PLACEHOLDER))}
              {field(f.appId, text("appId", GUID_PLACEHOLDER))}
              {field(f.clientSecret, secretInput())}
            </>
          ) : null}
        </div>
        <details className={styles.guide}>
          <summary>
            <Icon icon="mdi:help-circle-outline" aria-hidden />
            {f.guideToggle}
          </summary>
          <p>{copy.guide[provider][0]}</p>
          {provider === "aws" ? <pre className={styles.code}>{AWS_POLICY}</pre> : null}
          {provider === "azure" ? <pre className={styles.code}>{AZURE_COMMAND}</pre> : null}
          {copy.guide[provider].slice(1).map((line) => (
            <p key={line} className={styles.muted}>
              {line}
            </p>
          ))}
        </details>
      </section>

      <section className={styles.formSection}>
        <p className={styles.sectionLabel}>{f.sectionOptions}</p>
        <div className={styles.options}>
          {option("importServers", f.importServers, f.importServersDesc)}
          {option("enabled", f.enabled, f.enabledDesc)}
        </div>
      </section>

      <section className={styles.formSection}>
        <p className={styles.sectionLabel}>{f.thresholds}</p>
        <div
          className={styles.thresholdGrid}
          style={
            provider === "hyperv" ? { gridTemplateColumns: "repeat(4, minmax(0, 1fr))" } : undefined
          }
        >
          {field(f.backupMaxAge, unitInput("backupMaxAgeHours", f.hours))}
          {provider === "hyperv" ? (
            <>
              {field(f.checkpointMaxAge, unitInput("checkpointMaxAgeDays", f.days, 365))}
              {field(f.storageWarn, unitInput("storageWarnPercent", "%", 100))}
              {field(f.storageCrit, unitInput("storageCritPercent", "%", 100))}
            </>
          ) : null}
        </div>
      </section>

      {testResult ? (
        <p className={`${styles.testResult} ${testResult.ok ? styles.testOk : styles.testFail}`}>
          <Icon icon={testResult.ok ? "mdi:check-circle" : "mdi:alert-circle"} aria-hidden />
          {testResult.text}
        </p>
      ) : null}

      <div className={styles.formActions}>
        <Btn
          variant="secondary"
          icon="mdi:lan-connect"
          onClick={runTest}
          disabled={testing || saving}
        >
          {testing ? copy.testing : copy.test}
        </Btn>
        <span className={styles.spacer} />
        <Btn variant="ghost" onClick={onCancel} disabled={saving}>
          {copy.back}
        </Btn>
        <Btn onClick={save} disabled={saving || testing}>
          {saving ? copy.saving : copy.save}
        </Btn>
      </div>
    </div>
  );
}

function InventoryView({ provider, copy, connection, localeTag, onBack }) {
  const [state, setState] = useState({ loading: true, inventory: null, error: null });
  const [tab, setTab] = useState("guests");
  const p = copy.providers[provider];

  useEffect(() => {
    let cancelled = false;
    fetchVirtInventory(connection.id)
      .then(
        (data) =>
          !cancelled && setState({ loading: false, inventory: data.inventory, error: null }),
      )
      .catch(
        (error) =>
          !cancelled && setState({ loading: false, inventory: null, error: error.message }),
      );
    return () => {
      cancelled = true;
    };
  }, [connection.id]);

  const inv = state.inventory;
  const c = copy.col;
  const guests = inv?.guests || [];
  const backupsKnown = guests.some((g) => g.backupStatus);
  const uncovered = guests.filter((g) => g.backupStatus === "uncovered");
  const backupOk = guests.filter((g) => g.backupStatus === "ok").length;
  const backupProblems = guests.filter((g) =>
    ["failed", "stale", "missing"].includes(g.backupStatus),
  ).length;
  const tabs = [["guests", guests.length]];
  if (inv?.hosts?.length) tabs.push(["hosts", inv.hosts.length]);
  if (inv?.storages?.length) tabs.push(["volumes", inv.storages.length]);

  return (
    <div className={styles.inventory}>
      <div className={styles.inventoryHead}>
        <button type="button" className={styles.backBtn} onClick={onBack} aria-label={copy.back}>
          <Icon icon="mdi:arrow-left" aria-hidden />
        </button>
        <div className={styles.inventoryTitle}>
          <h4 className={styles.formTitle}>{connection.name}</h4>
          <p className={styles.muted}>
            {inv?.account?.label || null}
            {inv ? ` · ${formatDate(inv.readAt, localeTag)}` : null}
          </p>
        </div>
      </div>

      {state.loading ? <p className={styles.muted}>…</p> : null}
      {state.error ? <p className={styles.testFail}>{state.error}</p> : null}
      {!state.loading && !inv ? <p className={styles.muted}>{copy.noInventory}</p> : null}

      {inv ? (
        <>
          <div className={styles.tabs} role="tablist">
            {/* Soulignement d'accent qui glisse d'un onglet à l'autre. */}
            <UiKitSlidingIndicator variant="underline" />
            {tabs.map(([key, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`${styles.tab} ${tab === key ? styles.tabActive : ""}`}
                onClick={() => setTab(key)}
              >
                {key === "guests" ? p.guests : copy.tabs[key]}
                <span className={styles.tabCount}>{count}</span>
              </button>
            ))}
          </div>

          {tab === "guests" ? (
            <>
              <p className={styles.summary}>
                {interpolate(copy.summaryGuests, {
                  running: String(guests.filter((g) => g.status === "running").length),
                  total: String(guests.length),
                })}
                <span className={styles.summarySep} aria-hidden />
                {backupsKnown
                  ? interpolate(copy.summaryBackups, {
                      ok: String(backupOk),
                      problems: String(backupProblems),
                      uncovered: String(uncovered.length),
                    })
                  : copy.backupsUnknown}
              </p>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <colgroup>
                    <col style={{ width: "28%" }} />
                    <col style={{ width: "17%" }} />
                    <col style={{ width: "13%" }} />
                    <col style={{ width: "20%" }} />
                    <col style={{ width: "22%" }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>{c.name}</th>
                      <th>{c.status}</th>
                      <th>{c.ip}</th>
                      <th>{c.resources}</th>
                      <th>{c.backup}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {guests.map((g) => (
                      <tr key={g.ref}>
                        <td>
                          <span className={styles.nameCell}>
                            <span className={styles.kind}>{p.kind}</span>
                            <span className={styles.nameText}>
                              <span className={styles.strong}>{g.name}</span>
                              <span className={styles.sub}>
                                {[g.instanceType, provider === "hyperv" ? null : g.location, g.os]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                              {g.checkpoints?.count ? (
                                <span className={styles.sub}>
                                  {interpolate(copy.checkpoints, {
                                    n: String(g.checkpoints.count),
                                  })}
                                  {g.checkpoints.oldestAt
                                    ? ` · ${timeAgo(g.checkpoints.oldestAt, copy)}`
                                    : ""}
                                </span>
                              ) : null}
                            </span>
                          </span>
                        </td>
                        <td>
                          <StateDot state={g.status} copy={copy} />
                          {g.health && g.health !== "ok" ? (
                            <span className={`${styles.errorText} ${extra.wrap}`}>
                              {g.healthDetail}
                            </span>
                          ) : null}
                        </td>
                        <td className={styles.mono}>
                          {g.ip || <span className={styles.dim}>—</span>}
                        </td>
                        <td>
                          <Resources g={g} copy={copy} />
                        </td>
                        <td>
                          {g.backupStatus ? (
                            <>
                              <span className={styles.backupCell}>
                                <Badge variant={statusVariant(g.backupStatus)}>
                                  {copy.backupStatus[g.backupStatus] || g.backupStatus}
                                </Badge>
                                {g.lastBackupAt ? (
                                  <span
                                    className={styles.sub}
                                    title={formatDate(g.lastBackupAt, localeTag)}
                                  >
                                    {timeAgo(g.lastBackupAt, copy)}
                                  </span>
                                ) : null}
                              </span>
                              {g.lastBackupError ? (
                                <span className={`${styles.errorText} ${extra.wrap}`}>
                                  {g.lastBackupError}
                                </span>
                              ) : null}
                            </>
                          ) : (
                            <span className={styles.dim}>—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {uncovered.length ? (
                <div className={styles.callout}>
                  <Icon icon="mdi:shield-alert-outline" aria-hidden />
                  <div>
                    <strong>{copy.notBackedUp}</strong>
                    <div className={styles.chips}>
                      {uncovered.map((g) => (
                        <span key={g.ref} className={styles.chip}>
                          {g.name}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          {tab === "hosts" ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <colgroup>
                  <col style={{ width: "28%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "14%" }} />
                  <col style={{ width: "21%" }} />
                  <col style={{ width: "21%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>{c.name}</th>
                    <th>{c.status}</th>
                    <th>{c.ip}</th>
                    <th>{c.cpu}</th>
                    <th>{c.memory}</th>
                  </tr>
                </thead>
                <tbody>
                  {inv.hosts.map((h) => (
                    <tr key={h.ref}>
                      <td>
                        <span className={styles.nameText}>
                          <span className={styles.strong}>{h.name}</span>
                          <span className={styles.sub}>
                            {[h.os, h.cluster ? `cluster ${h.cluster}` : null]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                      </td>
                      <td>
                        <StateDot state={h.status} copy={copy} />
                        {h.statusDetail ? (
                          <span className={`${styles.errorText} ${extra.wrap}`}>
                            {h.statusDetail}
                          </span>
                        ) : null}
                      </td>
                      <td className={styles.mono}>
                        {h.ip || <span className={styles.dim}>—</span>}
                      </td>
                      <td>
                        <span className={styles.metric}>
                          <Gauge percent={h.cpuPercent} />
                          <span className={styles.sub}>{h.vcpu ? `${h.vcpu} vCPU` : ""}</span>
                        </span>
                      </td>
                      <td>
                        <span className={styles.metric}>
                          <Gauge percent={h.memPercent} />
                          <span className={styles.sub}>{formatBytes(h.memBytes)}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {tab === "volumes" ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <colgroup>
                  <col style={{ width: "34%" }} />
                  <col style={{ width: "33%" }} />
                  <col style={{ width: "33%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>{c.volume}</th>
                    <th>{c.used}</th>
                    <th className={styles.right}>{c.capacity}</th>
                  </tr>
                </thead>
                <tbody>
                  {inv.storages.map((v) => (
                    <tr key={`${v.hostRef}-${v.name}`}>
                      <td>
                        <span className={styles.strong}>{v.name}</span>
                        {v.label ? <span className={styles.sub}> · {v.label}</span> : null}
                      </td>
                      <td>
                        <Gauge percent={v.usedPercent} />
                      </td>
                      <td className={`${styles.right} ${styles.mono}`}>
                        {formatBytes(v.used) || "—"}{" "}
                        <span className={styles.dim}>/ {formatBytes(v.total) || "—"}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {inv.warnings?.length ? (
            <>
              <p className={styles.sectionLabel}>{copy.warnings}</p>
              <ul className={styles.bullets}>
                {inv.warnings.map((w) => (
                  <li key={w} className={styles.muted}>
                    {w}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/**
 * Hyper-V, AWS or Azure integration (one provider per opening): connections, add/edit
 * form with connection test, manual sync and the inventory read at the last sync.
 */
export default function VirtIntegrationModal({ provider, onClose, onConnectionsChange }) {
  const open = Boolean(provider);
  const locale = useAppLocale();
  const copy = useMemo(() => getVirtCopy(locale), [locale]);
  const localeTag = locale === "en" ? "en-GB" : locale;
  const [connections, setConnections] = useState([]);
  const [clients, setClients] = useState([]);
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState({ name: "list" });
  const [syncingId, setSyncingId] = useState(null);
  const [toRemove, setToRemove] = useState(null);
  const p = provider ? copy.providers[provider] : null;

  const reload = useCallback(async () => {
    if (!provider) return;
    setLoading(true);
    try {
      const { connections: list } = await listVirtConnections(provider);
      setConnections(list || []);
      onConnectionsChange?.(provider, list?.length || 0);
    } catch (error) {
      showError(error.message);
    } finally {
      setLoading(false);
    }
  }, [provider, onConnectionsChange]);

  useEffect(() => {
    if (!open) return;
    setView({ name: "list" });
    setConnections([]);
    reload();
    fetchClientsList()
      .then((list) => {
        const rows = Array.isArray(list) ? list : list?.clients || [];
        setClients(
          rows
            .map((c) => ({ id: c.id, name: c.name || c.nom || `#${c.id}` }))
            .sort((a, b) => String(a.name).localeCompare(String(b.name))),
        );
      })
      .catch(() => setClients([]));
    if (provider === "hyperv") {
      listHypervAgents()
        .then((d) => setAgents(d.agents || []))
        .catch(() => setAgents([]));
    }
  }, [open, provider, reload]);

  const runSync = async (connection) => {
    setSyncingId(connection.id);
    try {
      const result = await syncVirtConnection(connection.id);
      if (!result.ok) showError(result.error || copy.status_error);
      else if (result.status === "pending") {
        showSuccess(interpolate(copy.toastPending, { name: connection.name }));
      } else showSuccess(interpolate(copy.toastSynced, { name: connection.name }));
    } catch (error) {
      showError(error.message);
    } finally {
      setSyncingId(null);
      reload();
    }
  };

  const confirmRemove = async () => {
    if (!toRemove) return;
    try {
      await deleteVirtConnection(toRemove.id);
      showSuccess(copy.toastRemoved);
    } catch (error) {
      showError(error.message);
    } finally {
      setToRemove(null);
      reload();
    }
  };

  if (!provider) return null;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={p.title}
        subtitle={p.subtitle}
        icon={ICONS[provider]}
        width="980px"
      >
        {view.name === "form" ? (
          <ConnectionForm
            provider={provider}
            copy={copy}
            initial={view.connection}
            clients={clients}
            agents={agents}
            onCancel={() => setView({ name: "list" })}
            onSaved={() => {
              setView({ name: "list" });
              reload();
            }}
          />
        ) : view.name === "inventory" ? (
          <InventoryView
            provider={provider}
            copy={copy}
            connection={view.connection}
            localeTag={localeTag}
            onBack={() => setView({ name: "list" })}
          />
        ) : (
          <div className={styles.clusters}>
            <div className={styles.listHead}>
              <p className={styles.sectionLabel}>{p.list}</p>
              <Btn icon="mdi:plus" onClick={() => setView({ name: "form", connection: null })}>
                {p.add}
              </Btn>
            </div>
            {!loading && !connections.length ? <p className={styles.muted}>{p.empty}</p> : null}
            {connections.map((cn) => {
              const summary = cn.summary;
              const pending = Boolean(cn.pendingJobId);
              return (
                <div key={cn.id} className={styles.cluster}>
                  <div
                    className={styles.clusterIcon}
                    style={{ background: `${COLORS[provider]}1f`, color: COLORS[provider] }}
                    aria-hidden
                  >
                    <Icon icon={ICONS[provider]} />
                  </div>
                  <div className={styles.clusterMain}>
                    <p className={styles.clusterName}>
                      {cn.name}
                      {cn.lastSyncStatus ? (
                        <Badge variant={statusVariant(cn.lastSyncStatus)}>
                          {copy[`status_${cn.lastSyncStatus}`] || cn.lastSyncStatus}
                        </Badge>
                      ) : null}
                      {pending && !cn.lastSyncStatus ? (
                        <Badge variant="muted">{copy.status_pending}</Badge>
                      ) : null}
                      {!cn.enabled ? <Badge variant="muted">{copy.disabled}</Badge> : null}
                    </p>
                    <p className={styles.muted}>
                      {sourceLine(cn, agents)} · {cn.clientName || copy.noClient} ·{" "}
                      {cn.lastSyncAt
                        ? interpolate(copy.lastSync, {
                            when: formatDate(cn.lastSyncAt, localeTag),
                          })
                        : copy.neverSynced}
                    </p>
                    {summary ? (
                      <p className={styles.counts}>
                        {interpolate(summary.hosts ? copy.countsHosts : copy.counts, {
                          hosts: String(summary.hosts ?? 0),
                          guests: String(summary.guests ?? 0),
                          running: String(summary.running ?? 0),
                          alerts: String(summary.alertsOpen ?? 0),
                        })}
                      </p>
                    ) : pending ? (
                      <p className={styles.counts}>{copy.pendingNote}</p>
                    ) : null}
                    {cn.lastSyncStatus === "error" && cn.lastSyncError ? (
                      <p className={styles.testFail}>{cn.lastSyncError}</p>
                    ) : null}
                  </div>
                  <div className={styles.clusterActions}>
                    <Btn
                      variant="secondary"
                      size="sm"
                      icon="mdi:refresh"
                      onClick={() => runSync(cn)}
                      disabled={syncingId !== null}
                    >
                      {syncingId === cn.id ? copy.syncing : copy.sync}
                    </Btn>
                    <Btn
                      variant="secondary"
                      size="sm"
                      icon="mdi:format-list-bulleted"
                      onClick={() => setView({ name: "inventory", connection: cn })}
                    >
                      {copy.inventory}
                    </Btn>
                    <Btn
                      variant="ghost"
                      size="sm"
                      icon="mdi:pencil-outline"
                      onClick={() => setView({ name: "form", connection: cn })}
                    >
                      {copy.edit}
                    </Btn>
                    <Btn
                      variant="danger"
                      size="sm"
                      icon="mdi:trash-can-outline"
                      onClick={() => setToRemove(cn)}
                    >
                      {copy.remove}
                    </Btn>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal>
      <ConfirmModal
        open={Boolean(toRemove)}
        onClose={() => setToRemove(null)}
        onConfirm={confirmRemove}
        title={copy.remove}
        message={interpolate(copy.confirmRemove, { name: toRemove?.name || "" })}
        confirmLabel={copy.remove}
      />
    </>
  );
}
