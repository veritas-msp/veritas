import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { UiKitButton } from "../../UiKit";
import ConfirmModal from "../../Misc/ConfirmModal/ConfirmModal";
import { useAppFormatters } from "../../../hooks/useAppGeneralSettings";
import { showError, showSuccess } from "../../../utils/toast";
import { fetchUsers } from "../../../api/platform/users";
import {
  createCampaignStep,
  deleteCampaignStep,
  reorderCampaignSteps,
  updateCampaignStep,
} from "../../../api/campaigns";
import { DetailDrawer, Section, integrationDetailStyles as kit } from "../../IntegrationDetail";
import { campaignErrorMessage, interpolate } from "../campaignI18n";
import { STEP_KIND_ICONS, stepKind } from "../campaignModel";
import styles from "./campaignDetail.module.css";

const KINDS = Object.keys(STEP_KIND_ICONS);

function toLocalInput(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function StepForm({ step, users, copy, shared, onCancel, onSave, saving }) {
  const f = copy.plan.form;
  const [form, setForm] = useState(() => ({
    name: step?.name || "",
    kind: stepKind(step),
    start_at: toLocalInput(step?.start_at),
    end_at: toLocalInput(step?.end_at),
    duration_hours: step?.duration_hours ?? "",
    notes: step?.notes || "",
    assigned_user_ids: (step?.assignees || []).map((a) => a.id),
  }));
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const toggleAssignee = (id) =>
    setForm((prev) => ({
      ...prev,
      assigned_user_ids: prev.assigned_user_ids.includes(id)
        ? prev.assigned_user_ids.filter((value) => value !== id)
        : [...prev.assigned_user_ids, id],
    }));
  const submit = (event) => {
    event.preventDefault();
    if (!form.name.trim()) return;
    onSave({
      name: form.name.trim(),
      kind: form.kind === "custom" ? null : form.kind,
      start_at: fromLocalInput(form.start_at),
      end_at: fromLocalInput(form.end_at),
      duration_hours: form.duration_hours === "" ? null : Number(form.duration_hours),
      notes: form.notes,
      assigned_user_ids: form.assigned_user_ids,
    });
  };
  return (
    <form className={styles.form} onSubmit={submit}>
      <label className={styles.field}>
        {f.name}
        <input
          className={styles.input}
          value={form.name}
          onChange={set("name")}
          required
          maxLength={255}
        />
      </label>
      <label className={styles.field}>
        {f.kind}
        <select className={styles.select} value={form.kind} onChange={set("kind")}>
          {KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {shared.stepKinds[kind]}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.formRow}>
        <label className={styles.field}>
          {f.start}
          <input
            type="datetime-local"
            className={styles.input}
            value={form.start_at}
            onChange={set("start_at")}
          />
        </label>
        <label className={styles.field}>
          {f.end}
          <input
            type="datetime-local"
            className={styles.input}
            value={form.end_at}
            onChange={set("end_at")}
          />
        </label>
        <label className={styles.field}>
          {f.duration}
          <input
            type="number"
            min="0"
            step="0.5"
            className={styles.input}
            value={form.duration_hours}
            onChange={set("duration_hours")}
          />
        </label>
      </div>
      {users.length ? (
        <div className={styles.field}>
          {f.assignees}
          <div className={styles.checkList}>
            {users.map((user) => (
              <label key={user.id} className={styles.checkOption}>
                <input
                  type="checkbox"
                  checked={form.assigned_user_ids.includes(String(user.id))}
                  onChange={() => toggleAssignee(String(user.id))}
                />
                {user.username || user.email}
              </label>
            ))}
          </div>
        </div>
      ) : null}
      <label className={styles.field}>
        {f.notes}
        <textarea
          className={styles.textarea}
          value={form.notes}
          onChange={set("notes")}
          maxLength={4000}
        />
      </label>
      <div className={styles.formActions}>
        <UiKitButton variant="ghost" onClick={onCancel} disabled={saving}>
          {f.cancel}
        </UiKitButton>
        <UiKitButton variant="primary" type="submit" disabled={saving || !form.name.trim()}>
          {f.save}
        </UiKitButton>
      </div>
    </form>
  );
}

export default function CampaignPlanTab({
  copy,
  shared,
  campaign,
  steps,
  canManage,
  onStepsChange,
}) {
  const { formatDateTime } = useAppFormatters();
  const [users, setUsers] = useState([]);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [saving, setSaving] = useState(false);
  const done = steps.filter((step) => step.completed).length;
  const p = copy.plan;

  useEffect(() => {
    if (!canManage) return undefined;
    const controller = new AbortController();
    fetchUsers({ signal: controller.signal })
      .then((list) => setUsers(Array.isArray(list) ? list.filter((u) => u.active !== false) : []))
      .catch(() => {});
    return () => controller.abort();
  }, [canManage]);

  const sorted = useMemo(
    () => [...steps].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0)),
    [steps],
  );

  const call = async (task, { toast } = {}) => {
    setSaving(true);
    try {
      const result = await task();
      onStepsChange(result.steps);
      if (toast) showSuccess(toast);
      return true;
    } catch (err) {
      showError(campaignErrorMessage(err, shared));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const move = (index, offset) => {
    const target = index + offset;
    if (target < 0 || target >= sorted.length) return;
    const ids = sorted.map((step) => step.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    call(() => reorderCampaignSteps(campaign.id, ids));
  };

  const save = async (values) => {
    const ok = await call(
      () =>
        editing === "new"
          ? createCampaignStep(campaign.id, values)
          : updateCampaignStep(campaign.id, editing.id, values),
      { toast: p.saved },
    );
    if (ok) setEditing(null);
  };

  return (
    <div className={kit.stack}>
      <Section
        title={p.title}
        description={p.description}
        icon="mdi:format-list-checks"
        flush
        action={
          canManage ? (
            <UiKitButton variant="secondary" icon="mdi:plus" onClick={() => setEditing("new")}>
              {p.add}
            </UiKitButton>
          ) : null
        }
      >
        {sorted.length ? (
          <>
            <div className={styles.planProgress}>
              <span>{interpolate(p.progress, { done, total: sorted.length })}</span>
              <span className={styles.planProgressTrack} aria-hidden>
                <span
                  className={styles.planProgressFill}
                  style={{ width: `${Math.round((done / sorted.length) * 100)}%` }}
                />
              </span>
            </div>
            <ol className={styles.steps}>
              {sorted.map((step, index) => {
                const kind = stepKind(step);
                return (
                  <li
                    key={step.id}
                    className={`${styles.step} ${step.completed ? styles.stepDone : ""}`}
                  >
                    <button
                      type="button"
                      className={`${styles.stepCheck} ${step.completed ? styles.stepCheckDone : ""}`}
                      aria-pressed={step.completed}
                      aria-label={step.completed ? p.markTodo : p.markDone}
                      title={step.completed ? p.markTodo : p.markDone}
                      disabled={!canManage || saving}
                      onClick={() =>
                        call(() =>
                          updateCampaignStep(campaign.id, step.id, { completed: !step.completed }),
                        )
                      }
                    >
                      <Icon icon="mdi:check" aria-hidden />
                    </button>
                    <span className={styles.stepKind} title={shared.stepKinds[kind]} aria-hidden>
                      <Icon icon={STEP_KIND_ICONS[kind]} />
                    </span>
                    <div className={styles.stepMain}>
                      <span className={styles.stepName}>{step.name}</span>
                      <span className={styles.stepMeta}>
                        <span>{shared.stepKinds[kind]}</span>
                        {step.start_at || step.end_at ? (
                          <span>
                            <Icon icon="mdi:calendar-outline" aria-hidden />
                            {step.start_at ? formatDateTime(step.start_at) : "…"}
                            {step.end_at ? ` → ${formatDateTime(step.end_at)}` : ""}
                          </span>
                        ) : null}
                        {step.duration_hours ? (
                          <span>
                            <Icon icon="mdi:timer-outline" aria-hidden />
                            {step.duration_hours} h
                          </span>
                        ) : null}
                        <span>
                          <Icon icon="mdi:account-outline" aria-hidden />
                          {step.assignees?.length
                            ? step.assignees.map((a) => a.label).join(", ")
                            : p.unassigned}
                        </span>
                      </span>
                      {step.notes ? <p className={styles.stepNotes}>{step.notes}</p> : null}
                    </div>
                    {canManage ? (
                      <div className={styles.stepActions}>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          onClick={() => move(index, -1)}
                          disabled={index === 0 || saving}
                          aria-label={p.moveUp}
                          title={p.moveUp}
                        >
                          <Icon icon="mdi:chevron-up" aria-hidden />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          onClick={() => move(index, 1)}
                          disabled={index === sorted.length - 1 || saving}
                          aria-label={p.moveDown}
                          title={p.moveDown}
                        >
                          <Icon icon="mdi:chevron-down" aria-hidden />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          onClick={() => setEditing(step)}
                          aria-label={p.edit}
                          title={p.edit}
                        >
                          <Icon icon="mdi:pencil-outline" aria-hidden />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          onClick={() => setDeleting(step)}
                          aria-label={p.delete}
                          title={p.delete}
                        >
                          <Icon icon="mdi:trash-can-outline" aria-hidden />
                        </button>
                      </div>
                    ) : (
                      <span />
                    )}
                  </li>
                );
              })}
            </ol>
          </>
        ) : (
          <p className={kit.note}>{p.empty}</p>
        )}
      </Section>
      {editing ? (
        <DetailDrawer
          open
          onClose={() => !saving && setEditing(null)}
          icon={STEP_KIND_ICONS[stepKind(editing === "new" ? null : editing)]}
          title={editing === "new" ? p.form.titleNew : p.form.titleEdit}
          subtitle={campaign.name}
        >
          <StepForm
            step={editing === "new" ? null : editing}
            users={users}
            copy={copy}
            shared={shared}
            saving={saving}
            onCancel={() => setEditing(null)}
            onSave={save}
          />
        </DetailDrawer>
      ) : null}
      <ConfirmModal
        open={Boolean(deleting)}
        title={p.deleteTitle}
        message={deleting ? interpolate(p.deleteText, { name: deleting.name }) : ""}
        confirmLabel={p.delete}
        variant="danger"
        icon="mdi:trash-can-outline"
        loading={saving}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          const ok = await call(() => deleteCampaignStep(campaign.id, deleting.id));
          if (ok) setDeleting(null);
        }}
      />
    </div>
  );
}
