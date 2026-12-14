import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import {
  createProxmoxCluster,
  deleteProxmoxCluster,
  fetchProxmoxInventory,
  listProxmoxClusters,
  syncProxmoxCluster,
  testProxmoxConnection,
  updateProxmoxCluster,
} from "../../../api/supervision/proxmox";
import { fetchClientsList } from "../../../api/clients/clients";
import { interpolate } from "../../../i18n/translate";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { showError, showSuccess } from "../../../utils/toast";
import { Badge, Btn, ConfirmModal, Input, Modal, Switch } from "../AdminUi";
import ClientSearchInput from "../clients/ClientSearchInput";
import { getProxmoxCopy } from "./proxmoxIntegrationI18n";
import styles from "./ProxmoxIntegrationModal.module.css";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";

const GUIDE_COMMANDS = [
  'pveum user add veritas@pve --comment "Veritas (lecture seule)"',
  "pveum acl modify / --users veritas@pve --roles PVEAuditor",
  "pveum user token add veritas@pve veritas --privsep 0",
];

const EMPTY_FORM = {
  name: "",
  apiUrl: "",
  tokenId: "veritas@pve!veritas",
  tokenSecret: "",
  clientId: "",
  verifyTls: false,
  importServers: true,
  enabled: true,
  backupMaxAgeHours: 48,
  storageWarnPercent: 85,
  storageCritPercent: 95,
};

