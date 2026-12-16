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
  const devBypass = Boolean(license?.devBypass);
  const showKeyForm = !isValid || changingKey;
  const showCheck = isValid || Boolean(info?.hasLicenseKey);
  const leaseLabel = formatCheckedAt(license?.leaseExpiresAt, appLocale);
  const nextCheckLabel =
    !devBypass && refreshMinutes && license?.checkedAt
      ? formatCheckedAt(
          new Date(new Date(license.checkedAt).getTime() + Number(license.refreshMs)).toISOString(),
          appLocale,
        )
      : null;
  const billingLabel =
    license?.billingInterval === "annual" || license?.billingInterval === "year"
      ? copy.billingAnnual
      : license?.billingInterval === "monthly" || license?.billingInterval === "month"
        ? copy.billingMonthly
        : license?.billingInterval === "manual"
          ? copy.billingManual
          : null;
  const modeLabel = devBypass
    ? copy.status?.dev_bypass
    : offline
      ? copy.status?.offline_lease
      : license?.billingErrorCode
        ? copy.status?.[license.status] || license.status
        : copy.onlineCheck;
  const faq = copy.subscriptionFaq || {};
  const helpLinks = [
    {
      href: COMMERCIAL_LINKS.account,
      label: copy.manageSubscription,
      hint: faq.manage?.a,
      icon: "mdi:credit-card-outline",
    },
    {
      href: COMMERCIAL_LINKS.accountRecover,
      label: copy.recoverKey,
      hint: faq.recover?.a,
      icon: "mdi:email-fast-outline",
    },
    {
      href: COMMERCIAL_LINKS.pricing,
      label: copy.pricing,
      hint: faq.pricing?.a,
      icon: "mdi:tag-outline",
    },
    {
      href: COMMERCIAL_LINKS.supportEmail ? `mailto:${COMMERCIAL_LINKS.supportEmail}` : "",
      label: copy.commercialSupport,
      hint: faq.support?.a,
      icon: "mdi:headset",
    },
  ].filter((link) => link.href && link.label);
  const legalLinks = [
    { href: COMMERCIAL_LINKS.legal, label: copy.legal },
    { href: COMMERCIAL_LINKS.privacy, label: copy.privacy },
  ].filter((link) => link.href && link.label);
  const usedUsers = Number.isFinite(info?.usage?.users) ? info.usage.users : null;
  const licensedUsers = Number.isFinite(license?.agentCount) ? license.agentCount : null;
  const usagePercent =
    usedUsers != null && licensedUsers
      ? Math.min(100, Math.round((usedUsers / licensedUsers) * 100))
      : null;
  const linkProps = (href) =>
    href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {};

  return (
    <AdminPlatformShell>
      <SettingsSection title={copy.title} icon="mdi:key-variant">
        {loading ? (
          <AdminGeneralSettingsLoading message={adminCopy.loading} />
        ) : (
          <div className={s.wrap}>
            <div className={s.layout}>
              <div className={s.main}>
                <section className={s.card}>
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
                  </div>

                  {isValid ? (
                    <dl className={s.facts}>
                      <div className={s.fact}>
                        <dt>{copy.fieldClient}</dt>
                        <dd title={clientLabel || undefined}>{clientLabel || copy.noClient}</dd>
                      </div>
                      <div className={s.fact}>
                        <dt>{copy.fieldAgents}</dt>
                        {usagePercent != null ? (
                          <>
                            <dd
                              title={interpolate(copy.usersUsed, {
                                used: usedUsers,
                                limit: licensedUsers,
                              })}
                            >
                              {usedUsers}
                              <span className={s.factOf}> / {licensedUsers}</span>
                            </dd>
                            <span
                              className={`${s.meter} ${usedUsers >= licensedUsers ? s.meterFull : ""}`}
                              aria-hidden
                            >
                              <span style={{ width: `${usagePercent}%` }} />
                            </span>
                          </>
                        ) : (
                          <dd>{licensedUsers ?? copy.noClient}</dd>
                        )}
                      </div>
                      <div className={s.fact}>
                        <dt>{copy.fieldExpiration}</dt>
                        <dd>{expirationLabel || copy.noExpiration}</dd>
                      </div>
                      <div className={s.fact}>
                        <dt>{copy.fieldBilling}</dt>
                        <dd>{billingLabel || copy.noClient}</dd>
                      </div>
                    </dl>
                  ) : null}

                  {billingProblem || devBypass ? (
                    <div className={s.notes}>
                      {billingProblem ? (
                        <p className={`${s.statusMessage} ${s.statusMessageError}`}>
                          {billingProblem}
                        </p>
                      ) : null}
                      {devBypass ? (
                        <p className={s.devHint}>
                          {interpolate(copy.devHint, {
                            code: copy.devCode,
                          })}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </section>

                <section className={s.card}>
                  <header className={s.cardHeader}>
                    <h4 className={s.cardTitle}>{copy.keyTitle}</h4>
                  </header>
                  <div className={s.cardBody}>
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
                    ) : (
                      <div className={s.row}>
                        <div className={s.rowText}>
                          <span className={s.rowLabel}>{copy.fieldKey}</span>
                          <span className={`${s.keyValue} ${s.mono}`}>
                            {info?.keyHint || copy.noClient}
                          </span>
                        </div>
                        <Btn
                          variant="secondary"
                          size="sm"
                          icon="mdi:swap-horizontal"
                          onClick={() => setChangingKey(true)}
                        >
                          {copy.changeKey}
                        </Btn>
                      </div>
                    )}
                    <div className={`${s.row} ${s.rowDivided}`}>
                      <p className={s.rowHint}>{copy.offlineImportHint}</p>
                      <Btn
                        variant="secondary"
                        size="sm"
                        icon="mdi:file-upload-outline"
                        disabled={offlineActivating || activating}
                        onClick={() => offlineFileRef.current?.click()}
                      >
                        {offlineActivating ? copy.offlineImporting : copy.offlineImport}
                      </Btn>
                      <input
                        ref={offlineFileRef}
                        type="file"
                        accept="application/json,.json"
                        onChange={onOfflineFile}
                        disabled={offlineActivating || activating}
                        hidden
                      />
                    </div>
                  </div>
                </section>

                {showCheck ? (
                  <section className={s.card}>
                    <header className={s.cardHeader}>
                      <h4 className={s.cardTitle}>{copy.checkTitle}</h4>
                      <Btn
                        variant="secondary"
                        size="sm"
                        icon="mdi:refresh"
                        onClick={onRefresh}
                        disabled={refreshing || loading}
                      >
                        {refreshing ? copy.refreshing : copy.refresh}
                      </Btn>
                    </header>
                    <dl className={`${s.facts} ${s.factsThree}`}>
                      <div className={s.fact}>
                        <dt>{copy.fieldCheck}</dt>
                        <dd>{checkedLabel || copy.noClient}</dd>
                      </div>
                      <div className={s.fact}>
                        <dt>{copy.nextCheck}</dt>
                        <dd>{nextCheckLabel || copy.noClient}</dd>
                        {nextCheckLabel ? (
                          <span className={s.factSub}>
                            {interpolate(copy.checkEvery, { minutes: refreshMinutes })}
                          </span>
                        ) : null}
                      </div>
                      <div className={s.fact}>
                        <dt>{copy.checkMode}</dt>
                        <dd>{modeLabel || copy.noClient}</dd>
                        {offline && leaseLabel ? (
                          <span className={s.factSub}>
                            {interpolate(copy.leaseExpiresAt, { date: leaseLabel })}
                          </span>
                        ) : null}
                      </div>
                    </dl>
                    {info?.instanceId ? (
                      <p className={s.cardFoot}>
                        <span className={s.mono} title={info.instanceId}>
                          {interpolate(copy.instanceLabel, { id: info.instanceId })}
                        </span>
                      </p>
                    ) : null}
                  </section>
                ) : null}
              </div>

              {helpLinks.length || legalLinks.length ? (
                <section className={`${s.card} ${s.side}`}>
                  <header className={s.cardHeader}>
                    <h4 className={s.cardTitle}>{copy.subscriptionTitle}</h4>
                  </header>
                  <ul className={s.helpList}>
                    {helpLinks.map((link) => (
                      <li key={link.label}>
                        <a className={s.helpLink} href={link.href} {...linkProps(link.href)}>
                          <span className={s.helpIcon} aria-hidden>
                            <Icon icon={link.icon} />
                          </span>
                          <span className={s.helpText}>
                            <span className={s.helpLabel}>{link.label}</span>
                            {link.hint ? <span className={s.helpHint}>{link.hint}</span> : null}
                          </span>
                          <Icon
                            icon={
                              link.href.startsWith("http") ? "mdi:open-in-new" : "mdi:chevron-right"
                            }
                            className={s.helpArrow}
                            aria-hidden
                          />
                        </a>
                      </li>
                    ))}
                  </ul>
                  {legalLinks.length ? (
                    <p className={s.legal}>
                      {legalLinks.map((link) => (
                        <a key={link.label} href={link.href} {...linkProps(link.href)}>
                          {link.label}
                        </a>
                      ))}
                    </p>
                  ) : null}
                </section>
              ) : null}
            </div>
          </div>
        )}
      </SettingsSection>
    </AdminPlatformShell>
  );
}
