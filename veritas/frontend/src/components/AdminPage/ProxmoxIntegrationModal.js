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
} from "../../api/proxmox";
import { fetchClientsList } from "../../api/clients";
import { interpolate } from "../../i18n/translate";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { showError, showSuccess } from "../../utils/toast";
import { Badge, Btn, ConfirmModal, Field, FormGrid, Input, Modal, Select, Switch } from "./AdminUi";
import { getProxmoxCopy } from "./proxmoxIntegrationI18n";
import styles from "./ProxmoxIntegrationModal.module.css";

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
  if (!Number.isFinite(n)) return <span className={styles.muted}>—</span>;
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

  return (
    <div className={styles.formLayout}>
      <div className={styles.formMain}>
        <h4 className={styles.formTitle}>
          {editing ? interpolate(f.editTitle, { name: initial.name }) : f.newTitle}
        </h4>
        <FormGrid cols={2}>
          <Field label={f.name}>
            <Input
              value={form.name}
              placeholder={f.namePlaceholder}
              onChange={(e) => set("name")(e.target.value)}
            />
          </Field>
          <Field label={f.client} hint={f.clientHint}>
            <Select value={form.clientId} onChange={(e) => set("clientId")(e.target.value)}>
              <option value="">{f.chooseClient}</option>
              {clients.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={f.url} hint={f.urlHint} spanFull>
            <Input
              value={form.apiUrl}
              placeholder="https://192.168.1.10:8006"
              onChange={(e) => set("apiUrl")(e.target.value)}
            />
          </Field>
          <Field label={f.tokenId} hint={f.tokenIdHint}>
            <Input value={form.tokenId} onChange={(e) => set("tokenId")(e.target.value)} />
          </Field>
          <Field label={f.secret} hint={editing ? f.secretKeep : null}>
            <Input
              type="password"
              autoComplete="new-password"
              value={form.tokenSecret}
              placeholder={editing && initial.hasSecret ? "••••••••" : ""}
              onChange={(e) => set("tokenSecret")(e.target.value)}
            />
          </Field>
        </FormGrid>
        <div className={styles.switches}>
          <Switch checked={form.verifyTls} onChange={set("verifyTls")} label={f.verifyTls} />
          <Switch
            checked={form.importServers}
            onChange={set("importServers")}
            label={f.importServers}
          />
          <Switch checked={form.enabled} onChange={set("enabled")} label={f.enabled} />
        </div>
        <p className={styles.sectionLabel}>{f.thresholds}</p>
        <FormGrid cols={3}>
          <Field label={f.backupMaxAge}>
            <Input
              type="number"
              min={1}
              value={form.backupMaxAgeHours}
              onChange={(e) => set("backupMaxAgeHours")(e.target.value)}
            />
          </Field>
          <Field label={f.storageWarn}>
            <Input
              type="number"
              min={1}
              max={100}
              value={form.storageWarnPercent}
              onChange={(e) => set("storageWarnPercent")(e.target.value)}
            />
          </Field>
          <Field label={f.storageCrit}>
            <Input
              type="number"
              min={1}
              max={100}
              value={form.storageCritPercent}
              onChange={(e) => set("storageCritPercent")(e.target.value)}
            />
          </Field>
        </FormGrid>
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
      <aside className={styles.guide}>
        <p className={styles.guideTitle}>
          <Icon icon="mdi:book-open-outline" aria-hidden /> {copy.guide.title}
        </p>
        <p>{copy.guide.intro}</p>
        <pre className={styles.code}>{GUIDE_COMMANDS.join("\n")}</pre>
        <p className={styles.muted}>{copy.guide.note}</p>
      </aside>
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
  const tabs = ["guests", "nodes", "storages", "backups"];
  const uncovered = (inv?.guests || []).filter((g) => g.backupStatus === "uncovered");

  return (
    <div className={styles.inventory}>
      <div className={styles.inventoryHead}>
        <Btn variant="ghost" size="sm" icon="mdi:arrow-left" onClick={onBack}>
          {copy.back}
        </Btn>
        <h4 className={styles.formTitle}>
          {cluster.name}
          {inv?.version ? <span className={styles.muted}> · Proxmox VE {inv.version}</span> : null}
        </h4>
      </div>
      {state.loading ? <p className={styles.muted}>…</p> : null}
      {state.error ? <p className={styles.testFail}>{state.error}</p> : null}
      {!state.loading && !inv ? <p className={styles.muted}>{copy.noInventory}</p> : null}
      {inv ? (
        <>
          <div className={styles.tabs} role="tablist">
            {tabs.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`${styles.tab} ${tab === key ? styles.tabActive : ""}`}
                onClick={() => setTab(key)}
              >
                {copy.tabs[key]}
                <span className={styles.tabCount}>
                  {key === "nodes"
                    ? inv.nodes.length
                    : key === "guests"
                      ? inv.guests.length
                      : key === "storages"
                        ? inv.storages.length
                        : inv.backupJobs.length}
                </span>
              </button>
            ))}
          </div>

          {tab === "nodes" ? (
            <table className={styles.table}>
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
                      <Badge variant={statusVariant(n.status)}>{n.status}</Badge>
                    </td>
                    <td>{n.ip || "—"}</td>
                    <td>
                      <Gauge percent={n.cpu !== null ? n.cpu * 100 : null} />
                      <span className={styles.muted}> {n.maxcpu} vCPU</span>
                    </td>
                    <td>
                      <Gauge percent={n.memPercent} />
                      <span className={styles.muted}> {formatBytes(n.maxmem)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}

          {tab === "guests" ? (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{c.name}</th>
                  <th>{c.status}</th>
                  <th>{c.node}</th>
                  <th>{c.ip}</th>
                  <th>{c.memory}</th>
                  <th>{c.backup}</th>
                </tr>
              </thead>
              <tbody>
                {inv.guests.map((g) => (
                  <tr key={g.vmid}>
                    <td>
                      <span className={styles.strong}>{g.name}</span>
                      <span className={styles.muted}>
                        {" "}
                        {g.type === "lxc" ? "CT" : "VM"} {g.vmid}
                      </span>
                    </td>
                    <td>
                      <Badge variant={statusVariant(g.status)}>{g.status}</Badge>
                    </td>
                    <td>{g.node}</td>
                    <td>{g.ip || "—"}</td>
                    <td>
                      {g.status === "running" ? <Gauge percent={g.memPercent} /> : null}
                      <span className={styles.muted}> {formatBytes(g.maxmem)}</span>
                    </td>
                    <td>
                      <Badge variant={statusVariant(g.backupStatus)}>
                        {copy.backupStatus[g.backupStatus] || g.backupStatus}
                      </Badge>
                      <span className={styles.muted}> {formatDate(g.lastBackupAt, localeTag)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}

          {tab === "storages" ? (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{c.storage}</th>
                  <th>{c.node}</th>
                  <th>{c.type}</th>
                  <th>{c.status}</th>
                  <th>{c.used}</th>
                </tr>
              </thead>
              <tbody>
                {inv.storages.map((s) => (
                  <tr key={`${s.node}-${s.storage}`}>
                    <td className={styles.strong}>
                      {s.storage}
                      {s.shared ? <span className={styles.muted}> ({copy.shared})</span> : null}
                    </td>
                    <td>{s.node}</td>
                    <td>{s.type || "—"}</td>
                    <td>
                      <Badge variant={statusVariant(s.status)}>{s.status}</Badge>
                    </td>
                    <td>
                      <Gauge percent={s.usedPercent} />
                      <span className={styles.muted}>
                        {" "}
                        {formatBytes(s.used)} / {formatBytes(s.total)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}

          {tab === "backups" ? (
            <>
              <table className={styles.table}>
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
                      <td className={styles.strong}>
                        {job.comment || job.id}
                        {!job.enabled ? (
                          <span className={styles.muted}> ({copy.disabled})</span>
                        ) : null}
                      </td>
                      <td>{job.schedule || "—"}</td>
                      <td>{job.storage || "—"}</td>
                      <td>{job.selection === "all" ? copy.allGuests : job.selection || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {uncovered.length ? (
                <p className={styles.callout}>
                  <Icon icon="mdi:shield-alert-outline" aria-hidden />
                  <span>
                    <strong>{copy.notBackedUp} :</strong>{" "}
                    {uncovered.map((g) => `${g.name} (${g.vmid})`).join(", ")}
                  </span>
                </p>
              ) : null}
              {inv.failedTasks?.length ? (
                <>
                  <p className={styles.sectionLabel}>{copy.failedTasks}</p>
                  <ul className={styles.bullets}>
                    {inv.failedTasks.map((t, i) => (
                      <li key={`${t.node}-${t.endedAt}-${i}`}>
                        <span className={styles.muted}>{formatDate(t.endedAt, localeTag)}</span>{" "}
                        {t.node}
                        {t.vmid ? ` · ${t.vmid}` : ""} — {t.status}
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
