import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { testUnifiConnection } from "../../../api/integrations/integrationConnectionTests";
import { fetchClientUnifiLinks, fetchUnifiConsoles } from "../../../api/integrations/unifi";
import { showError } from "../../../utils/toast";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { getUnifiIntegrationModalCopy } from "./adminIntegrationModalsI18n";
import formStyles from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import styles from "./BitdefenderIntegrationModal.module.css";
import unifiStyles from "./UnifiIntegrationModal.module.css";
import { CloseIcon } from "../../Misc/Icons/AppIcons";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";

const SECTION_ICONS = {
  connection: "mdi:key-variant",
  links: "mdi:link-variant",
  guide: "mdi:book-open-outline",
};

function fill(template, values = {}) {
  return String(template || "").replace(/\{(\w+)\}/g, (match, key) =>
    values[key] != null ? String(values[key]) : match,
  );
}

function UnifiTestResultModal({ result, error, onClose, copy }) {
  const isSuccess = Boolean(result?.success);
  const errorMessage =
    (typeof error === "string" ? error : error?.message) || result?.error || null;
  const errorDetails =
    (typeof error === "object" ? error?.details : null) || result?.details || null;
  const siteFiltering =
    result?.siteFiltering === true
      ? { tone: "ok", text: fill(copy.siteFilteringOk, { console: result.siteFilteringConsole }) }
      : result?.siteFiltering === false
        ? { tone: "ko", text: fill(copy.siteFilteringKo, { console: result.siteFilteringConsole }) }
        : { tone: "unknown", text: copy.siteFilteringUnknown };
  return createPortal(
    <div
      className={`${formStyles.overlay} ${formStyles.overlayStacked}`}
      onClick={onClose}
      role="presentation"
    >
      <div
        className={`${formStyles.shell} ${styles.testResultShell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className={`${formStyles.accentBar} ${unifiStyles.accentBarUnifi}`} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div
              className={`${formStyles.headerIconWrap} ${unifiStyles.headerIconUnifi}`}
              aria-hidden
            >
              <Icon icon="simple-icons:ubiquiti" />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{copy.eyebrow}</p>
              <h2 className={formStyles.title}>{copy.testResultTitle}</h2>
              <p className={formStyles.subtitle}>
                {isSuccess ? copy.testSubtitleSuccess : copy.testSubtitleFail}
              </p>
            </div>
          </div>
          <button
            type="button"
            className={formStyles.closeBtn}
            onClick={onClose}
            aria-label={copy.closeAria}
          >
            <CloseIcon />
          </button>
        </header>
        <div className={formStyles.bodySingle}>
          <div className={formStyles.content}>
            <div
              className={`${styles.resultNotice} ${isSuccess ? styles.resultNoticeSuccess : styles.resultNoticeError}`}
            >
              <Icon
                icon={isSuccess ? "mdi:check-circle-outline" : "mdi:alert-circle-outline"}
                className={styles.resultNoticeIcon}
                aria-hidden
              />
              <div>
                <strong>{isSuccess ? copy.connectionSuccess : copy.connectionFailed}</strong>
                <p>{isSuccess ? copy.testApiSuccess : errorMessage || copy.apiUnreachable}</p>
                {errorDetails ? <pre className={styles.errorDetails}>{errorDetails}</pre> : null}
              </div>
            </div>
            {isSuccess ? (
              <>
                <div className={styles.kpiGrid}>
                  <div className={styles.kpiCard}>
                    <div className={styles.kpiValue}>{result.hostsCount ?? "—"}</div>
                    <div className={styles.kpiLabel}>
                      {copy.hosts}
                      {result.onlineHostsCount != null
                        ? ` · ${fill(copy.hostsOnline, { count: result.onlineHostsCount })}`
                        : ""}
                    </div>
                  </div>
                  <div className={styles.kpiCard}>
                    <div className={styles.kpiValue}>{result.sitesCount ?? "—"}</div>
                    <div className={styles.kpiLabel}>{copy.sites}</div>
                  </div>
                  <div className={styles.kpiCard}>
                    <div className={styles.kpiValue}>{result.multiSiteConsoles ?? "—"}</div>
                    <div className={styles.kpiLabel}>{copy.multiSiteConsoles}</div>
                  </div>
                </div>
                {result.api === "all" ? (
                  <dl className={styles.metaList}>
                    <div className={styles.metaRow}>
                      <dt>{copy.siteFilteringLabel}</dt>
                      <dd className={unifiStyles[`tone_${siteFiltering.tone}`]}>
                        {siteFiltering.text}
                      </dd>
                    </div>
                    {result.carrier ? (
                      <div className={styles.metaRow}>
                        <dt>{copy.carrierLabel}</dt>
                        <dd className={unifiStyles[`tone_${result.carrier.ok ? "ok" : "ko"}`]}>
                          {result.carrier.ok
                            ? fill(copy.carrierOk, { count: result.carrier.subscribersCount })
                            : fill(copy.carrierKo, { error: result.carrier.error })}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
        <footer className={formStyles.footer}>
          <span className={formStyles.footerHint}>
            {isSuccess ? copy.testSuccessShort : copy.checkCredentials}
          </span>
          <div className={formStyles.footerActions}>
            <button type="button" className={formStyles.primaryBtn} onClick={onClose}>
              {copy.close}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}

/** Entreprises liées : console, site, état de la console, site partagé. */
function LinksSection({ copy, open, canCheckConsoles }) {
  const [state, setState] = useState({ status: "loading", links: [], consoles: null, error: null });

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setState((prev) => ({ ...prev, status: "loading", error: null }));
    Promise.all([
      fetchClientUnifiLinks(),
      canCheckConsoles ? fetchUnifiConsoles().catch(() => null) : Promise.resolve(null),
    ])
      .then(([linksRes, consolesRes]) => {
        if (cancelled) return;
        setState({
          status: "ready",
          links: linksRes.links || [],
          consoles: consolesRes?.consoles || null,
          error: null,
        });
      })
      .catch((err) => {
        if (!cancelled)
          setState({ status: "error", links: [], consoles: null, error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [open, canCheckConsoles]);

  const consolesById = useMemo(
    () => new Map((state.consoles || []).map((c) => [String(c.id), c])),
    [state.consoles],
  );
  const namesBySite = useMemo(() => {
    const map = new Map();
    for (const link of state.links) {
      if (link.mappingMode === "dedicated" || !link.hostId || !link.siteId) continue;
      const key = `${link.hostId}|${link.siteId}`;
      map.set(key, [...(map.get(key) || []), link.clientName || `#${link.clientId}`]);
    }
    return map;
  }, [state.links]);

  return (
    <>
      <div className={formStyles.sectionHead}>
        <h3 className={formStyles.sectionTitle}>{copy.linksTitle}</h3>
        <p className={formStyles.sectionDesc}>{copy.linksDesc}</p>
      </div>
      {state.status === "loading" ? (
        <p className={formStyles.sectionDesc}>{copy.linksLoading}</p>
      ) : state.status === "error" ? (
        <p className={`${formStyles.sectionDesc} ${unifiStyles.tone_ko}`}>
          {fill(copy.linksError, { error: state.error })}
        </p>
      ) : state.links.length === 0 ? (
        <p className={unifiStyles.emptyState}>
          <Icon icon="mdi:link-variant-off" aria-hidden />
          {copy.linksEmpty}
        </p>
      ) : (
        <>
          <p className={unifiStyles.linksCount}>
            {fill(copy.linksCount, { count: state.links.length })}
            {state.consoles === null ? ` · ${copy.linksSaveFirst}` : ""}
          </p>
          <div className={`${styles.tableScroll} ${unifiStyles.linksScroll}`}>
            <table className={styles.dataTable}>
              <thead>
                <tr>
                  <th>{copy.linksColCompany}</th>
                  <th>{copy.linksColConsole}</th>
                  <th>{copy.linksColSite}</th>
                </tr>
              </thead>
              <tbody>
                {state.links.map((link) => {
                  const dedicated = link.mappingMode === "dedicated";
                  const host = dedicated ? null : consolesById.get(String(link.hostId));
                  const others = dedicated
                    ? []
                    : (namesBySite.get(`${link.hostId}|${link.siteId}`) || []).filter(
                        (name) => name !== (link.clientName || `#${link.clientId}`),
                      );
                  const issues = [];
                  if (!dedicated && state.consoles && !host) {
                    issues.push({ tone: "ko", text: copy.linksConsoleMissing });
                  } else if (host?.isOnline === false) {
                    issues.push({ tone: "ko", text: copy.linksConsoleOffline });
                  }
                  if (others.length) {
                    issues.push({
                      tone: "warn",
                      text: fill(copy.linksShared, { names: others.join(", ") }),
                    });
                  }
                  return (
                    <tr key={link.clientId}>
                      <td className={unifiStyles.linksCompany}>
                        {link.clientName || `#${link.clientId}`}
                      </td>
                      <td>
                        {dedicated ? (
                          <span className={unifiStyles.muted}>{copy.linksDedicated}</span>
                        ) : (
                          <>
                            <span>{host?.name || link.hostName || link.hostId}</span>
                            {host?.model ? (
                              <span className={unifiStyles.subline}>{host.model}</span>
                            ) : null}
                          </>
                        )}
                        {issues.map((issue) => (
                          <span
                            key={issue.text}
                            className={`${unifiStyles.subline} ${unifiStyles[`tone_${issue.tone}`]}`}
                          >
                            {issue.text}
                          </span>
                        ))}
                      </td>
                      <td>
                        {dedicated
                          ? link.dedicated?.networkSite || "default"
                          : link.siteName || link.siteId}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

export default function UnifiIntegrationModal({
  open,
  enabled,
  siteManagerKey,
  networkKey,
  carrierKey,
  onEnabledChange,
  onSiteManagerKeyChange,
  onNetworkKeyChange,
  onCarrierKeyChange,
  onClose,
  onSave,
  saving = false,
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => getUnifiIntegrationModalCopy(locale), [locale]);
  const sections = useMemo(
    () =>
      ["connection", "links", "guide"].map((id) => ({
        id,
        label: copy.sections[id]?.label || id,
        description: copy.sections[id]?.description || "",
        icon: SECTION_ICONS[id],
      })),
    [copy],
  );
  const [activeSection, setActiveSection] = useState("connection");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testError, setTestError] = useState(null);
  const [showTestModal, setShowTestModal] = useState(false);

  useEffect(() => {
    if (open) {
      setActiveSection("connection");
      setShowAdvanced(Boolean((networkKey || "").trim() || (carrierKey || "").trim()));
      setTestResult(null);
      setTestError(null);
      setShowTestModal(false);
    }
    // Ouverture seulement : la saisie ne doit pas replier les options avancées.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleTest = async () => {
    const smKey = (siteManagerKey || "").trim();
    if (!smKey) {
      showError(copy.fillCredentialsBeforeTest);
      return;
    }
    setTesting(true);
    setTestResult(null);
    setTestError(null);
    try {
      const data = await testUnifiConnection({
        api: "all",
        siteManagerKey: smKey,
        networkKey: (networkKey || "").trim(),
        carrierKey: (carrierKey || "").trim(),
      });
      setTestResult(data);
    } catch (err) {
      setTestError({ message: err.message, details: err.details || null });
      setTestResult({ success: false, error: err.message, details: err.details });
    } finally {
      setShowTestModal(true);
      setTesting(false);
    }
  };

  const disabled = saving || testing;

  const renderKeyField = (id, label, value, onChange, hint) => (
    <div className={formStyles.field}>
      <label className={formStyles.label} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type="password"
        className={formStyles.input}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        autoComplete="off"
        placeholder={copy.keyPlaceholder}
      />
      {hint ? <p className={formStyles.hint}>{hint}</p> : null}
    </div>
  );

  const renderConnection = () => (
    <>
      <div className={styles.statusRow}>
        <span className={styles.statusLabel}>
          {enabled ? copy.integrationActive : copy.integrationInactive}
        </span>
        <label className={formStyles.switchWrap}>
          <input
            type="checkbox"
            className={formStyles.switchInput}
            checked={enabled}
            onChange={(e) => onEnabledChange(e.target.checked)}
            disabled={disabled}
          />
          <span className={formStyles.switchTrack} aria-hidden>
            <span className={formStyles.switchThumb} />
          </span>
        </label>
      </div>

      <div className={formStyles.sectionHead}>
        <h3 className={formStyles.sectionTitle}>{copy.apiCredentials}</h3>
        <p className={formStyles.sectionDesc}>{copy.connectionDesc}</p>
      </div>

      <div className={formStyles.fieldStack}>
        {renderKeyField(
          "unifi-sm-key",
          copy.siteManagerKey,
          siteManagerKey,
          onSiteManagerKeyChange,
          null,
        )}
        <button
          type="button"
          className={styles.guideLinkBtn}
          onClick={() => setActiveSection("guide")}
        >
          <Icon icon="mdi:help-circle-outline" aria-hidden />
          {copy.howToGetCredentials}
        </button>

        <button
          type="button"
          className={unifiStyles.advancedToggle}
          onClick={() => setShowAdvanced((v) => !v)}
          aria-expanded={showAdvanced}
          aria-controls="unifi-advanced-keys"
        >
          <Icon icon={showAdvanced ? "mdi:chevron-down" : "mdi:chevron-right"} aria-hidden />
          {copy.advanced}
        </button>
        {showAdvanced ? (
          <div id="unifi-advanced-keys" className={unifiStyles.advancedBody}>
            {renderKeyField(
              "unifi-network-key",
              copy.networkKey,
              networkKey,
              onNetworkKeyChange,
              copy.networkKeyHint,
            )}
            {renderKeyField(
              "unifi-carrier-key",
              copy.carrierKey,
              carrierKey,
              onCarrierKeyChange,
              copy.carrierKeyHint,
            )}
          </div>
        ) : null}
      </div>

      <div className={unifiStyles.howItWorks}>
        <p className={unifiStyles.howItWorksTitle}>
          <Icon icon="mdi:radar" aria-hidden />
          {copy.howItWorksTitle}
        </p>
        <ul>
          {copy.howItWorks.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <p className={formStyles.sectionDesc}>{copy.testUsesFormHint}</p>
    </>
  );

  const renderGuide = () => (
    <>
      <div className={formStyles.sectionHead}>
        <h3 className={formStyles.sectionTitle}>{copy.guideTitle}</h3>
        <p className={formStyles.sectionDesc}>{copy.guideDesc}</p>
      </div>
      <ol className={styles.guideSteps}>
        {copy.guideSteps.map((step, index) => (
          <li key={step.title} className={styles.guideStep}>
            <span className={styles.guideStepNum} aria-hidden>
              {index + 1}
            </span>
            <div className={styles.guideStepBody}>
              <p className={styles.guideStepTitle}>{step.title}</p>
              <p className={styles.guideStepDesc}>{step.desc}</p>
            </div>
          </li>
        ))}
      </ol>
      <a
        className={styles.guideExternalLink}
        href="https://unifi.ui.com/api"
        target="_blank"
        rel="noopener noreferrer"
      >
        unifi.ui.com/api
        <Icon icon="mdi:open-in-new" className={styles.guideExternalIcon} aria-hidden />
      </a>
    </>
  );

  if (!open) return null;

  // État des consoles : lu avec la clé enregistrée, intégration active.
  const canCheckConsoles = Boolean(enabled && (siteManagerKey || "").trim());

  return createPortal(
    <>
      <div
        className={formStyles.overlay}
        onClick={disabled ? undefined : onClose}
        role="presentation"
      >
        <div
          className={formStyles.shell}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="unifi-integration-modal-title"
        >
          <div className={unifiStyles.accentBarUnifi} aria-hidden />
          <header className={formStyles.header}>
            <div className={formStyles.headerMain}>
              <div
                className={`${formStyles.headerIconWrap} ${unifiStyles.headerIconUnifi}`}
                aria-hidden
              >
                <Icon icon="simple-icons:ubiquiti" />
              </div>
              <div className={formStyles.headerText}>
                <p className={formStyles.eyebrow}>{copy.eyebrow}</p>
                <h2 className={formStyles.title} id="unifi-integration-modal-title">
                  {copy.title}
                </h2>
                <p className={formStyles.subtitle}>{copy.subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              className={formStyles.closeBtn}
              onClick={onClose}
              disabled={disabled}
              aria-label={copy.closeAria}
            >
              <CloseIcon />
            </button>
          </header>

          <div className={formStyles.body}>
            <nav className={formStyles.nav} aria-label={copy.configNavAria}>
              <UiKitSlidingIndicator variant="none" className={formStyles.navIndicator} />
              {sections.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  className={`${formStyles.navItem} ${activeSection === section.id ? formStyles.navItemActive : ""}`}
                  onClick={() => setActiveSection(section.id)}
                  aria-current={activeSection === section.id ? "step" : undefined}
                >
                  <Icon icon={section.icon} className={formStyles.navItemIcon} aria-hidden />
                  <span className={formStyles.navItemText}>
                    <span className={formStyles.navItemLabel}>{section.label}</span>
                    <span className={formStyles.navItemHint}>{section.description}</span>
                  </span>
                </button>
              ))}
            </nav>
            <div className={formStyles.content}>
              {activeSection === "guide" ? (
                renderGuide()
              ) : activeSection === "links" ? (
                <LinksSection copy={copy} open={open} canCheckConsoles={canCheckConsoles} />
              ) : (
                renderConnection()
              )}
            </div>
          </div>

          <footer className={formStyles.footer}>
            <span className={formStyles.footerHint}>
              {enabled ? copy.footerActive : copy.footerInactive}
            </span>
            <div className={formStyles.footerActions}>
              <button
                type="button"
                className={formStyles.ghostBtn}
                onClick={handleTest}
                disabled={disabled}
              >
                <Icon
                  icon={testing ? "mdi:loading" : "mdi:connection"}
                  className={testing ? formStyles.spinning : ""}
                  aria-hidden
                />
                {testing ? copy.testing : copy.testConnection}
              </button>
              <button
                type="button"
                className={formStyles.ghostBtn}
                onClick={onClose}
                disabled={disabled}
              >
                {copy.cancel}
              </button>
              <button
                type="button"
                className={formStyles.primaryBtn}
                onClick={onSave}
                disabled={disabled}
              >
                {saving ? copy.saving : copy.save}
              </button>
            </div>
          </footer>
        </div>
      </div>
      {showTestModal ? (
        <UnifiTestResultModal
          result={testResult}
          error={testError}
          onClose={() => setShowTestModal(false)}
          copy={copy}
        />
      ) : null}
    </>,
    document.getElementById("modal-root") || document.body,
  );
}
