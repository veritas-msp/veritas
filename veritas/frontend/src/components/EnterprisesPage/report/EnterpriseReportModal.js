import { Icon } from "@iconify/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { UiKitButton, uiKitLayoutsStyles as kit } from "../../UiKit";
import { showError, showSuccess } from "../../../utils/toast";
import formStyles from "../EnterpriseFormModal.module.css";
import {
  PRO_ONLY_REPORT_DOMAINS,
  REPORT_DOMAIN_IDS,
  generateEnterpriseReport,
} from "./generateEnterpriseReport";
import { downloadEnterpriseReportPdf } from "./downloadEnterpriseReport";
import { REPORT_PERIODS } from "./enterpriseReportModel";
import styles from "./EnterpriseReportModal.module.css";

const DOMAIN_ICONS = {
  support: "mdi:lifebuoy",
  infrastructure: "mdi:server-network",
  supervision: "mdi:monitor-eye",
  backup: "mdi:backup-restore",
  cyber: "mdi:shield-lock-outline",
  events: "mdi:calendar-month-outline",
  projects: "mdi:folder-star-outline",
};

const LEVEL_ICONS = {
  critical: "mdi:alert-octagon-outline",
  warning: "mdi:alert-outline",
  info: "mdi:information-outline",
};

const STATUS_CLASS = {
  critical: "toneCritical",
  warning: "toneWarning",
  ok: "toneOk",
  empty: "toneEmpty",
  info: "toneInfo",
};

function toneClass(status) {
  return styles[STATUS_CLASS[status] || "toneEmpty"];
}

/**
 * Rapport d'entreprise : options (période, domaines, IA, annexes), lecture des données, synthèse
 * avec points de vigilance à l'écran, puis PDF téléchargeable.
 */
