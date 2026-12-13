/**
 * Onglet « Rapport » d'une campagne MFA : bilan éditable, aperçu paginé du document,
 * export PDF, publication dans les documents du client et envoi par e-mail.
 */
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "@iconify/react";
import {
  UiKitAlert,
  UiKitButton,
  UiKitEmptyState,
  UiKitField,
  UiKitInput,
  UiKitTextarea,
} from "../../UiKit";
import { addCampaignEvent, updateCampaign } from "../../../api/campaigns";
import { sendReportPdfByEmail } from "../../../api/reporting/reportEmail";
import { useAppFormatters, useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { exportBrandedReportPdfFromElement } from "../../ReportsPage/exportBrandedReportPdfFromElement";
import { uploadReportPdfToClientVault } from "../../../utils/clients/uploadReportToClientVault";
import { showError, showSuccess } from "../../../utils/toast";
import { campaignErrorMessage, getCampaignCopy } from "../campaignI18n";
import CampaignReportDocument from "./CampaignReportDocument";
import { getCampaignReportCopy, interpolate } from "./campaignReportI18n";
import {
  REPORT_PAGE_HEIGHT_PX,
  REPORT_PAGE_WIDTH_PX,
  buildDraftSummary,
  joinLines,
  normalizeClosingDraft,
  paginateCampaignReport,
  reportAvailability,
  resolveReportSnapshots,
  sanitizeFileName,
  splitLines,
} from "./campaignReportModel";
import styles from "./campaignReport.module.css";

const EMAIL_PATTERN = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
const MAX_RECIPIENTS = 20;

function toDraft(closing) {
  const normalized = normalizeClosingDraft(closing || {});
  return {
    summary: normalized.summary,
    decisions: joinLines(normalized.decisions),
    nextSteps: joinLines(normalized.nextSteps),
    enforcementApplied: normalized.enforcementApplied,
    enforcementDate: normalized.enforcementDate
      ? String(normalized.enforcementDate).slice(0, 10)
      : "",
  };
}

function fromDraft(draft) {
  return normalizeClosingDraft({
    summary: draft.summary,
    decisions: splitLines(draft.decisions),
    nextSteps: splitLines(draft.nextSteps),
    enforcementApplied: draft.enforcementApplied,
    enforcementDate: draft.enforcementApplied ? draft.enforcementDate || null : null,
  });
}

function parseRecipients(value) {
  return [
    ...new Set(
      String(value || "")
        .split(/[\s,;]+/)
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

function BusyIcon({ busy, icon }) {
  return (
    <Icon
      icon={busy ? "mdi:loading" : icon}
      className={busy ? styles.spin : undefined}
      aria-hidden
    />
  );
}

export default function CampaignReportTab({
  detail,
  usersData = null,
  canManage = false,
  onDetailChange,
  onEventsChange,
}) {
  const locale = useAppLocale();
  const { formatDate } = useAppFormatters();
  const shared = useMemo(() => getCampaignCopy(locale), [locale]);
  const rcopy = useMemo(() => getCampaignReportCopy(locale), [locale]);
  const t = rcopy.tab;
  const campaign = detail?.campaign || {};
  const clientName = campaign.client_name || "";

  const savedClosing = useMemo(
    () => normalizeClosingDraft(campaign.closing || {}),
    [campaign.closing],
  );
  const savedKey = JSON.stringify(savedClosing);
  const [draft, setDraft] = useState(() => toDraft(savedClosing));
  const currentClosing = useMemo(() => fromDraft(draft), [draft]);
  const dirty = JSON.stringify(currentClosing) !== savedKey;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Bilan rechargé (autre onglet, autre poste) : on suit, sauf saisie en cours.
  useEffect(() => {
    if (!dirtyRef.current) setDraft(toDraft(JSON.parse(savedKey)));
  }, [savedKey]);

  const previewClosing = useDeferredValue(currentClosing);
  const [busy, setBusy] = useState(null);
  const [visibleToClient, setVisibleToClient] = useState(false);
  const [sendForm, setSendForm] = useState(null);
  const [pages, setPages] = useState(1);
  const docRef = useRef(null);

  const availability = reportAvailability(detail);
  const { after, mode } = resolveReportSnapshots(detail);

  useLayoutEffect(() => {
    const root = docRef.current;
    if (!root || availability !== "ok") return undefined;
    const run = () => {
      paginateCampaignReport(root);
      setPages(Math.max(1, Math.ceil(root.scrollHeight / REPORT_PAGE_HEIGHT_PX)));
    };
    run();
    if (typeof ResizeObserver === "undefined") return undefined;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(run);
    });
    observer.observe(root);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [availability, detail, usersData, previewClosing, locale]);

  const fileBase = useMemo(
    () =>
      sanitizeFileName(
        interpolate(t.fileName, {
          client: clientName || campaign.name || "client",
          date: new Date().toISOString().slice(0, 10),
        }),
      ),
    [t.fileName, clientName, campaign.name],
  );

  const renderPdf = useCallback(
    async (asBlob) => {
      paginateCampaignReport(docRef.current);
      return exportBrandedReportPdfFromElement(docRef.current, {
        asBlob,
        fileName: `${fileBase}.pdf`,
        documentTitle: `${rcopy.doc.reportLabel} — ${campaign.name || ""}`,
      });
    },
    [fileBase, rcopy.doc.reportLabel, campaign.name],
  );

  const logEvent = async (type, payload) => {
    try {
      const result = await addCampaignEvent(campaign.id, { type, payload });
      if (result?.events) onEventsChange?.(result.events);
    } catch (error) {
      console.warn("Campaign report event:", error);
    }
  };

  const handleDownload = async () => {
    setBusy("pdf");
    try {
      await renderPdf(false);
      showSuccess(t.pdfReady);
    } catch (error) {
      console.warn("Campaign report PDF:", error);
      showError(t.pdfError);
    } finally {
      setBusy(null);
    }
  };

  const handlePublish = async () => {
    setBusy("publish");
    try {
      const blob = await renderPdf(true);
      await uploadReportPdfToClientVault({
        blob,
        fileName: fileBase,
        clientId: campaign.client_id,
        clientName,
        description: interpolate(t.vaultDescription, { name: campaign.name || "" }),
        visibleToClient,
      });
      await logEvent("report_published", { fileName: `${fileBase}.pdf`, visibleToClient });
      showSuccess(t.published);
    } catch (error) {
      console.warn("Campaign report publish:", error);
      showError(t.publishError);
    } finally {
      setBusy(null);
    }
  };

  const openSendForm = () =>
    setSendForm({
      recipients: campaign.config?.communication?.contactEmail || "",
      subject: interpolate(t.defaultSubject, { client: clientName || campaign.name || "" }),
      message: t.defaultMessage,
      error: "",
    });

  const handleSend = async (event) => {
    event.preventDefault();
    const recipients = parseRecipients(sendForm.recipients);
    const invalid = recipients.filter((entry) => !EMAIL_PATTERN.test(entry));
    let error = "";
    if (!recipients.length) error = t.noRecipients;
    else if (invalid.length) error = interpolate(t.invalidRecipients, { list: invalid.join(", ") });
    else if (recipients.length > MAX_RECIPIENTS) error = t.tooManyRecipients;
    if (error) {
      setSendForm((form) => ({ ...form, error }));
      return;
    }
    setBusy("send");
    try {
      const blob = await renderPdf(true);
      await sendReportPdfByEmail({
        blob,
        fileName: `${fileBase}.pdf`,
        recipients,
        subject: sendForm.subject,
        message: sendForm.message,
      });
      await logEvent("report_sent", { fileName: `${fileBase}.pdf`, recipients: recipients.length });
      showSuccess(interpolate(t.sent, { count: recipients.length }));
      setSendForm(null);
    } catch (sendError) {
      showError(interpolate(t.sendError, { error: sendError?.message || "" }));
    } finally {
      setBusy(null);
    }
  };

  const handleSave = async () => {
    setBusy("save");
    try {
      const next = await updateCampaign(campaign.id, { closing: currentClosing });
      dirtyRef.current = false;
      if (next?.campaign) {
        setDraft(toDraft(next.campaign.closing));
        onDetailChange?.(next);
      }
      showSuccess(t.saved);
    } catch (error) {
      showError(error?.code ? campaignErrorMessage(error, shared) : t.saveError);
    } finally {
      setBusy(null);
    }
  };

  const handleDraftSummary = () => {
    const text = buildDraftSummary({
      detail,
      closing: currentClosing,
      reportCopy: rcopy,
      sharedCopy: shared,
      formatDate,
    });
    if (text) setDraft((value) => ({ ...value, summary: text }));
  };

  const update = (key) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setDraft((current) => ({ ...current, [key]: value }));
  };

  if (availability !== "ok") {
    const legacy = availability === "legacy";
    return (
      <div className={styles.emptyWrap}>
        <UiKitEmptyState
          icon={legacy ? "mdi:file-clock-outline" : "mdi:file-chart-outline"}
          title={legacy ? t.legacyTitle : t.emptyTitle}
          text={legacy ? t.legacyText : t.emptyText}
        />
      </div>
    );
  }

  const readOnly = !canManage;
  const anyBusy = Boolean(busy);

  return (
    <div className={styles.tabLayout}>
      <aside className={styles.side}>
        <section className={styles.panel} aria-labelledby="campaign-report-closing">
          <header className={styles.panelHead}>
            <h3 id="campaign-report-closing">
              <Icon icon="mdi:clipboard-check-outline" aria-hidden />
              {t.closingTitle}
            </h3>
            {dirty && !readOnly ? <span className={styles.unsaved}>{t.unsaved}</span> : null}
          </header>
          <p className={styles.panelHint}>{readOnly ? t.readOnly : t.closingHint}</p>
          <UiKitField label={t.summary} htmlFor="campaign-report-summary">
            <UiKitTextarea
              id="campaign-report-summary"
              rows={7}
              value={draft.summary}
              placeholder={t.summaryPlaceholder}
              onChange={update("summary")}
              disabled={readOnly}
            />
          </UiKitField>
          {!readOnly ? (
            <UiKitButton
              variant="ghost"
              icon="mdi:auto-fix"
              onClick={handleDraftSummary}
              title={t.draftTitle}
              className={styles.inlineAction}
            >
              {t.draft}
            </UiKitButton>
          ) : null}
          <UiKitField
            label={t.decisions}
            hint={t.decisionsHint}
            htmlFor="campaign-report-decisions"
          >
            <UiKitTextarea
              id="campaign-report-decisions"
              rows={3}
              value={draft.decisions}
              onChange={update("decisions")}
              disabled={readOnly}
            />
          </UiKitField>
          <UiKitField label={t.nextSteps} hint={t.nextStepsHint} htmlFor="campaign-report-next">
            <UiKitTextarea
              id="campaign-report-next"
              rows={3}
              value={draft.nextSteps}
              onChange={update("nextSteps")}
              disabled={readOnly}
            />
          </UiKitField>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={draft.enforcementApplied}
              onChange={update("enforcementApplied")}
              disabled={readOnly}
            />
            {t.enforcementApplied}
          </label>
          {draft.enforcementApplied ? (
            <UiKitField label={t.enforcementDate} htmlFor="campaign-report-enforcement-date">
              <UiKitInput
                id="campaign-report-enforcement-date"
                type="date"
                size="m"
                value={draft.enforcementDate}
                onChange={update("enforcementDate")}
                disabled={readOnly}
              />
            </UiKitField>
          ) : null}
          {!readOnly ? (
            <div className={styles.panelActions}>
              <UiKitButton variant="primary" onClick={handleSave} disabled={!dirty || anyBusy}>
                <BusyIcon busy={busy === "save"} icon="mdi:content-save-outline" />
                {busy === "save" ? t.saving : t.save}
              </UiKitButton>
              {dirty ? (
                <UiKitButton
                  variant="ghost"
                  onClick={() => setDraft(toDraft(savedClosing))}
                  disabled={anyBusy}
                >
                  {t.discard}
                </UiKitButton>
              ) : null}
            </div>
          ) : null}
        </section>

        <section className={styles.panel} aria-labelledby="campaign-report-share">
          <header className={styles.panelHead}>
            <h3 id="campaign-report-share">
              <Icon icon="mdi:share-variant-outline" aria-hidden />
              {t.actionsTitle}
            </h3>
          </header>
          <div className={styles.shareActions}>
            <UiKitButton variant="primary" onClick={handleDownload} disabled={anyBusy}>
              <BusyIcon busy={busy === "pdf"} icon="mdi:file-pdf-box" />
              {busy === "pdf" ? t.generating : t.download}
            </UiKitButton>
            {canManage ? (
              <>
                <UiKitButton onClick={handlePublish} disabled={anyBusy || !campaign.client_id}>
                  <BusyIcon busy={busy === "publish"} icon="mdi:folder-upload-outline" />
                  {busy === "publish" ? t.publishing : t.publish}
                </UiKitButton>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={visibleToClient}
                    onChange={(event) => setVisibleToClient(event.target.checked)}
                    disabled={anyBusy}
                  />
                  {t.visibleToClient}
                </label>
                <UiKitButton
                  onClick={sendForm ? () => setSendForm(null) : openSendForm}
                  disabled={anyBusy}
                >
                  <Icon icon="mdi:email-outline" aria-hidden />
                  {t.send}
                </UiKitButton>
              </>
            ) : null}
          </div>
          {sendForm ? (
            <form className={styles.sendForm} onSubmit={handleSend} noValidate>
              <UiKitField label={t.recipients} hint={t.recipientsHint} htmlFor="campaign-report-to">
                <UiKitInput
                  id="campaign-report-to"
                  size="m"
                  value={sendForm.recipients}
                  onChange={(event) =>
                    setSendForm((form) => ({ ...form, recipients: event.target.value, error: "" }))
                  }
                  autoComplete="off"
                />
              </UiKitField>
              <UiKitField label={t.subject} htmlFor="campaign-report-subject">
                <UiKitInput
                  id="campaign-report-subject"
                  size="m"
                  value={sendForm.subject}
                  onChange={(event) =>
                    setSendForm((form) => ({ ...form, subject: event.target.value }))
                  }
                />
              </UiKitField>
              <UiKitField label={t.message} htmlFor="campaign-report-message">
                <UiKitTextarea
                  id="campaign-report-message"
                  rows={6}
                  value={sendForm.message}
                  onChange={(event) =>
                    setSendForm((form) => ({ ...form, message: event.target.value }))
                  }
                />
              </UiKitField>
              {sendForm.error ? (
                <p className={styles.formError} role="alert">
                  {sendForm.error}
                </p>
              ) : null}
              <div className={styles.panelActions}>
                <UiKitButton type="submit" variant="primary" disabled={anyBusy}>
                  <BusyIcon busy={busy === "send"} icon="mdi:send-outline" />
                  {busy === "send" ? t.sending : t.confirmSend}
                </UiKitButton>
                <UiKitButton variant="ghost" onClick={() => setSendForm(null)} disabled={anyBusy}>
                  {t.cancel}
                </UiKitButton>
              </div>
            </form>
          ) : null}
        </section>
      </aside>

      <div className={styles.previewColumn}>
        {mode === "provisional" ? (
          <UiKitAlert tone="warn" icon="mdi:progress-clock" role="status">
            {interpolate(t.provisional, { date: formatDate(after?.capturedAt) })}
          </UiKitAlert>
        ) : mode === "diagnostic" ? (
          <UiKitAlert tone="info" icon="mdi:stethoscope" role="status">
            {t.diagnostic}
          </UiKitAlert>
        ) : null}
        <div className={styles.previewArea}>
          <div className={styles.previewHead}>
            <Icon icon="mdi:eye-outline" aria-hidden />
            {t.preview}
            <span>· {interpolate(t.pages, { count: pages })}</span>
          </div>
          <div className={styles.paper} style={{ width: REPORT_PAGE_WIDTH_PX }}>
            {Array.from({ length: Math.max(0, pages - 1) }, (_, index) => (
              <div
                key={index}
                className={styles.pageBreak}
                style={{ top: (index + 1) * REPORT_PAGE_HEIGHT_PX }}
                aria-hidden
              >
                <span>{index + 2}</span>
              </div>
            ))}
            <CampaignReportDocument
              ref={docRef}
              detail={detail}
              usersData={usersData}
              closing={previewClosing}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
