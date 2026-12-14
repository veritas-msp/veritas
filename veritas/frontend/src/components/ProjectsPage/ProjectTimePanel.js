import { useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { updateProject } from "../../api/projects";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import TimeEntriesPanel from "../shared/ActionPlan/TimeEntriesPanel";
import enterpriseStyles from "../EnterprisesPage/EnterpriseDetailPage.module.css";
import styles from "./Projects.module.css";
import { formatProjects } from "./projectsI18n";
import { formatHours } from "./projectUtils";

/** Time & budget: spent vs budget KPIs, time entries and internal notes (stored in `management`). */
export default function ProjectTimePanel({ project, copy, canEdit, onProjectChange }) {
  const locale = useAppLocale();
  const t = copy.detail.time;
  const management = project?.management || { notes: "", timeEntries: [], checklist: [] };
  const [notes, setNotes] = useState(management.notes || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNotes(project?.management?.notes || "");
  }, [project?.id, project?.management?.notes]);

  const persist = useCallback(
    async (nextManagement) => {
      setSaving(true);
      try {
        const saved = await updateProject(project.id, { management: nextManagement });
        onProjectChange?.(saved);
        return saved;
      } catch (error) {
        toast.error(error?.message || t.saveError);
        throw error;
      } finally {
        setSaving(false);
      }
    },
    [project?.id, onProjectChange, t.saveError],
  );

  const spent = Number(project?.spent_hours) || 0;
  const budget = Number(project?.budget_hours) || 0;
  const planned = Number(project?.planned_hours) || 0;
  const amount = project?.budget_amount != null ? Number(project.budget_amount) : null;
  const delta = budget - spent;
  const budgetPct = budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0;
  const formatAmount = (value) => {
    if (value == null || Number.isNaN(value)) return t.noBudget;
    return `${value.toLocaleString(locale, { maximumFractionDigits: 2 })} €`;
  };

  return (
    <div className={styles.timeRoot}>
      <div className={styles.timeKpis} role="list">
        <div role="listitem" className={styles.kpiCard}>
          <span className={styles.kpiIcon} aria-hidden>
            <Icon icon="mdi:timer-outline" />
          </span>
          <span className={styles.kpiText}>
            <strong className={styles.kpiValue}>{formatHours(spent)} h</strong>
            <span className={styles.kpiLabel}>{t.spent}</span>
          </span>
        </div>
        <div
          role="listitem"
          className={`${styles.kpiCard} ${budget > 0 && delta < 0 ? styles.kpiCardWarn : ""}`.trim()}
        >
          <span className={styles.kpiIcon} aria-hidden>
            <Icon icon="mdi:scale-balance" />
          </span>
          <span className={styles.kpiText}>
            <strong className={styles.kpiValue}>
              {budget > 0 ? `${formatHours(budget)} h` : t.noBudget}
            </strong>
            <span className={styles.kpiLabel}>
              {t.budget}
              {budget > 0
                ? ` · ${
                    delta >= 0
                      ? formatProjects(t.remaining, { hours: formatHours(delta) })
                      : formatProjects(t.over, { hours: formatHours(-delta) })
                  }`
                : ""}
            </span>
          </span>
          {budget > 0 ? (
            <span className={styles.kpiBar} aria-hidden>
              <span
                className={`${styles.kpiBarFill} ${delta < 0 ? styles.kpiBarFillWarn : ""}`.trim()}
                style={{ width: `${budgetPct}%` }}
              />
            </span>
          ) : null}
        </div>
        <div role="listitem" className={styles.kpiCard}>
          <span className={styles.kpiIcon} aria-hidden>
            <Icon icon="mdi:calendar-clock" />
          </span>
          <span className={styles.kpiText}>
            <strong className={styles.kpiValue}>{formatHours(planned)} h</strong>
            <span className={styles.kpiLabel}>{t.planned}</span>
          </span>
        </div>
        <div role="listitem" className={styles.kpiCard}>
          <span className={styles.kpiIcon} aria-hidden>
            <Icon icon="mdi:cash-multiple" />
          </span>
          <span className={styles.kpiText}>
            <strong className={styles.kpiValue}>{formatAmount(amount)}</strong>
            <span className={styles.kpiLabel}>{t.amount}</span>
          </span>
        </div>
      </div>

      <div className={styles.timeGrid}>
        <section className={`${enterpriseStyles.panel} ${styles.fillPanel}`.trim()}>
          <div className={enterpriseStyles.panelHeader}>
            <h2 className={enterpriseStyles.panelTitle}>
              <Icon
                icon="mdi:timer-outline"
                className={enterpriseStyles.panelTitleIcon}
                aria-hidden
              />
              {t.timeTitle}
            </h2>
          </div>
          <div className={`${enterpriseStyles.panelBody} ${styles.fillPanelBody}`.trim()}>
            <TimeEntriesPanel
              entries={management.timeEntries}
              onChange={(timeEntries) => persist({ ...management, timeEntries })}
              saving={saving}
              copy={copy.detail.management}
              canEdit={canEdit}
            />
          </div>
        </section>

        <section className={`${enterpriseStyles.panel} ${styles.fillPanel}`.trim()}>
          <div className={enterpriseStyles.panelHeader}>
            <h2 className={enterpriseStyles.panelTitle}>
              <Icon
                icon="mdi:note-text-outline"
                className={enterpriseStyles.panelTitleIcon}
                aria-hidden
              />
              {t.notesTitle}
            </h2>
          </div>
          <div className={`${enterpriseStyles.panelBody} ${styles.fillPanelBody}`.trim()}>
            <textarea
              className={styles.notesArea}
              value={notes}
              placeholder={t.notesPlaceholder}
              onChange={(event) => setNotes(event.target.value)}
              disabled={!canEdit || saving}
              maxLength={20000}
            />
            {canEdit ? (
              <div className={styles.notesActions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={saving || notes === (management.notes || "")}
                  onClick={async () => {
                    try {
                      await persist({ ...management, notes });
                      toast.success(t.notesSaved);
                    } catch {}
                  }}
                >
                  <Icon icon="mdi:content-save-outline" aria-hidden />
                  {t.saveNotes}
                </button>
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
