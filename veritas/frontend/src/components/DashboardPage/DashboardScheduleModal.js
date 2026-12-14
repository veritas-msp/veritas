import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  createKpiReportSchedule,
  deleteKpiReportSchedule,
  fetchKpiReportSchedules,
  testKpiReportSchedule,
  updateKpiReportSchedule,
} from "../../api/reporting/dashboard";
import { fetchActiveUsers } from "../../api/platform/users";
import { fetchClientsList } from "../../api/clients/clients";
import ConfirmModal from "../Misc/ConfirmModal/ConfirmModal";
import modalLayout from "../EnterprisesPage/EnterpriseFormModal.module.css";
import periodStyles from "./DashboardPeriodModal.module.css";
import styles from "./DashboardPage.module.css";
import { CloseIcon } from "../Misc/Icons/AppIcons";

const CATEGORY_KEYS = ["support", "devices", "enterprise", "knowledge"];
const EMPTY_FORM = {
  name: "",
  recipients: "",
  categories: CATEGORY_KEYS,
  periodPreset: "30d",
  frequency: "weekly",
  weekday: 1,
  monthday: 1,
  sendHour: 8,
  enabled: true,
  target: "all",
  clientId: "",
  agentId: "",
};

const TARGET_TEXT = {
  fr: {
    target: "Cible du rapport",
    all: "Toute l'activité",
    client: "Une entreprise",
    agent: "Un agent",
    pickClient: "Choisir une entreprise…",
    pickAgent: "Choisir un agent…",
    missing: "Choisissez l'entreprise ou l'agent visé.",
    toggleOn: "Activer",
    toggleOff: "Mettre en pause",
    editing: "En cours de modification",
  },
  en: {
    target: "Report target",
    all: "All activity",
    client: "A company",
    agent: "An agent",
    pickClient: "Pick a company…",
    pickAgent: "Pick an agent…",
    missing: "Pick the company or agent.",
    toggleOn: "Turn on",
    toggleOff: "Pause",
    editing: "Being edited",
  },
};

const userLabel = (u) =>
  u?.ticket_helpdesk_display_name || u?.username || u?.name || u?.email || "-";
const clientLabel = (c) => c?.name || c?.nom || `#${c?.id}`;

