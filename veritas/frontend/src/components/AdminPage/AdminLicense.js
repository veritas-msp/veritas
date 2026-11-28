import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  activateLicense,
  activateOfflineLicense,
  getLicenseStatus,
  refreshLicenseStatus,
} from "../../api/license";
import { getVeritasCommercialLinks } from "../../config/commercial";
import { useAdminCommonCopy, useAdminPageCopy } from "../../hooks/useAdminCopy";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { interpolate } from "../../i18n/translate";
import { Btn, Input, Badge } from "./AdminUi";
import AdminPlatformShell from "./AdminPlatformShell";
import SettingsSection from "./AdminGeneralSettingsSection";
import AdminGeneralSettingsLoading from "./AdminGeneralSettingsLoading";
import adminUi from "./AdminUi.module.css";
import CommunityFeatureBadge from "../Misc/ProFeature/CommunityFeatureBadge";
import ProFeatureBadge from "../Misc/ProFeature/ProFeatureBadge";
import { resolveLicenseApiError, resolveLicenseStatusMessage } from "./licensePageUtils";
import s from "./AdminLicense.module.css";
const COMMERCIAL_LINKS = getVeritasCommercialLinks();
function statusBadgeVariant(status, valid) {
  if (status === "offline_lease") return "warn";
  if (valid) return "success";
  if (status === "past_due" || status === "billing_unconfigured" || status === "network_error")
    return "warn";
  if (status === "missing") return "muted";
  return "default";
}
function formatCheckedAt(value, locale) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const localeTag = `${locale}-${locale.toUpperCase()}`;
  return date.toLocaleString(localeTag, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function SubscriptionFaqItem({ href, icon, question, answer, linkLabel }) {
  const external = href.startsWith("http");
  const isMailto = href.startsWith("mailto:");
  return (
    <details className={s.faqItem}>
      <summary className={s.faqSummary}>
        <Icon icon={icon} className={s.faqSummaryIcon} aria-hidden />
        <span className={s.faqQuestion}>{question}</span>
      </summary>
      <div className={s.faqAnswer}>
        <p>{answer}</p>
        <a
          className={s.faqLink}
          href={href}
          target={external ? "_blank" : undefined}
          rel={external ? "noopener noreferrer" : undefined}
        >
          {linkLabel}
          <Icon
            icon={isMailto ? "mdi:email-outline" : "mdi:open-in-new"}
            className={s.faqLinkIcon}
            aria-hidden
          />
        </a>
      </div>
    </details>
  );
}
export default function AdminLicense() {
  const copy = useAdminPageCopy("license");
  const adminCopy = useAdminCommonCopy();
  const appLocale = useAppLocale();
  const subscriptionFaq = useMemo(
    () => [
      {
        key: "manage",
        href: COMMERCIAL_LINKS.account,
        icon: "mdi:credit-card-outline",
        question: copy.subscriptionFaq.manage.q,
        answer: copy.subscriptionFaq.manage.a,
        linkLabel: copy.manageSubscription,
      },
      {
        key: "recover",
        href: COMMERCIAL_LINKS.accountRecover,
        icon: "mdi:key-outline",
        question: copy.subscriptionFaq.recover.q,
        answer: copy.subscriptionFaq.recover.a,
        linkLabel: copy.recoverKey,
      },
      {
        key: "pricing",
        href: COMMERCIAL_LINKS.pricing,
        icon: "mdi:tag-outline",
        question: copy.subscriptionFaq.pricing.q,
        answer: copy.subscriptionFaq.pricing.a,
        linkLabel: copy.pricing,
      },
      {
        key: "support",
        href: `mailto:${COMMERCIAL_LINKS.supportEmail}`,
        icon: "mdi:lifebuoy",
        question: copy.subscriptionFaq.support.q,
        answer: copy.subscriptionFaq.support.a,
        linkLabel: copy.commercialSupport,
      },
    ],
    [copy],
  );
  const [loading, setLoading] = useState(true);
  const [activating, setActivating] = useState(false);
  const [offlineActivating, setOfflineActivating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [licenseKey, setLicenseKey] = useState("");
  const [info, setInfo] = useState(null);
  const offlineFileRef = useRef(null);
  const load = async () => {
    setLoading(true);
    try {
      setInfo(await getLicenseStatus());
    } catch (e) {
      toast.error(resolveLicenseApiError(e, copy, "loadError"));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);
  const license = info?.license;
  const isValid = Boolean(license?.valid);
  const status = license?.status || "missing";
  const metaLine = useMemo(() => {
    if (!license) return "";
    const parts = [];
    if (license.agentCount != null) {
      parts.push(
        license.agentCount > 1
          ? interpolate(copy.agentCountPlural, {
              count: license.agentCount,
            })
          : interpolate(copy.agentCount, {
              count: license.agentCount,
            }),
      );
    }
    if (license.billingInterval) {
      parts.push(license.billingInterval === "annual" ? copy.billingAnnual : copy.billingMonthly);
    }
    if (license.customerEmail) parts.push(license.customerEmail);
    const leaseAt = formatCheckedAt(license.leaseExpiresAt, appLocale);
    if (license.offlineLease && leaseAt) {
      parts.push(
        interpolate(copy.leaseExpiresAt || "Hors ligne jusqu'au {date}", {
          date: leaseAt,
        }),
      );
    }
    const checkedAt = formatCheckedAt(license.checkedAt, appLocale);
    if (checkedAt)
      parts.push(
        interpolate(copy.checkedAt, {
          date: checkedAt,
        }),
      );
    return parts.join(" · ");
  }, [license, copy, appLocale]);
  const statusMessage = useMemo(
    () =>
      resolveLicenseStatusMessage({
        isValid,
        status,
        copy,
      }),
    [isValid, status, copy],
  );
  const statusLabel = copy.status?.[status] || status;
  const billingProblem = useMemo(() => {
    if (!license) return "";
    if (license.valid && !license.offlineLease && !license.billingErrorCode) return "";
    const code = license.billingErrorCode;
    if (code && copy.statusMessages?.[code]) return copy.statusMessages[code];
    if (license.lastError) return license.lastError;
    return "";
  }, [license, copy]);
  const clientLabel = license?.companyName || license?.customerEmail || "";
  const expirationLabel = formatCheckedAt(license?.subscriptionExpiresAt, appLocale);
  const checkedLabel = formatCheckedAt(license?.checkedAt, appLocale);
  const showFacts = Boolean(
    info?.hasLicenseKey ||
      license?.agentCount != null ||
      clientLabel ||
      license?.subscriptionExpiresAt,
  );
  const onActivate = async (e) => {
    e.preventDefault();
    const key = licenseKey.trim();
    if (!key) {
      toast.warn(copy.enterKey);
      return;
    }
    setActivating(true);
    try {
      await activateLicense(key);
      toast.success(copy.activateSuccess || copy.activated);
      setLicenseKey("");
      window.setTimeout(() => window.location.reload(), 1200);
    } catch (err) {
      toast.error(resolveLicenseApiError(err, copy, "activateError"));
    } finally {
      setActivating(false);
    }
  };
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      const next = await refreshLicenseStatus();
      setInfo(next);
      const licenseState = next?.license;
      if (
        licenseState?.offlineLease &&
        (licenseState?.billingErrorCode || licenseState?.lastError)
      ) {
        toast.warn(copy.refreshStillOffline || copy.refreshed);
      } else if (licenseState?.valid && !licenseState?.offlineLease) {
        toast.success(copy.refreshedOnline || copy.refreshed);
      } else {
        toast.success(copy.refreshed);
      }
    } catch (err) {
      toast.error(resolveLicenseApiError(err, copy, "refreshError"));
    } finally {
      setRefreshing(false);
    }
  };
  const onOfflineFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setOfflineActivating(true);
    try {
      const text = await file.text();
      let document;
      try {
        document = JSON.parse(text);
      } catch {
        toast.error(copy.apiErrors?.INVALID_ACTIVATION_FILE || copy.activateError);
        return;
      }
      await activateOfflineLicense(document);
      toast.success(copy.offlineActivateSuccess || copy.activateSuccess || copy.activated);
      window.setTimeout(() => window.location.reload(), 1200);
    } catch (err) {
      const msg = err?.payload?.message || resolveLicenseApiError(err, copy, "activateError");
      const diag = err?.payload?.diagnostics;
      toast.error(diag ? `${msg} · ${JSON.stringify(diag.lengths || diag)}` : msg);
    } finally {
      setOfflineActivating(false);
    }
  };

  return (
    <AdminPlatformShell>
      <SettingsSection
        title={copy.title}
        icon="mdi:key-variant"
        action={
          <Btn
            variant="secondary"
            icon="mdi:refresh"
            onClick={onRefresh}
            disabled={refreshing || loading}
          >
            {refreshing ? copy.refreshing : copy.refresh}
          </Btn>
        }
      >
        {loading ? (
          <AdminGeneralSettingsLoading message={adminCopy.loading} />
        ) : (
          <div className={s.layout}>
            <div className={s.statusBar}>
              {isValid ? (
                <ProFeatureBadge variant="inline" />
              ) : (
                <CommunityFeatureBadge variant="inline" />
              )}
              <Badge variant={statusBadgeVariant(status, isValid)}>
                {isValid && status !== "offline_lease" ? copy.proActive : statusLabel}
              </Badge>
              {info?.keyHint ? (
                <Badge variant="muted">
                  {interpolate(copy.keyHint, {
                    hint: info.keyHint,
                  })}
                </Badge>
              ) : null}
            </div>

            <p className={`${s.statusMessage} ${!isValid ? s.statusMessageError : ""}`}>
              {statusMessage}
            </p>

            {license?.billingUrl ? (
              <p className={s.metaLine}>
                {interpolate(copy.billingTarget || "Serveur de licences : {url}", {
                  url: license.billingUrl,
                })}
              </p>
            ) : null}

            {showFacts ? (
              <dl className={s.facts}>
                <div className={s.fact}>
                  <dt>{copy.fieldClient || "Client"}</dt>
                  <dd>{clientLabel || copy.noClient || "—"}</dd>
                </div>
                <div className={s.fact}>
                  <dt>{copy.fieldStatus || "Statut"}</dt>
                  <dd>{statusLabel}</dd>
                </div>
                <div className={s.fact}>
                  <dt>{copy.fieldAgents || "Agents"}</dt>
                  <dd>{license?.agentCount != null ? license.agentCount : copy.noClient || "—"}</dd>
                </div>
                <div className={s.fact}>
                  <dt>{copy.fieldExpiration || "Expiration"}</dt>
                  <dd>{expirationLabel || copy.noExpiration || "—"}</dd>
                </div>
                <div className={s.fact}>
                  <dt>{copy.fieldCheck || "Dernière vérif."}</dt>
                  <dd>
                    {license?.offlineLease
                      ? copy.status?.offline_lease || statusLabel
                      : copy.onlineCheck || "En ligne"}
                    {checkedLabel ? ` · ${checkedLabel}` : ""}
                  </dd>
                </div>
              </dl>
            ) : null}

            {metaLine ? <p className={s.metaLine}>{metaLine}</p> : null}

            {billingProblem ? (
              <p className={`${s.statusMessage} ${s.statusMessageError}`}>{billingProblem}</p>
            ) : null}

            {info && !info.leaseSecretConfigured ? (
              <p className={`${s.statusMessage} ${s.statusMessageError}`}>
                {copy.leaseSecretMissingHint ||
                  "Secret de bail hors ligne absent sur ce backend (VERITAS_LICENSE_LEASE_SECRET)."}
              </p>
            ) : null}

            {license?.devBypass ? (
              <p className={s.devHint}>
                {interpolate(copy.devHint, {
                  code: copy.devCode,
                })}
              </p>
            ) : null}

            {!isValid && (
              <form onSubmit={onActivate} className={s.activateForm}>
                <Input
                  value={licenseKey}
                  onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
                  placeholder={copy.keyPlaceholder}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={copy.keyAria}
                />
                <Btn
                  type="submit"
                  icon="mdi:key-variant"
                  disabled={activating || offlineActivating}
                >
                  {activating ? copy.activating : copy.activatePro}
                </Btn>
              </form>
            )}

            <div className={s.offlineImport}>
              <p className={adminUi.adminMutedText}>{copy.offlineImportHint}</p>
              <input
                ref={offlineFileRef}
                type="file"
                accept="application/json,.json"
                onChange={onOfflineFile}
                disabled={offlineActivating || activating}
                hidden
              />
              <Btn
                type="button"
                variant="secondary"
                icon="mdi:file-download-outline"
                disabled={offlineActivating || activating}
                onClick={() => offlineFileRef.current?.click()}
              >
                {offlineActivating ? copy.offlineImporting : copy.offlineImport}
              </Btn>
            </div>
          </div>
        )}
      </SettingsSection>

      <SettingsSection title={copy.subscriptionTitle} icon="mdi:help-circle-outline">
        <p className={s.legalLinks}>
          <a href={COMMERCIAL_LINKS.legal} target="_blank" rel="noopener noreferrer">
            {copy.legal}
          </a>
          {" · "}
          <a href={COMMERCIAL_LINKS.privacy} target="_blank" rel="noopener noreferrer">
            {copy.privacy}
          </a>
        </p>
        <div className={s.faqList}>
          {subscriptionFaq.map((item) => (
            <SubscriptionFaqItem key={item.key} {...item} />
          ))}
        </div>
      </SettingsSection>
    </AdminPlatformShell>
  );
}