function formatBytes(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "—";
  const units = ["o", "Ko", "Mo", "Go", "To"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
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
  if (status === "ok" || status === "online" || status === "running" || status === "available") {
    return "success";
  }
  if (status === "partial" || status === "stale" || status === "missing") return "warn";
  if (status === "error" || status === "failed" || status === "offline") return "warn";
  return "muted";
}

function Gauge({ percent }) {
  const n = Number(percent);
  if (!Number.isFinite(n)) return null;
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
    state === "running" || state === "online" || state === "available"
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

function ClusterForm({ copy, initial, clients, onCancel, onSaved }) {
  const editing = Boolean(initial?.id);
  const [form, setForm] = useState(() =>
    editing
      ? {
          ...EMPTY_FORM,
          ...initial,
          clientId: initial.clientId ? String(initial.clientId) : "",
          tokenSecret: "",
        }
      : EMPTY_FORM,
  );
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const set = (key) => (value) => setForm((prev) => ({ ...prev, [key]: value }));
  const f = copy.form;

  const payload = () => ({
    name: form.name,
    apiUrl: form.apiUrl,
    tokenId: form.tokenId,
    tokenSecret: form.tokenSecret || undefined,
    clientId: form.clientId ? Number(form.clientId) : null,
    verifyTls: form.verifyTls,
    importServers: form.importServers,
    enabled: form.enabled,
    backupMaxAgeHours: Number(form.backupMaxAgeHours),
    storageWarnPercent: Number(form.storageWarnPercent),
    storageCritPercent: Number(form.storageCritPercent),
  });

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testProxmoxConnection({
        ...payload(),
        clusterId: editing ? initial.id : undefined,
      });
      setTestResult({ ok: true, text: interpolate(f.testOk, result) });
    } catch (error) {
      setTestResult({ ok: false, text: interpolate(f.testFail, { error: error.message }) });
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    if (!form.name.trim() || !form.apiUrl.trim() || !form.tokenId.trim()) {
      showError(f.required);
      return;
    }
    if (!editing && !form.tokenSecret.trim()) {
      showError(f.required);
      return;
    }
    setSaving(true);
    try {
      const result = editing
        ? await updateProxmoxCluster(initial.id, payload())
        : await createProxmoxCluster(payload());
      showSuccess(interpolate(copy.toastSaved, { name: result.cluster?.name || form.name }));
      onSaved(result.cluster);
    } catch (error) {
      showError(error.message);
    } finally {
      setSaving(false);
    }
  };

  const option = (key, label, desc) => (
    <div className={styles.optionRow}>
      <div className={styles.optionText}>
        <span className={styles.optionLabel}>{label}</span>
        <span className={styles.optionDesc}>{desc}</span>
      </div>
      <Switch checked={Boolean(form[key])} onChange={set(key)} />
    </div>
  );

  const field = (label, control, wide = false) => (
    <label className={`${styles.field} ${wide ? styles.fieldWide : ""}`}>
      <span className={styles.fieldLabel}>{label}</span>
      {control}
    </label>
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

  return (
    <div className={styles.form}>
      <h4 className={styles.formTitle}>
        {editing ? interpolate(f.editTitle, { name: initial.name }) : f.newTitle}
      </h4>

      <section className={styles.formSection}>
        <p className={styles.sectionLabel}>{f.sectionConnection}</p>
        <div className={styles.fieldGrid}>
          {field(
            f.name,
            <Input
              value={form.name}
              placeholder={f.namePlaceholder}
              onChange={(e) => set("name")(e.target.value)}
            />,
          )}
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
          {field(
            f.url,
            <Input
              value={form.apiUrl}
              placeholder="https://192.168.1.10:8006"
              onChange={(e) => set("apiUrl")(e.target.value)}
            />,
            true,
          )}
          {field(
            f.tokenId,
            <Input
              value={form.tokenId}
              placeholder="veritas@pve!veritas"
              onChange={(e) => set("tokenId")(e.target.value)}
            />,
          )}
          {field(
            f.secret,
            <Input
              type="password"
              autoComplete="new-password"
              value={form.tokenSecret}
              placeholder={editing && initial.hasSecret ? f.secretKeep : ""}
              onChange={(e) => set("tokenSecret")(e.target.value)}
            />,
          )}
        </div>
        <details className={styles.guide}>
          <summary>
            <Icon icon="mdi:help-circle-outline" aria-hidden />
            {f.guideToggle}
          </summary>
          <p>{copy.guide.intro}</p>
          <pre className={styles.code}>{GUIDE_COMMANDS.join("\n")}</pre>
          <p className={styles.muted}>{copy.guide.note}</p>
        </details>
      </section>

      <section className={styles.formSection}>
        <p className={styles.sectionLabel}>{f.sectionOptions}</p>
        <div className={styles.options}>
          {option("importServers", f.importServers, f.importServersDesc)}
          {option("enabled", f.enabled, f.enabledDesc)}
          {option("verifyTls", f.verifyTls, f.verifyTlsDesc)}
        </div>
      </section>

      <section className={styles.formSection}>
        <p className={styles.sectionLabel}>{f.thresholds}</p>
        <div className={styles.thresholdGrid}>
          {field(f.backupMaxAgeShort, unitInput("backupMaxAgeHours", f.hours))}
          {field(f.storageWarnShort, unitInput("storageWarnPercent", "%", 100))}
          {field(f.storageCritShort, unitInput("storageCritPercent", "%", 100))}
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

function InventoryView({ copy, cluster, localeTag, onBack }) {
  const [state, setState] = useState({ loading: true, inventory: null, error: null });
  const [tab, setTab] = useState("guests");

  useEffect(() => {
    let cancelled = false;
    fetchProxmoxInventory(cluster.id)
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
  }, [cluster.id]);

  const inv = state.inventory;
  const c = copy.col;
  const guests = inv?.guests || [];
  const uncovered = guests.filter((g) => g.backupStatus === "uncovered");
  const backupOk = guests.filter((g) => g.backupStatus === "ok").length;
  const backupProblems = guests.filter((g) =>
    ["failed", "stale", "missing"].includes(g.backupStatus),
  ).length;
  const tabs = [
    ["guests", guests.length],
    ["nodes", inv?.nodes?.length || 0],
    ["storages", inv?.storages?.length || 0],
    ["backups", inv?.backupJobs?.length || 0],
  ];

  return (
    <div className={styles.inventory}>
      <div className={styles.inventoryHead}>
        <button type="button" className={styles.backBtn} onClick={onBack} aria-label={copy.back}>
          <Icon icon="mdi:arrow-left" aria-hidden />
        </button>
        <div className={styles.inventoryTitle}>
          <h4 className={styles.formTitle}>{cluster.name}</h4>
          <p className={styles.muted}>
            {inv?.version ? `Proxmox VE ${inv.version}` : null}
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
                {copy.tabs[key]}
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
                {interpolate(copy.summaryBackups, {
                  ok: String(backupOk),
                  problems: String(backupProblems),
                  uncovered: String(uncovered.length),
                })}
              </p>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <colgroup>
                    <col style={{ width: "24%" }} />
                    <col style={{ width: "13%" }} />
                    <col style={{ width: "15%" }} />
                    <col style={{ width: "24%" }} />
                    <col style={{ width: "24%" }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>{c.name}</th>
                      <th>{c.status}</th>
                      <th>{c.ip}</th>
                      <th>{c.memory}</th>
                      <th>{c.backup}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {guests.map((g) => (
                      <tr key={g.vmid}>
                        <td>
                          <span className={styles.nameCell}>
                            <span className={styles.kind}>{g.type === "lxc" ? "CT" : "VM"}</span>
                            <span className={styles.nameText}>
                              <span className={styles.strong}>{g.name}</span>
                              <span className={styles.sub}>
                                {g.vmid} · {g.node}
                              </span>
                            </span>
                          </span>
                        </td>
                        <td>
                          <StateDot state={g.status} copy={copy} />
                        </td>
                        <td className={styles.mono}>
                          {g.ip || <span className={styles.dim}>—</span>}
                        </td>
                        <td>
                          <span className={styles.metric}>
                            {g.status === "running" ? (
                              <Gauge percent={g.memPercent} />
                            ) : (
                              <span className={styles.gaugeWrap} />
                            )}
                            <span className={styles.sub}>{formatBytes(g.maxmem)}</span>
                          </span>
                        </td>
                        <td>
                          <span
                            className={styles.backupCell}
                            title={g.lastBackupError || undefined}
                          >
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
                            <span className={styles.errorText}>{g.lastBackupError}</span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}

          {tab === "nodes" ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <colgroup>
                  <col style={{ width: "24%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "18%" }} />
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
                  {inv.nodes.map((n) => (
                    <tr key={n.node}>
                      <td className={styles.strong}>{n.node}</td>
                      <td>
                        <StateDot state={n.status} copy={copy} />
                      </td>
                      <td className={styles.mono}>
                        {n.ip || <span className={styles.dim}>—</span>}
                      </td>
                      <td>
                        <span className={styles.metric}>
                          <Gauge percent={n.cpu !== null ? n.cpu * 100 : null} />
                          <span className={styles.sub}>{n.maxcpu} vCPU</span>
                        </span>
                      </td>
                      <td>
                        <span className={styles.metric}>
                          <Gauge percent={n.memPercent} />
                          <span className={styles.sub}>{formatBytes(n.maxmem)}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {tab === "storages" ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <colgroup>
                  <col style={{ width: "20%" }} />
                  <col style={{ width: "14%" }} />
                  <col style={{ width: "14%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "18%" }} />
                  <col style={{ width: "18%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>{c.storage}</th>
                    <th>{c.node}</th>
                    <th>{c.type}</th>
                    <th>{c.status}</th>
                    <th>{c.used}</th>
                    <th className={styles.right}>{copy.capacity}</th>
                  </tr>
                </thead>
                <tbody>
                  {inv.storages.map((st) => (
                    <tr key={`${st.node}-${st.storage}`}>
                      <td>
                        <span className={styles.strong}>{st.storage}</span>
                        {st.shared ? <span className={styles.sub}> · {copy.shared}</span> : null}
                      </td>
                      <td>{st.node}</td>
                      <td>
                        <span className={styles.typePill}>{st.type || "—"}</span>
                      </td>
                      <td>
                        <StateDot state={st.status} copy={copy} />
                      </td>
                      <td>
                        <Gauge percent={st.usedPercent} />
                      </td>
                      <td className={`${styles.right} ${styles.mono}`}>
                        {formatBytes(st.used)}{" "}
                        <span className={styles.dim}>/ {formatBytes(st.total)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {tab === "backups" ? (
            <>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <colgroup>
                    <col style={{ width: "30%" }} />
                    <col style={{ width: "18%" }} />
                    <col style={{ width: "16%" }} />
                    <col style={{ width: "36%" }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>{c.job}</th>
                      <th>{c.schedule}</th>
                      <th>{c.storage}</th>
                      <th>{c.selection}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inv.backupJobs.map((job) => (
                      <tr key={job.id}>
                        <td>
                          <span className={styles.strong}>{job.comment || job.id}</span>
                          {!job.enabled ? (
                            <span className={styles.sub}> · {copy.disabled}</span>
                          ) : null}
                        </td>
                        <td className={styles.mono}>{job.schedule || "—"}</td>
                        <td>{job.storage || "—"}</td>
                        <td className={styles.wrapText}>
                          {job.selection === "all"
                            ? copy.allGuests
                            : String(job.selection || "—")
                                .split(",")
                                .map((id) => {
                                  const g = guests.find((x) => String(x.vmid) === id.trim());
                                  return g ? `${g.name} (${id.trim()})` : id.trim();
                                })
                                .join(", ")}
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
                        <span key={g.vmid} className={styles.chip}>
                          {g.name} <span className={styles.dim}>{g.vmid}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}
              {inv.failedTasks?.length ? (
                <>
                  <p className={styles.sectionLabel}>{copy.failedTasks}</p>
                  <ul className={styles.bullets}>
                    {inv.failedTasks.slice(0, 5).map((t, i) => (
                      <li key={`${t.node}-${t.endedAt}-${i}`}>
                        <span className={styles.mono}>{formatDate(t.endedAt, localeTag)}</span>
                        <span className={styles.dim}> · {t.node}</span>
                        {t.vmid ? <span className={styles.dim}> · {t.vmid}</span> : null} —{" "}
                        {t.status}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </>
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
 * Proxmox VE integration: connected clusters, add/edit form with connection test,
 * manual sync and the inventory read at the last sync.
 */
export default function ProxmoxIntegrationModal({ open, onClose, onClustersChange }) {
  const locale = useAppLocale();
  const copy = useMemo(() => getProxmoxCopy(locale), [locale]);
  const localeTag = locale === "en" ? "en-GB" : locale;
  const [clusters, setClusters] = useState([]);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState({ name: "list" });
  const [syncingId, setSyncingId] = useState(null);
  const [toRemove, setToRemove] = useState(null);
  const [counts, setCounts] = useState({});

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const { clusters: list } = await listProxmoxClusters();
      setClusters(list || []);
      onClustersChange?.(list?.length || 0);
      const entries = await Promise.all(
        (list || []).map((cl) =>
          fetchProxmoxInventory(cl.id)
            .then((d) => [cl.id, d.inventory?.summary || null])
            .catch(() => [cl.id, null]),
        ),
      );
      setCounts(Object.fromEntries(entries));
    } catch (error) {
      showError(error.message);
    } finally {
      setLoading(false);
    }
  }, [onClustersChange]);

  useEffect(() => {
    if (!open) return;
    setView({ name: "list" });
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
  }, [open, reload]);

  const runSync = async (cluster) => {
    setSyncingId(cluster.id);
    try {
      const result = await syncProxmoxCluster(cluster.id);
      showSuccess(interpolate(copy.toastSynced, { name: cluster.name }));
      if (result?.summary) setCounts((prev) => ({ ...prev, [cluster.id]: result.summary }));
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
      await deleteProxmoxCluster(toRemove.id);
      showSuccess(copy.toastRemoved);
    } catch (error) {
      showError(error.message);
    } finally {
      setToRemove(null);
      reload();
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={copy.title}
        subtitle={copy.subtitle}
        icon="simple-icons:proxmox"
        width="980px"
      >
        {view.name === "form" ? (
          <ClusterForm
            copy={copy}
            initial={view.cluster}
            clients={clients}
            onCancel={() => setView({ name: "list" })}
            onSaved={() => {
              setView({ name: "list" });
              reload();
            }}
          />
        ) : view.name === "inventory" ? (
          <InventoryView
            copy={copy}
            cluster={view.cluster}
            localeTag={localeTag}
            onBack={() => setView({ name: "list" })}
          />
        ) : (
          <div className={styles.clusters}>
            <div className={styles.listHead}>
              <p className={styles.sectionLabel}>{copy.clusters}</p>
              <Btn icon="mdi:plus" onClick={() => setView({ name: "form", cluster: null })}>
                {copy.add}
              </Btn>
            </div>
            {!loading && !clusters.length ? <p className={styles.muted}>{copy.empty}</p> : null}
            {clusters.map((cl) => {
              const summary = counts[cl.id];
              return (
                <div key={cl.id} className={styles.cluster}>
                  <div className={styles.clusterIcon} aria-hidden>
                    <Icon icon="simple-icons:proxmox" />
                  </div>
                  <div className={styles.clusterMain}>
                    <p className={styles.clusterName}>
                      {cl.name}
                      {cl.lastSyncStatus ? (
                        <Badge variant={statusVariant(cl.lastSyncStatus)}>
                          {copy[`status_${cl.lastSyncStatus}`] || cl.lastSyncStatus}
                        </Badge>
                      ) : null}
                      {!cl.enabled ? <Badge variant="muted">{copy.disabled}</Badge> : null}
                    </p>
                    <p className={styles.muted}>
                      {cl.apiUrl} · {cl.clientName || copy.noClient} ·{" "}
                      {cl.lastSyncAt
                        ? interpolate(copy.lastSync, { when: formatDate(cl.lastSyncAt, localeTag) })
                        : copy.neverSynced}
                    </p>
                    {summary ? (
                      <p className={styles.counts}>
                        {interpolate(copy.counts, {
                          nodes: String(summary.nodes ?? 0),
                          guests: String(summary.guests ?? 0),
                          alerts: String(summary.alertsOpen ?? 0),
                        })}
                      </p>
                    ) : null}
                    {cl.lastSyncStatus === "error" && cl.lastSyncError ? (
                      <p className={styles.testFail}>{cl.lastSyncError}</p>
                    ) : null}
                  </div>
                  <div className={styles.clusterActions}>
                    <Btn
                      variant="secondary"
                      size="sm"
                      icon="mdi:refresh"
                      onClick={() => runSync(cl)}
                      disabled={syncingId !== null}
                    >
                      {syncingId === cl.id ? copy.syncing : copy.sync}
                    </Btn>
                    <Btn
                      variant="secondary"
                      size="sm"
                      icon="mdi:format-list-bulleted"
                      onClick={() => setView({ name: "inventory", cluster: cl })}
                    >
                      {copy.inventory}
                    </Btn>
                    <Btn
                      variant="ghost"
                      size="sm"
                      icon="mdi:pencil-outline"
                      onClick={() => setView({ name: "form", cluster: cl })}
                    >
                      {copy.edit}
                    </Btn>
                    <Btn
                      variant="danger"
                      size="sm"
                      icon="mdi:trash-can-outline"
                      onClick={() => setToRemove(cl)}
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
