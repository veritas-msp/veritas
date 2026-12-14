import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { getCampaignSteps, updateClientCampaign } from "../../api/campaigns";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import enterpriseStyles from "../EnterprisesPage/EnterpriseDetailPage.module.css";
import { formatCampaignDetail } from "./campaignDetailI18n";
import CampaignSteps from "./CampaignSteps";
import TimeEntriesPanel from "../shared/ActionPlan/TimeEntriesPanel";
import styles from "./CampaignManagementPanel.module.css";

function normalizeManagement(raw) {
  const base = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    notes: typeof base.notes === "string" ? base.notes : "",
    timeEntries: Array.isArray(base.timeEntries) ? base.timeEntries : [],
    checklist: Array.isArray(base.checklist) ? base.checklist : [],
  };
}

export default function CampaignManagementPanel({
  campaign,
  clientId,
  copy,
  onCampaignUpdate,
  onStepsCountUpdate,
}) {
  const locale = useAppLocale();
  const mgmt = copy?.management || {};
  const [management, setManagement] = useState(() => normalizeManagement(campaign?.management));
  const [steps, setSteps] = useState([]);
  const [stepsRefreshKey, setStepsRefreshKey] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setManagement(normalizeManagement(campaign?.management));
  }, [campaign?.id, campaign?.management]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!clientId || !campaign?.id) {
        if (!cancelled) setSteps([]);
        return;
      }
      try {
        const list = await getCampaignSteps(clientId, campaign.id);
        if (!cancelled) setSteps(Array.isArray(list) ? list : []);
      } catch {
        if (!cancelled) setSteps([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clientId, campaign?.id, stepsRefreshKey]);

  const persistManagement = useCallback(
    async (nextManagement) => {
      if (!clientId || !campaign?.id) return;
      setSaving(true);
      try {
        await updateClientCampaign(clientId, campaign.id, { management: nextManagement });
        setManagement(nextManagement);
        onCampaignUpdate?.();
      } catch (error) {
        console.error("Error saving campaign management:", error);
        toast.error(error.message || mgmt.saveError);
        throw error;
      } finally {
        setSaving(false);
      }
    },
    [clientId, campaign?.id, onCampaignUpdate, mgmt.saveError],
  );

  const plannedHours = useMemo(
    () => steps.reduce((sum, step) => sum + (Number(step.duration_hours) || 0), 0),
    [steps],
  );
  const spentHours = useMemo(
    () => management.timeEntries.reduce((sum, entry) => sum + (Number(entry.hours) || 0), 0),
    [management.timeEntries],
  );

  const handleStepsChanged = useCallback(() => {
    setStepsRefreshKey((key) => key + 1);
    onCampaignUpdate?.();
  }, [onCampaignUpdate]);

  const handleTimeEntriesChange = useCallback(
    (timeEntries) => persistManagement({ ...management, timeEntries }),
    [management, persistManagement],
  );

  return (
    <div className={styles.root}>
      <div className={styles.kpiRow}>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>{mgmt.spentHours}</span>
          <strong className={styles.kpiValue}>
            {spentHours.toLocaleString(locale, { maximumFractionDigits: 1 })} h
          </strong>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>{mgmt.plannedHours}</span>
          <strong className={styles.kpiValue}>
            {plannedHours.toLocaleString(locale, { maximumFractionDigits: 1 })} h
          </strong>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>{mgmt.phasesLabel}</span>
          <strong className={styles.kpiValue}>
            {formatCampaignDetail(mgmt.phasesCount, {
              done: steps.filter((step) => step.completed).length,
              total: steps.length,
            })}
          </strong>
        </div>
      </div>

      <div className={styles.grid}>
        <section
          className={`${enterpriseStyles.panel} ${styles.panel} ${styles.phasesPanel}`.trim()}
        >
          <div className={`${enterpriseStyles.panelBody} ${styles.phasesBody}`.trim()}>
            <CampaignSteps
              campaign={campaign}
              clientId={clientId}
              onCampaignUpdate={handleStepsChanged}
              onStepsCountUpdate={onStepsCountUpdate}
              embedded={false}
              fill
              copy={copy}
            />
          </div>
        </section>

        <section className={`${enterpriseStyles.panel} ${styles.panel} ${styles.timePanel}`.trim()}>
          <div className={enterpriseStyles.panelHeader}>
            <h2 className={enterpriseStyles.panelTitle}>
              <Icon
                icon="mdi:timer-outline"
                className={enterpriseStyles.panelTitleIcon}
                aria-hidden
              />
              {mgmt.timeTitle}
            </h2>
          </div>
          <div
            className={`${enterpriseStyles.panelBody} ${styles.panelBody} ${styles.timeBody}`.trim()}
          >
            <TimeEntriesPanel
              entries={management.timeEntries}
              onChange={handleTimeEntriesChange}
              saving={saving}
              copy={mgmt}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
