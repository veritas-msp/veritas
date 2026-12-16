import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  activateLicense,
  activateOfflineLicense,
  getLicenseStatus,
  refreshLicenseStatus,
} from "../../../api/platform/license";
import { getVeritasCommercialLinks } from "../../../config/commercial";
import { useAdminCommonCopy, useAdminPageCopy } from "../../../hooks/useAdminCopy";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { interpolate } from "../../../i18n/translate";
import { Btn, Input, Badge } from "../AdminUi";
import AdminPlatformShell from "../AdminPlatformShell";
import SettingsSection from "./AdminGeneralSettingsSection";
import AdminGeneralSettingsLoading from "./AdminGeneralSettingsLoading";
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
export default function AdminLicense() {
  const copy = useAdminPageCopy("license");
  const adminCopy = useAdminCommonCopy();
  const appLocale = useAppLocale();
  const [loading, setLoading] = useState(true);
  const [activating, setActivating] = useState(false);
  const [offlineActivating, setOfflineActivating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [licenseKey, setLicenseKey] = useState("");
  const [changingKey, setChangingKey] = useState(false);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load only on mount; load is recreated every render
  }, []);
  const license = info?.license;
  const isValid = Boolean(license?.valid);
  const status = license?.status || "missing";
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
  // Automatic check pace from the server (15 min by default), shown next to the last check.
  const refreshMinutes =
    Number(license?.refreshMs) >= 60_000 ? Math.round(Number(license.refreshMs) / 60_000) : null;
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

  const offline = status === "offline_lease";
  const showKeyForm = !isValid || changingKey;
  const leaseLabel = formatCheckedAt(license?.leaseExpiresAt, appLocale);
  const links = [
    { href: COMMERCIAL_LINKS.account, label: copy.manageSubscription },
    { href: COMMERCIAL_LINKS.accountRecover, label: copy.recoverKey },
    { href: COMMERCIAL_LINKS.pricing, label: copy.pricing },
    { href: `mailto:${COMMERCIAL_LINKS.supportEmail}`, label: copy.commercialSupport },
    { href: COMMERCIAL_LINKS.legal, label: copy.legal },
    { href: COMMERCIAL_LINKS.privacy, label: copy.privacy },
  ].filter((link) => link.href && link.label);

  return (
    <AdminPlatformShell>
      <SettingsSection title={copy.title} icon="mdi:key-variant">
        {loading ? (
          <AdminGeneralSettingsLoading message={adminCopy.loading} />
        ) : (
          <div className={s.layout}>
            <div className={s.card}>
              <div className={s.head}>
                <span className={`${s.planIcon} ${isValid ? s.planIconPro : ""}`} aria-hidden>
                  <Icon icon={isValid ? "mdi:shield-check" : "mdi:shield-outline"} />
                </span>
                <div className={s.headText}>
                  <div className={s.planName}>
                    {isValid ? "Veritas Pro" : "Veritas Community"}
                    <Badge variant={statusBadgeVariant(status, isValid)}>
                      {isValid && !offline ? copy.status?.active || statusLabel : statusLabel}
                    </Badge>
                  </div>
                  <p className={s.planMessage}>
                    {offline && leaseLabel
                      ? interpolate(copy.leaseExpiresAt, { date: leaseLabel })
                      : statusMessage}
                  </p>
                </div>
                {isValid ? (
                  <Btn
                    variant="secondary"
                    icon="mdi:refresh"
                    onClick={onRefresh}
                    disabled={refreshing || loading}
                  >
                    {refreshing ? copy.refreshing : copy.refresh}
                  </Btn>
                ) : null}
              </div>

              {isValid ? (
                <dl className={s.facts}>
                  <div className={s.fact}>
                    <dt>{copy.fieldClient}</dt>
                    <dd>{clientLabel || copy.noClient}</dd>
                  </div>
                  <div className={s.fact}>
                    <dt>{copy.fieldAgents}</dt>
                    <dd>{license?.agentCount ?? copy.noClient}</dd>
                  </div>
                  <div className={s.fact}>
                    <dt>{copy.fieldExpiration}</dt>
                    <dd>{expirationLabel || copy.noExpiration}</dd>
                  </div>
                  <div className={s.fact}>
                    <dt>{copy.fieldKey}</dt>
                    <dd className={s.mono}>{info?.keyHint || copy.noClient}</dd>
                  </div>
                </dl>
              ) : null}

              {billingProblem ? (
                <p className={`${s.statusMessage} ${s.statusMessageError}`}>{billingProblem}</p>
              ) : null}

              {license?.devBypass ? (
                <p className={s.devHint}>
                  {interpolate(copy.devHint, {
                    code: copy.devCode,
                  })}
                </p>
              ) : null}

              {showKeyForm ? (
                <form onSubmit={onActivate} className={s.activateForm}>
                  <Input
                    value={licenseKey}
                    onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
                    placeholder={copy.keyPlaceholder}
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={copy.keyAria}
                    autoFocus={changingKey}
                  />
                  <Btn
                    type="submit"
                    icon="mdi:key-variant"
                    disabled={activating || offlineActivating}
                  >
                    {activating ? copy.activating : copy.activatePro}
                  </Btn>
                  {changingKey ? (
                    <Btn
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setChangingKey(false);
                        setLicenseKey("");
                      }}
                    >
                      {copy.cancelChange}
                    </Btn>
                  ) : null}
                </form>
              ) : null}

              <div className={s.footer}>
                <span className={s.checked}>
                  {checkedLabel
                    ? interpolate(
                        refreshMinutes && copy.checkedAtEvery
                          ? copy.checkedAtEvery
                          : copy.checkedAt,
                        { date: checkedLabel, minutes: refreshMinutes },
                      )
                    : null}
                </span>
                <span className={s.footerActions}>
                  {isValid && !changingKey ? (
                    <button
                      type="button"
                      className={s.linkBtn}
                      onClick={() => setChangingKey(true)}
                    >
                      {copy.changeKey}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={s.linkBtn}
                    disabled={offlineActivating || activating}
                    onClick={() => offlineFileRef.current?.click()}
                    title={copy.offlineImportHint}
                  >
                    {offlineActivating ? copy.offlineImporting : copy.offlineImport}
                  </button>
                  <input
                    ref={offlineFileRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={onOfflineFile}
                    disabled={offlineActivating || activating}
                    hidden
                  />
                </span>
              </div>
            </div>

            {links.length ? (
              <nav className={s.links} aria-label={copy.subscriptionTitle}>
                {links.map((link) => {
                  const external = link.href.startsWith("http");
                  return (
                    <a
                      key={link.label}
                      href={link.href}
                      target={external ? "_blank" : undefined}
                      rel={external ? "noopener noreferrer" : undefined}
                    >
                      {link.label}
                    </a>
                  );
                })}
              </nav>
            ) : null}
          </div>
        )}
      </SettingsSection>
    </AdminPlatformShell>
  );
}