export default function DashboardScheduleModal({ open, copy, formatters, onClose, locale = "fr" }) {
  const tt = String(locale).toLowerCase().startsWith("fr") ? TARGET_TEXT.fr : TARGET_TEXT.en;
  const [clients, setClients] = useState([]);
  const [agents, setAgents] = useState([]);
  const formRef = useRef(null);
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState(null);
  const [deleteId, setDeleteId] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const modal = copy?.scheduleModal || {};
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSchedules(await fetchKpiReportSchedules());
    } catch (err) {
      toast.error(err.message || modal.loadError);
      setSchedules([]);
    } finally {
      setLoading(false);
    }
  }, [modal.loadError]);
  useEffect(() => {
    if (!open) return;
    setForm(EMPTY_FORM);
    setEditingId(null);
    setFormOpen(false);
    setDeleteId(null);
    setDeleting(false);
    load();
    Promise.all([fetchClientsList().catch(() => []), fetchActiveUsers().catch(() => [])]).then(
      ([clientRows, userRows]) => {
        setClients(
          (Array.isArray(clientRows) ? clientRows : [])
            .map((c) => ({ value: String(c.id), label: clientLabel(c) }))
            .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" })),
        );
        setAgents(
          (Array.isArray(userRows) ? userRows : [])
            .filter((u) => String(u?.role || "").toLowerCase() !== "client")
            .map((u) => ({ value: String(u.id), label: userLabel(u) }))
            .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" })),
        );
      },
    );
  }, [open, load]);
  useEffect(() => {
    if (formOpen) formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [formOpen, editingId]);
  const targetOptions = useMemo(
    () => (form.target === "client" ? clients : form.target === "agent" ? agents : []),
    [form.target, clients, agents],
  );
  if (!open || !copy) return null;
  const busy = saving || deleting || Boolean(testingId);
  const toggleCategory = (key) => {
    setForm((prev) => ({
      ...prev,
      categories: prev.categories.includes(key)
        ? prev.categories.filter((item) => item !== key)
        : [...prev.categories, key],
    }));
  };
  const startCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };
  const startEdit = (item) => {
    setEditingId(item.id);
    setForm({
      name: item.name || "",
      recipients: item.recipients || "",
      categories: item.categories?.length ? item.categories : CATEGORY_KEYS,
      periodPreset: item.periodPreset || "30d",
      frequency: item.frequency || "weekly",
      weekday: item.weekday || 1,
      monthday: item.monthday || 1,
      sendHour: item.sendHour ?? 8,
      enabled: item.enabled !== false,
      target: item.clientId ? "client" : item.agentId ? "agent" : "all",
      clientId: item.clientId || "",
      agentId: item.agentId || "",
    });
    setFormOpen(true);
  };
  const cancelForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };
  const handleSave = async () => {
    if (!form.name.trim() || !form.recipients.trim() || !form.categories.length) {
      toast.error(modal.validation);
      return;
    }
    if (
      (form.target === "client" && !form.clientId) ||
      (form.target === "agent" && !form.agentId)
    ) {
      toast.error(tt.missing);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        name: form.name.trim(),
        recipients: form.recipients.trim(),
        sendHour: Number(form.sendHour),
        weekday: Number(form.weekday),
        monthday: Number(form.monthday),
        clientId: form.target === "client" ? form.clientId : null,
        agentId: form.target === "agent" ? form.agentId : null,
      };
      delete payload.target;
      if (editingId) await updateKpiReportSchedule(editingId, payload);
      else await createKpiReportSchedule(payload);
      toast.success(editingId ? modal.updated : modal.created);
      cancelForm();
      await load();
    } catch (err) {
      toast.error(err.message || modal.saveError);
    } finally {
      setSaving(false);
    }
  };
  const handleDelete = async () => {
    const id = deleteId;
    if (!id) return;
    setDeleting(true);
    try {
      await deleteKpiReportSchedule(id);
      toast.success(modal.deleted);
      if (editingId === id) cancelForm();
      setDeleteId(null);
      await load();
    } catch (err) {
      toast.error(err.message || modal.deleteError);
    } finally {
      setDeleting(false);
    }
  };
  const handleToggle = async (item) => {
    setTestingId(item.id);
    try {
      await updateKpiReportSchedule(item.id, { enabled: item.enabled === false });
      await load();
    } catch (err) {
      toast.error(err.message || modal.saveError);
    } finally {
      setTestingId(null);
    }
  };
  const handleTest = async (item) => {
    setTestingId(item.id);
    try {
      await testKpiReportSchedule(item.id);
      toast.success(modal.tested);
      await load();
    } catch (err) {
      toast.error(err.message || modal.testError);
    } finally {
      setTestingId(null);
    }
  };
  const weekdayOptions = [1, 2, 3, 4, 5, 6, 7].map((value) => ({
    value,
    label: modal.weekdays?.[value] || String(value),
  }));
  const deleteTarget = schedules.find((item) => item.id === deleteId);
  return createPortal(
    <>
      <div
        className={modalLayout.overlay}
        onClick={busy || deleteId ? undefined : onClose}
        role="presentation"
      >
        <div
          className={`${modalLayout.shell} ${modalLayout.shellMedium} ${styles.scheduleShell}`}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="kpi-schedule-title"
        >
          <div className={modalLayout.accentBar} aria-hidden />
          <header className={modalLayout.header}>
            <div className={modalLayout.headerMain}>
              <div className={modalLayout.headerIconWrap} aria-hidden>
                <Icon icon="mdi:calendar-clock-outline" />
              </div>
              <div className={modalLayout.headerText}>
                <p className={modalLayout.eyebrow}>{modal.eyebrow}</p>
                <h2 id="kpi-schedule-title" className={modalLayout.title}>
                  {modal.title}
                </h2>
                <p className={modalLayout.subtitle}>{modal.subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              className={modalLayout.closeBtn}
              onClick={onClose}
              disabled={busy || Boolean(deleteId)}
              aria-label={modal.closeAria}
            >
              <CloseIcon />
            </button>
          </header>
          <div className={`${periodStyles.modalBody} ${styles.scheduleBody}`}>
            {formOpen ? (
              <section className={periodStyles.section} ref={formRef}>
                <div className={styles.scheduleSectionHead}>
                  <h3 className={periodStyles.sectionTitle}>
                    {editingId ? modal.editTitle : modal.createTitle}
                  </h3>
                  <button
                    type="button"
                    className={periodStyles.cancelBtn}
                    onClick={cancelForm}
                    disabled={saving}
                  >
                    {modal.cancelEdit}
                  </button>
                </div>
                <label className={periodStyles.field}>
                  <span className={periodStyles.fieldLabel}>{modal.name}</span>
                  <input
                    className={periodStyles.fieldInput}
                    value={form.name}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        name: e.target.value,
                      }))
                    }
                  />
                </label>
                <div className={periodStyles.field}>
                  <span className={periodStyles.fieldLabel}>{tt.target}</span>
                  <div className={styles.scheduleTargets} role="radiogroup" aria-label={tt.target}>
                    {[
                      ["all", "mdi:earth"],
                      ["client", "mdi:domain"],
                      ["agent", "mdi:account-hard-hat-outline"],
                    ].map(([key, icon]) => (
                      <button
                        key={key}
                        type="button"
                        role="radio"
                        aria-checked={form.target === key}
                        className={`${styles.scheduleTarget} ${form.target === key ? styles.scheduleTargetOn : ""}`}
                        onClick={() => setForm((prev) => ({ ...prev, target: key }))}
                      >
                        <Icon icon={icon} aria-hidden />
                        {tt[key]}
                      </button>
                    ))}
                  </div>
                  {form.target !== "all" ? (
                    <select
                      className={periodStyles.fieldInput}
                      value={form.target === "client" ? form.clientId : form.agentId}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          [prev.target === "client" ? "clientId" : "agentId"]: e.target.value,
                        }))
                      }
                    >
                      <option value="">
                        {form.target === "client" ? tt.pickClient : tt.pickAgent}
                      </option>
                      {targetOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
                <label className={periodStyles.field}>
                  <span className={periodStyles.fieldLabel}>{modal.recipients}</span>
                  <input
                    className={periodStyles.fieldInput}
                    value={form.recipients}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        recipients: e.target.value,
                      }))
                    }
                    placeholder={modal.recipientsPlaceholder}
                  />
                </label>
                <div className={styles.scheduleGrid}>
                  <label className={periodStyles.field}>
                    <span className={periodStyles.fieldLabel}>{modal.period}</span>
                    <select
                      className={periodStyles.fieldInput}
                      value={form.periodPreset}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          periodPreset: e.target.value,
                        }))
                      }
                    >
                      {["7d", "30d", "90d", "365d", "ytd"].map((key) => (
                        <option key={key} value={key}>
                          {copy.periods[key]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={periodStyles.field}>
                    <span className={periodStyles.fieldLabel}>{modal.frequency}</span>
                    <select
                      className={periodStyles.fieldInput}
                      value={form.frequency}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          frequency: e.target.value,
                        }))
                      }
                    >
                      <option value="daily">{modal.freqDaily}</option>
                      <option value="weekly">{modal.freqWeekly}</option>
                      <option value="monthly">{modal.freqMonthly}</option>
                    </select>
                  </label>
                  <label className={periodStyles.field}>
                    <span className={periodStyles.fieldLabel}>{modal.hour}</span>
                    <input
                      type="number"
                      min="0"
                      max="23"
                      className={periodStyles.fieldInput}
                      value={form.sendHour}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          sendHour: e.target.value,
                        }))
                      }
                    />
                  </label>
                  {form.frequency === "weekly" ? (
                    <label className={periodStyles.field}>
                      <span className={periodStyles.fieldLabel}>{modal.weekday}</span>
                      <select
                        className={periodStyles.fieldInput}
                        value={form.weekday}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            weekday: Number(e.target.value),
                          }))
                        }
                      >
                        {weekdayOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  {form.frequency === "monthly" ? (
                    <label className={periodStyles.field}>
                      <span className={periodStyles.fieldLabel}>{modal.monthday}</span>
                      <input
                        type="number"
                        min="1"
                        max="28"
                        className={periodStyles.fieldInput}
                        value={form.monthday}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            monthday: e.target.value,
                          }))
                        }
                      />
                    </label>
                  ) : null}
                </div>
                <div className={styles.categoryChecks}>
                  {CATEGORY_KEYS.map((key) => (
                    <label key={key} className={styles.categoryCheck}>
                      <input
                        type="checkbox"
                        checked={form.categories.includes(key)}
                        onChange={() => toggleCategory(key)}
                      />
                      {copy.tabs[key]}
                    </label>
                  ))}
                </div>
                <label className={styles.categoryCheck}>
                  <input
                    type="checkbox"
                    checked={form.enabled}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        enabled: e.target.checked,
                      }))
                    }
                  />
                  {modal.enabled}
                </label>
                <div className={styles.scheduleFormActions}>
                  <button
                    type="button"
                    className={periodStyles.applyBtn}
                    onClick={handleSave}
                    disabled={saving}
                  >
                    {saving ? modal.saving : editingId ? modal.save : modal.create}
                  </button>
                </div>
              </section>
            ) : null}

            <section className={periodStyles.section}>
              <div className={styles.scheduleSectionHead}>
                <h3 className={periodStyles.sectionTitle}>{modal.listTitle}</h3>
                {!formOpen ? (
                  <button
                    type="button"
                    className={`${periodStyles.applyBtn} ${styles.scheduleCreateBtn}`}
                    onClick={startCreate}
                    disabled={busy}
                  >
                    <Icon icon="mdi:plus" aria-hidden />
                    {modal.create}
                  </button>
                ) : null}
              </div>
              {loading ? (
                <p className={styles.emptyHint}>{modal.loading}</p>
              ) : schedules.length === 0 ? (
                <p className={styles.emptyHint}>{modal.empty}</p>
              ) : (
                <div className={styles.scheduleList}>
                  {schedules.map((item) => {
                    const testing = testingId === item.id;
                    return (
                      <article
                        key={item.id}
                        className={`${styles.scheduleCard} ${item.enabled === false ? styles.scheduleCardOff : ""} ${editingId === item.id ? styles.scheduleCardEditing : ""}`.trim()}
                      >
                        <div
                          className={`${styles.scheduleCardMain} ${styles.scheduleCardClickable}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => !busy && startEdit(item)}
                          onKeyDown={(e) => {
                            if ((e.key === "Enter" || e.key === " ") && !busy) {
                              e.preventDefault();
                              startEdit(item);
                            }
                          }}
                          title={modal.edit}
                        >
                          <div className={styles.scheduleCardTitleRow}>
                            <strong>{item.name}</strong>
                            <span
                              className={`${styles.scheduleBadge} ${item.enabled === false ? styles.scheduleBadgeOff : ""}`}
                            >
                              {item.enabled === false ? modal.inactive : modal.active}
                            </span>
                          </div>
                          <p className={styles.scheduleTargetLine}>
                            <Icon
                              icon={
                                item.clientId
                                  ? "mdi:domain"
                                  : item.agentId
                                    ? "mdi:account-hard-hat-outline"
                                    : "mdi:earth"
                              }
                              aria-hidden
                            />
                            {item.clientId
                              ? item.clientName || tt.client
                              : item.agentId
                                ? item.agentName || tt.agent
                                : tt.all}
                            {editingId === item.id ? <em> · {tt.editing}</em> : null}
                          </p>
                          <p>{item.recipients}</p>
                          <p className={styles.scheduleMeta}>
                            {modal.frequencies?.[item.frequency] || item.frequency}
                            {" · "}
                            {copy.periods[item.periodPreset] || item.periodPreset}
                            {item.nextRunAt
                              ? ` · ${modal.nextRun} ${formatters?.formatDateTime(item.nextRunAt)}`
                              : ""}
                            {item.lastSentAt
                              ? ` · ${modal.lastSent} ${formatters?.formatDateTime(item.lastSentAt)}`
                              : ""}
                          </p>
                          {item.lastError ? (
                            <p className={periodStyles.error}>{item.lastError}</p>
                          ) : null}
                        </div>
                        <div className={styles.scheduleCardActions}>
                          <button
                            type="button"
                            className={styles.iconAction}
                            onClick={() => handleToggle(item)}
                            disabled={busy}
                            title={item.enabled === false ? tt.toggleOn : tt.toggleOff}
                            aria-label={item.enabled === false ? tt.toggleOn : tt.toggleOff}
                          >
                            <Icon
                              icon={
                                item.enabled === false
                                  ? "mdi:play-circle-outline"
                                  : "mdi:pause-circle-outline"
                              }
                            />
                          </button>
                          <button
                            type="button"
                            className={styles.iconAction}
                            onClick={() => handleTest(item)}
                            disabled={busy}
                            title={modal.test}
                            aria-label={modal.test}
                          >
                            <Icon
                              icon={testing ? "mdi:loading" : "mdi:email-fast-outline"}
                              className={testing ? styles.spinner : undefined}
                            />
                          </button>
                          <button
                            type="button"
                            className={styles.iconAction}
                            onClick={() => startEdit(item)}
                            disabled={busy}
                            title={modal.edit}
                            aria-label={modal.edit}
                          >
                            <Icon icon="mdi:pencil-outline" />
                          </button>
                          <button
                            type="button"
                            className={`${styles.iconAction} ${styles.iconActionDanger}`}
                            onClick={() => setDeleteId(item.id)}
                            disabled={busy}
                            title={modal.delete}
                            aria-label={modal.delete}
                          >
                            <Icon icon="mdi:delete-outline" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
      <ConfirmModal
        open={Boolean(deleteId)}
        variant="danger"
        title={modal.deleteTitle}
        message={(modal.deleteMessage || "").replace("{name}", deleteTarget?.name || "")}
        confirmLabel={modal.delete}
        loading={deleting}
        onClose={() => !deleting && setDeleteId(null)}
        onConfirm={handleDelete}
      />
    </>,
    document.body,
  );
}
