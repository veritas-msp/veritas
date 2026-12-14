import { useCallback, useMemo, useState } from "react";
import {
  getCampaignSteps,
  createCampaignStep,
  updateCampaignStep,
  deleteCampaignStep,
  updateClientCampaign,
  reorderCampaignSteps,
} from "../../api/campaigns";
import CampaignEmailModal from "./CampaignEmailModal";
import ActionPlanSteps from "../shared/ActionPlan/ActionPlanSteps";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { getCyberModalsCopy } from "./cyberModalsI18n";
import { getCampaignDetailCopy } from "./campaignDetailI18n";
import { MailIcon } from "../Misc/Icons/AppIcons";

const COMMUNICATION_STEP_NAMES = new Set([
  "Communication orale puis écrite au client",
  "Oral then written communication to the client",
  "Mündliche und anschließend schriftliche Kommunikation mit dem Kunden",
  "Comunicazione orale e poi scritta al cliente",
  "Comunicación oral y luego escrita al cliente",
]);

/** Campaign phases: the shared action plan wired to the campaign API. */
export default function CampaignSteps({
  campaign,
  clientId,
  onCampaignUpdate,
  onStepsCountUpdate,
  embedded = false,
  fill = false,
  copy,
}) {
  const locale = useAppLocale();
  const localCopy = useMemo(() => getCampaignDetailCopy(locale), [locale]);
  const detailCopy = copy || localCopy;
  const stepsCopy = detailCopy.steps;
  const cyberCopy = useMemo(() => getCyberModalsCopy(locale), [locale]);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedStepForEmail, setSelectedStepForEmail] = useState(null);
  const campaignId = campaign?.id;

  const api = useMemo(
    () => ({
      list: () => getCampaignSteps(clientId, campaignId),
      create: (data) => createCampaignStep(clientId, campaignId, data),
      update: (stepId, data) => updateCampaignStep(clientId, campaignId, stepId, data),
      remove: (stepId) => deleteCampaignStep(clientId, campaignId, stepId),
      reorder: (stepOrders) => reorderCampaignSteps(clientId, campaignId, stepOrders),
    }),
    [clientId, campaignId],
  );

  const handleProgressChange = useCallback(
    async (_list, progress) => {
      if (!campaign || campaign.global_progress === progress) return;
      try {
        await updateClientCampaign(clientId, campaign.id, {
          global_progress: progress,
        });
        if (onCampaignUpdate) onCampaignUpdate();
      } catch {
        // ignore progress sync errors
      }
    },
    [campaign, clientId, onCampaignUpdate],
  );

  const handleStepsChange = useCallback(
    (list) => {
      if (onStepsCountUpdate) onStepsCountUpdate(list.length);
    },
    [onStepsCountUpdate],
  );

  const renderStepActions = useCallback(
    (step, index, buttonClassName) =>
      index > 0 && COMMUNICATION_STEP_NAMES.has(step.name) ? (
        <button
          type="button"
          className={buttonClassName}
          onClick={() => setSelectedStepForEmail(step)}
          title={stepsCopy.sendEmail}
          aria-label={stepsCopy.sendEmail}
        >
          <MailIcon />
        </button>
      ) : null,
    [stepsCopy.sendEmail],
  );

  if (!campaign || !clientId) return null;

  return (
    <>
      <ActionPlanSteps
        key={`${clientId}-${campaignId}`}
        api={api}
        reloadKey={reloadKey}
        copy={detailCopy}
        confirmDeleteMessage={cyberCopy.deleteCampaignStep}
        onStepsChange={handleStepsChange}
        onProgressChange={handleProgressChange}
        renderStepActions={renderStepActions}
        embedded={embedded}
        fill={fill}
      />
      {selectedStepForEmail && (
        <CampaignEmailModal
          step={selectedStepForEmail}
          campaign={campaign}
          clientId={clientId}
          campaignId={campaign.id}
          copy={detailCopy}
          onClose={() => setSelectedStepForEmail(null)}
          onEmailSent={() => {
            setSelectedStepForEmail(null);
            setReloadKey((key) => key + 1);
          }}
        />
      )}
    </>
  );
}