export default function EnterpriseReportModal({
  open,
  client,
  copy,
  locale = "fr",
  aiAvailability = { available: false, reason: "unavailable" },
  isCommunity = false,
  pageData,
  onPrepare,
  onClose,
}) {
  const t = copy;
  const [periodId, setPeriodId] = useState("90d");
  const [domains, setDomains] = useState(() => new Set(REPORT_DOMAIN_IDS));
  const [useAi, setUseAi] = useState(false);
  const [withAnnexes, setWithAnnexes] = useState(false);
  const [phase, setPhase] = useState("options");
  const [step, setStep] = useState("prepare");
  const [report, setReport] = useState(null);
  const [aiError, setAiError] = useState("");
  const [runId, setRunId] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const pageDataRef = useRef(pageData);
  pageDataRef.current = pageData;
  const abortRef = useRef(null);
  const openRef = useRef(open);
  openRef.current = open;

  const availableDomains = useMemo(
    () => REPORT_DOMAIN_IDS.filter((id) => !(isCommunity && PRO_ONLY_REPORT_DOMAINS.has(id))),
    [isCommunity],
  );

  useEffect(() => {
    if (!open) return;
    setPhase("options");
    setReport(null);
    setAiError("");
    setUseAi(Boolean(aiAvailability.available));
    // À chaque ouverture : options par défaut, IA cochée quand elle est disponible.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the modal opens
  }, [open, client?.id]);

  // Le statut de l'IA arrive après l'ouverture : on coche l'option dès qu'elle est disponible.
  useEffect(() => {
    if (open) setUseAi(Boolean(aiAvailability.available));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follow availability only
  }, [aiAvailability.available]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // La collecte part après le rendu qui suit le chargement des onglets : pageData est à jour.
  useEffect(() => {
    if (!runId) return undefined;
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    (async () => {
      try {
        const result = await generateEnterpriseReport({
          client,
          pageData: pageDataRef.current,
          options: {
            periodId,
            domains: [...domains].filter((id) => availableDomains.includes(id)),
            useAi: useAi && aiAvailability.available,
            withAnnexes,
            isCommunity,
            locale,
          },
          onStep: (next) => !controller.signal.aborted && setStep(next),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setReport(result.report);
        setAiError(result.aiError || "");
        setPhase("result");
      } catch (err) {
        if (err?.name === "AbortError" || controller.signal.aborted) return;
        console.error("Enterprise report failed:", err);
        showError(t.error);
        setPhase("options");
      }
    })();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one run per runId
  }, [runId]);

  if (!open || !client) return null;

  const busy = phase === "loading";

  const toggleDomain = (id) => {
    setDomains((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleGenerate = async () => {
    if (busy) return;
    setPhase("loading");
    setStep("prepare");
    try {
      await onPrepare?.();
    } catch (err) {
      console.warn("Enterprise report: page data partially loaded", err);
    }
    if (!openRef.current) return;
    setRunId((id) => id + 1);
  };

  const handleDownload = async () => {
    if (!report || downloading) return;
    setDownloading(true);
    try {
      await downloadEnterpriseReportPdf(report);
      showSuccess(t.downloaded);
    } catch (err) {
      console.error("Enterprise report PDF failed:", err);
      showError(t.pdfError);
    } finally {
      setDownloading(false);
    }
  };

  const handleClose = () => {
    abortRef.current?.abort();
    onClose?.();
  };

  const selectedCount = [...domains].filter((id) => availableDomains.includes(id)).length;
  const aiReason =
    aiAvailability.reason === "disabled"
      ? t.aiDisabled
      : aiAvailability.available || aiAvailability.reason === "loading"
        ? ""
        : t.aiUnavailable;

  const renderOptions = () => (
    <div className={`${kit.contentFadeUp} ${styles.options}`}>
      <div className={formStyles.field}>
        <span className={formStyles.label}>{t.period}</span>
        <div className={styles.segmented} role="radiogroup" aria-label={t.period}>
          {REPORT_PERIODS.map((period) => (
            <button
              key={period.id}
              type="button"
              role="radio"
              aria-checked={periodId === period.id}
              className={`${styles.segment} ${periodId === period.id ? styles.segmentActive : ""}`}
              onClick={() => setPeriodId(period.id)}
            >
              {t.periods[period.id]}
            </button>
          ))}
        </div>
      </div>

      <div className={formStyles.field}>
        <span className={formStyles.label}>{t.domainsLabel}</span>
        <div className={styles.domainGrid}>
          {availableDomains.map((id) => {
            const checked = domains.has(id);
            return (
              <button
                key={id}
                type="button"
                aria-pressed={checked}
                className={`${styles.domainChip} ${checked ? styles.domainChipActive : ""}`}
                onClick={() => toggleDomain(id)}
              >
                <Icon icon={DOMAIN_ICONS[id]} aria-hidden />
                <span>{t.domains[id]}</span>
                <Icon
                  icon={checked ? "mdi:check-circle" : "mdi:checkbox-blank-circle-outline"}
                  className={styles.domainCheck}
                  aria-hidden
                />
              </button>
            );
          })}
        </div>
      </div>

      <div className={formStyles.field}>
        <span className={formStyles.label}>{t.aiLabel}</span>
        <label
          className={`${styles.switchRow} ${aiAvailability.available ? "" : styles.switchRowDisabled}`}
        >
          <span className={styles.switchText}>
            <span className={styles.switchTitle}>
              <Icon icon="mdi:creation-outline" aria-hidden />
              {t.aiToggle}
            </span>
            <span className={styles.switchHint}>{aiReason || t.aiHint}</span>
          </span>
          <input
            type="checkbox"
            className={formStyles.switchInput}
            checked={useAi && aiAvailability.available}
            disabled={!aiAvailability.available}
            onChange={(e) => setUseAi(e.target.checked)}
          />
          <span className={formStyles.switchTrack} aria-hidden>
            <span className={formStyles.switchThumb} />
          </span>
        </label>
      </div>

      {domains.has("cyber") ? (
        <div className={formStyles.field}>
          <span className={formStyles.label}>{t.annexLabel}</span>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={withAnnexes}
              onChange={(e) => setWithAnnexes(e.target.checked)}
            />
            <span>{t.annexToggle}</span>
          </label>
        </div>
      ) : null}
    </div>
  );

  const renderLoading = () => (
    <div className={styles.loading} role="status" aria-live="polite">
      <Icon icon="mdi:loading" className={formStyles.spinning} aria-hidden />
      <span>{t.steps[step] || t.steps.prepare}</span>
    </div>
  );

  const renderFinding = (entry, index, domainTitles) => (
    <li key={`${entry.domain}-${index}`} className={`${styles.finding} ${toneClass(entry.level)}`}>
      <Icon
        icon={LEVEL_ICONS[entry.level] || LEVEL_ICONS.info}
        className={styles.findingIcon}
        aria-hidden
      />
      <span className={styles.findingBody}>
        <span className={styles.findingTitle}>
          {domainTitles[entry.domain] ? (
            <span className={styles.findingDomain}>{domainTitles[entry.domain]} · </span>
          ) : null}
          {entry.title}
        </span>
        {entry.detail ? <span className={styles.findingDetail}>{entry.detail}</span> : null}
      </span>
      <span className={styles.findingLevel}>{t.levels[entry.level]}</span>
    </li>
  );

  const renderResult = () => {
    if (!report) return null;
    const domainTitles = Object.fromEntries(report.domains.map((d) => [d.id, d.title]));
    return (
      <div className={`${kit.contentFadeUp} ${styles.result}`}>
        <div className={styles.overall}>
          <span className={`${styles.statusPill} ${toneClass(report.status)}`}>
            {t.overall} : {t.status[report.status]}
          </span>
          <span className={styles.counts}>
            {["critical", "warning", "info"].map((level) => (
              <span key={level} className={`${styles.countChip} ${toneClass(level)}`}>
                {report.counts[level]} {t.counts[level]}
              </span>
            ))}
          </span>
        </div>

        <ul className={styles.domainStatusGrid}>
          {report.domains.map((domain) => (
            <li key={domain.id} className={`${styles.domainStatus} ${toneClass(domain.status)}`}>
              <Icon icon={DOMAIN_ICONS[domain.id] || "mdi:circle-small"} aria-hidden />
              <span className={styles.domainStatusText}>
                <span className={styles.domainStatusTitle}>{domain.title}</span>
                <span className={styles.domainStatusHint}>{domain.headline}</span>
              </span>
              <span className={styles.domainStatusLabel}>{t.status[domain.status]}</span>
            </li>
          ))}
        </ul>

        {aiError ? (
          <p className={styles.aiError}>
            <Icon icon="mdi:robot-confused-outline" aria-hidden />
            {t.aiFailed.replace("{error}", aiError)}
          </p>
        ) : null}

        {report.ai ? (
          <section className={styles.aiBlock}>
            <h3 className={styles.blockTitle}>
              <Icon icon="mdi:creation-outline" aria-hidden />
              {t.aiTitle}
            </h3>
            <p className={styles.aiSummary}>{report.ai.summary}</p>
            {report.ai.watchpoints?.length ? (
              <>
                <h4 className={styles.subTitle}>{t.aiWatchpoints}</h4>
                <ul className={styles.findingList}>
                  {report.ai.watchpoints.map((entry, index) =>
                    renderFinding(entry, index, domainTitles),
                  )}
                </ul>
              </>
            ) : null}
            {report.ai.nextActions?.length ? (
              <>
                <h4 className={styles.subTitle}>{t.aiNextActions}</h4>
                <ul className={styles.actionList}>
                  {report.ai.nextActions.map((action) => (
                    <li key={action}>{action}</li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        ) : null}

        <section>
          <h3 className={styles.blockTitle}>
            <Icon icon="mdi:alert-decagram-outline" aria-hidden />
            {t.findingsTitle}
          </h3>
          {report.findings.length ? (
            <ul className={styles.findingList}>
              {report.findings.map((entry, index) => renderFinding(entry, index, domainTitles))}
            </ul>
          ) : (
            <p className={styles.empty}>{t.noFindings}</p>
          )}
        </section>
      </div>
    );
  };

  return createPortal(
    <div
      className={formStyles.overlay}
      onClick={busy ? undefined : handleClose}
      role="presentation"
    >
      <div
        className={`${formStyles.shell} ${styles.shell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="enterprise-report-title"
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:file-chart-outline" width={22} height={22} />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{client.name || t.eyebrow}</p>
              <h2 className={formStyles.title} id="enterprise-report-title">
                {phase === "result" ? `${t.title} · ${t.resultTitle}` : t.title}
              </h2>
              <p className={formStyles.subtitle}>{t.subtitle}</p>
            </div>
          </div>
          <UiKitButton
            type="button"
            square
            variant="secondary"
            className={formStyles.closeBtn}
            onClick={handleClose}
            aria-label={t.close}
            icon="mdi:close"
          />
        </header>

        <div className={formStyles.bodySingle}>
          <div className={`${formStyles.content} ${styles.content}`}>
            {phase === "options" ? renderOptions() : null}
            {phase === "loading" ? renderLoading() : null}
            {phase === "result" ? renderResult() : null}
          </div>

          <footer className={formStyles.footer}>
            {phase === "result" ? (
              <UiKitButton type="button" variant="secondary" onClick={() => setPhase("options")}>
                <Icon icon="mdi:tune-variant" aria-hidden />
                {t.back}
              </UiKitButton>
            ) : (
              <span className={formStyles.footerHint}>{t.periods[periodId]}</span>
            )}
            <div className={formStyles.footerActions}>
              <UiKitButton type="button" variant="secondary" onClick={handleClose}>
                {phase === "result" ? t.close : t.cancel}
              </UiKitButton>
              {phase === "result" ? (
                <UiKitButton
                  type="button"
                  variant="primary"
                  disabled={downloading}
                  onClick={handleDownload}
                >
                  <Icon
                    icon={downloading ? "mdi:loading" : "mdi:file-pdf-box"}
                    className={downloading ? formStyles.spinning : undefined}
                    aria-hidden
                  />
                  {t.download}
                </UiKitButton>
              ) : (
                <UiKitButton
                  type="button"
                  variant="primary"
                  disabled={busy || selectedCount === 0}
                  onClick={handleGenerate}
                >
                  <Icon
                    icon={busy ? "mdi:loading" : "mdi:file-chart-outline"}
                    className={busy ? formStyles.spinning : undefined}
                    aria-hidden
                  />
                  {t.generate}
                </UiKitButton>
              )}
            </div>
          </footer>
        </div>
      </div>
    </div>,
    document.body,
  );
}
