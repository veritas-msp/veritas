import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import {
  clearClientUnifiLink,
  fetchClientUnifiLinks,
  fetchUnifiCarrierSubscribers,
  fetchUnifiConsoles,
  fetchUnifiDevices,
  getClientUnifiGlobalStatus,
  getClientUnifiLink,
  saveClientUnifiLink,
} from "../../../api/integrations/unifi";
import { showError, showSuccess } from "../../../utils/toast";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import formStyles from "../EnterpriseFormModal.module.css";
import unifiStyles from "../../AdminPage/integrations/UnifiIntegrationModal.module.css";
import styles from "./UnifiModals.module.css";
import { CloseIcon } from "../../Misc/Icons/AppIcons";
import { fillCopy, getUnifiLinkCopy } from "./unifiModalsI18n";
import {
  UnifiNotice as Notice,
  UnifiDeviceIcon,
  UnifiStatusPill,
  unifiDeviceMeta,
  unifiStatusKind,
} from "./unifiDeviceUi";

const PREVIEW_LIMIT = 8;
const SEARCH_MIN_CONSOLES = 6;

function normalize(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

function OnlineDot({ isOnline }) {
  const cls =
    isOnline === true
      ? styles.onlineDot
      : isOnline === false
        ? styles.offlineDot
        : styles.unknownDot;
  return <span className={cls} aria-hidden />;
}

/**
 * Lien d'une entreprise à un site UniFi du tenant global (Site Manager) : console, site,
 * aperçu des appareils qui seront supervisés pour cette entreprise.
 */
export default function UnifiSiteLinkModal({ open, clientId, clientName, onClose, onSaved }) {
  const locale = useAppLocale();
  const copy = useMemo(() => getUnifiLinkCopy(locale), [locale]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [consoles, setConsoles] = useState([]);
  const [sitesAvailable, setSitesAvailable] = useState(true);
  const [allLinks, setAllLinks] = useState([]);
  const [subscribers, setSubscribers] = useState([]);
  const [link, setLink] = useState(null);
  const [hostId, setHostId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [subscriberId, setSubscriberId] = useState("");
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState({ status: "idle", devices: [], scope: null, error: null });
  const selectedRowRef = useRef(null);

  useEffect(() => {
    if (!open || !clientId) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setQuery("");
      try {
        const [status, linkRes] = await Promise.all([
          getClientUnifiGlobalStatus().catch(() => null),
          getClientUnifiLink(clientId).catch(() => ({ link: null })),
        ]);
        if (cancelled) return;
        const isConfigured = Boolean(status?.enabled && status?.keys?.siteManager);
        const current = linkRes?.link || null;
        setConfigured(isConfigured);
        setLink(current);
        const isGlobal = current?.mappingMode !== "dedicated";
        setHostId(isGlobal ? current?.hostId || "" : "");
        setSiteId(isGlobal ? current?.siteId || "" : "");
        setSubscriberId(current?.subscriberId || "");
        if (!isConfigured) return;
        const [consolesRes, linksRes, subsRes] = await Promise.all([
          fetchUnifiConsoles(),
          fetchClientUnifiLinks().catch(() => ({ links: [] })),
          status?.keys?.carrierFabric
            ? fetchUnifiCarrierSubscribers().catch(() => ({ subscribers: [] }))
            : Promise.resolve({ subscribers: [] }),
        ]);
        if (cancelled) return;
        setConsoles(consolesRes.consoles || []);
        setSitesAvailable(consolesRes.sitesAvailable !== false);
        setAllLinks(linksRes.links || []);
        setSubscribers(subsRes.subscribers || []);
      } catch (err) {
        if (!cancelled) showError(err.message || copy.loadError);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, clientId, copy.loadError]);

  const selectedConsole = useMemo(
    () => consoles.find((c) => String(c.id) === String(hostId)) || null,
    [consoles, hostId],
  );
  const selectedSite = useMemo(
    () => selectedConsole?.sites.find((s) => String(s.id) === String(siteId)) || null,
    [selectedConsole, siteId],
  );

  // Autres entreprises liées, par console et par site.
  const { namesByHost, namesBySite } = useMemo(() => {
    const byHost = new Map();
    const bySite = new Map();
    for (const item of allLinks) {
      if (String(item.clientId) === String(clientId)) continue;
      if (item.mappingMode === "dedicated" || !item.hostId) continue;
      const name = item.clientName || `#${item.clientId}`;
      const hostKey = String(item.hostId);
      byHost.set(hostKey, [...(byHost.get(hostKey) || []), name]);
      if (item.siteId) {
        const siteKey = `${hostKey}|${item.siteId}`;
        bySite.set(siteKey, [...(bySite.get(siteKey) || []), name]);
      }
    }
    return { namesByHost: byHost, namesBySite: bySite };
  }, [allLinks, clientId]);

  const filteredConsoles = useMemo(() => {
    const needle = normalize(query.trim());
    if (!needle) return consoles;
    return consoles.filter((c) =>
      normalize(
        [
          c.name,
          c.model,
          c.ip,
          ...(c.sites || []).map((s) => s.name),
          ...(namesByHost.get(String(c.id)) || []),
        ].join(" "),
      ).includes(needle),
    );
  }, [consoles, query, namesByHost]);

  // Aperçu des appareils du site choisi.
  useEffect(() => {
    if (!open || !configured || !hostId || !siteId) {
      setPreview({ status: "idle", devices: [], scope: null, error: null });
      return undefined;
    }
    let cancelled = false;
    setPreview((prev) => ({ ...prev, status: "loading", error: null }));
    fetchUnifiDevices({ hostId, siteId, siteName: selectedSite?.name || undefined })
      .then((res) => {
        if (cancelled) return;
        setPreview({
          status: "ready",
          devices: res.devices || [],
          scope: res.scope || null,
          error: null,
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setPreview({ status: "error", devices: [], scope: null, error: err.message });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, configured, hostId, siteId, selectedSite?.name]);

  useEffect(() => {
    if (!loading) selectedRowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [loading]);

  if (!open) return null;

  const currentIsGlobal = Boolean(link?.linked && link?.mappingMode !== "dedicated");
  const currentIsDedicated = Boolean(link?.linked && link?.mappingMode === "dedicated");
  const dirty =
    !currentIsGlobal ||
    String(hostId) !== String(link?.hostId || "") ||
    String(siteId) !== String(link?.siteId || "") ||
    String(subscriberId) !== String(link?.subscriberId || "");
  const canSave = Boolean(configured && hostId && siteId && dirty) && !saving;
  const duplicateNames = namesBySite.get(`${hostId}|${siteId}`) || [];

  const selectConsole = (item) => {
    setHostId(String(item.id));
    const sites = item.sites || [];
    if (sites.length === 1) setSiteId(String(sites[0].id));
    else if (!sites.some((s) => String(s.id) === String(siteId))) setSiteId("");
  };

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const selectedSubscriber = subscribers.find((s) => String(s.id) === String(subscriberId));
      const res = await saveClientUnifiLink(clientId, {
        mappingMode: "global",
        hostId,
        hostName: selectedConsole?.name || link?.hostName || null,
        siteId,
        siteName: selectedSite?.name || link?.siteName || null,
        subscriberId: subscriberId || null,
        subscriberName: selectedSubscriber?.name || null,
      });
      showSuccess(copy.saveSuccess);
      onSaved?.(res.link);
      onClose?.();
    } catch (err) {
      showError(err.message || copy.saveError);
    } finally {
      setSaving(false);
    }
  };

  const handleUnlink = async () => {
    setSaving(true);
    try {
      await clearClientUnifiLink(clientId);
      showSuccess(copy.unlinkSuccess);
      onSaved?.(null);
      onClose?.();
    } catch (err) {
      showError(err.message || copy.saveError);
    } finally {
      setSaving(false);
    }
  };

  const siteCountLabel = (count) =>
    count === 0 ? copy.noSite : count === 1 ? copy.oneSite : fillCopy(copy.sitesCount, { count });

  const renderConsoles = () => (
    <section className={styles.block} aria-labelledby="unifi-link-console-label">
      <div className={styles.blockHead}>
        <span className={formStyles.label} id="unifi-link-console-label">
          {copy.consoleLabel}
        </span>
        <span className={styles.blockAside}>{consoles.length}</span>
      </div>
      <p className={styles.blockHint}>{copy.consoleHint}</p>
      {consoles.length >= SEARCH_MIN_CONSOLES ? (
        <div className={styles.searchWrap}>
          <Icon icon="mdi:magnify" className={styles.searchIcon} aria-hidden />
          <input
            type="search"
            className={`${formStyles.input} ${styles.searchInput}`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={copy.searchPlaceholder}
            aria-label={copy.searchAria}
            disabled={saving}
          />
        </div>
      ) : null}
      <div className={styles.list} role="radiogroup" aria-labelledby="unifi-link-console-label">
        {consoles.length === 0 ? (
          <p className={styles.listEmpty}>{copy.noConsoles}</p>
        ) : filteredConsoles.length === 0 ? (
          <p className={styles.listEmpty}>{copy.noConsoleMatch}</p>
        ) : (
          filteredConsoles.map((item) => {
            const selected = String(item.id) === String(hostId);
            const isCurrent = currentIsGlobal && String(item.id) === String(link?.hostId);
            const others = namesByHost.get(String(item.id)) || [];
            const meta = [
              item.model,
              item.ip,
              sitesAvailable ? siteCountLabel(item.sites?.length || 0) : null,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <button
                key={item.id}
                ref={selected ? selectedRowRef : undefined}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`${styles.consoleRow} ${selected ? styles.consoleRowSelected : ""}`}
                onClick={() => selectConsole(item)}
                disabled={saving}
              >
                <span className={styles.consoleRadio} aria-hidden />
                <span className={styles.consoleMain}>
                  <span className={styles.consoleName}>
                    <OnlineDot isOnline={item.isOnline} />
                    <span className={styles.consoleNameText}>{item.name || item.id}</span>
                  </span>
                  {meta ? <span className={styles.consoleMeta}>{meta}</span> : null}
                </span>
                <span className={styles.consoleSide}>
                  {isCurrent ? (
                    <span className={`${styles.badge} ${styles.badgeCurrent}`}>
                      <Icon icon="mdi:link-variant" aria-hidden />
                      {clientName || copy.title}
                    </span>
                  ) : null}
                  {others.length ? (
                    <span
                      className={`${styles.badge} ${styles.badgeLinked}`}
                      title={others.join(", ")}
                    >
                      {fillCopy(copy.linkedTo, {
                        names:
                          others.length > 2
                            ? `${others.slice(0, 2).join(", ")}…`
                            : others.join(", "),
                      })}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })
        )}
      </div>
    </section>
  );

  const renderSite = () => {
    if (!selectedConsole) return null;
    const sites = selectedConsole.sites || [];
    return (
      <section className={styles.block}>
        <label className={formStyles.label} htmlFor="unifi-link-site">
          {copy.siteLabel}
        </label>
        {!sitesAvailable || sites.length === 0 ? (
          <Notice tone="warn">{copy.sitesUnavailable}</Notice>
        ) : sites.length === 1 ? (
          <div className={styles.siteFixed} id="unifi-link-site">
            <Icon icon="mdi:map-marker-outline" aria-hidden />
            <span>
              {sites[0].name} <small>— {copy.singleSite}</small>
            </span>
          </div>
        ) : (
          <select
            id="unifi-link-site"
            className={formStyles.input}
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            disabled={saving}
          >
            <option value="">{copy.selectSite}</option>
            {sites.map((site) => {
              const others = namesBySite.get(`${selectedConsole.id}|${site.id}`) || [];
              return (
                <option key={site.id} value={site.id}>
                  {others.length
                    ? `${site.name} — ${fillCopy(copy.siteLinkedTo, { name: others.join(", ") })}`
                    : site.name}
                </option>
              );
            })}
          </select>
        )}
      </section>
    );
  };

  const renderPreview = () => {
    if (!hostId || !siteId) return null;
    const devices = preview.devices || [];
    const offline = devices.filter((d) => unifiStatusKind(d.status) === "offline").length;
    // Hors ligne d'abord : c'est ce qui ouvrira des alertes.
    const ordered = [...devices].sort(
      (a, b) =>
        Number(unifiStatusKind(b.status) === "offline") -
          Number(unifiStatusKind(a.status) === "offline") ||
        String(a.name || "").localeCompare(String(b.name || ""), undefined, {
          sensitivity: "base",
        }),
    );
    const shown = ordered.slice(0, PREVIEW_LIMIT);
    return (
      <section className={styles.block} aria-live="polite">
        <div className={styles.blockHead}>
          <span className={formStyles.label}>{copy.previewTitle}</span>
          {preview.status === "ready" && devices.length ? (
            <span className={styles.blockAside}>
              {fillCopy(copy.previewSummary, { count: devices.length, offline })}
            </span>
          ) : null}
        </div>
        <p className={styles.blockHint}>{copy.previewHint}</p>
        {preview.status === "loading" ? (
          <Notice icon="mdi:loading">{copy.previewLoading}</Notice>
        ) : preview.status === "error" ? (
          <Notice tone="error">
            {fillCopy(copy.previewError, { error: preview.error || "" })}
          </Notice>
        ) : preview.status === "ready" ? (
          <>
            {preview.scope === "console" ? (
              <Notice tone="warn">{copy.scopeConsoleWarning}</Notice>
            ) : null}
            {devices.length === 0 ? (
              <Notice>{copy.previewEmpty}</Notice>
            ) : (
              <div className={styles.deviceList}>
                {shown.map((device) => (
                  <div
                    key={device.id || device.mac}
                    className={`${styles.deviceRow} ${styles.deviceRowPlain}`}
                  >
                    <UnifiDeviceIcon category={device.category} />
                    <span className={styles.deviceMain}>
                      <span className={styles.deviceName}>{device.name}</span>
                      <span className={styles.deviceMeta}>
                        {unifiDeviceMeta(device, copy.categories)}
                      </span>
                    </span>
                    <UnifiStatusPill
                      status={device.status}
                      onlineLabel={copy.online}
                      offlineLabel={copy.offline}
                    />
                  </div>
                ))}
                {devices.length > shown.length ? (
                  <div className={styles.deviceMore}>
                    {fillCopy(copy.previewMore, { count: devices.length - shown.length })}
                  </div>
                ) : null}
              </div>
            )}
          </>
        ) : null}
      </section>
    );
  };

  const footerHint = currentIsGlobal
    ? fillCopy(copy.currentLink, {
        console: link.hostName || link.hostId,
        site: link.siteName || link.siteId,
      })
    : currentIsDedicated
      ? link.dedicated?.apiUrl || copy.noLink
      : copy.noLink;

  return createPortal(
    <div className={formStyles.overlay} onClick={saving ? undefined : onClose} role="presentation">
      <div
        className={`${formStyles.shell} ${styles.shell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="unifi-site-link-title"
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
              <h2 className={formStyles.title} id="unifi-site-link-title">
                {copy.title}
              </h2>
              <p className={formStyles.subtitle}>
                {clientName ? fillCopy(copy.subtitle, { name: clientName }) : copy.subtitleFallback}
              </p>
            </div>
          </div>
          <button
            type="button"
            className={formStyles.closeBtn}
            onClick={onClose}
            disabled={saving}
            aria-label={copy.closeAria}
          >
            <CloseIcon />
          </button>
        </header>

        <div className={formStyles.bodySingle}>
          <div className={formStyles.content}>
            {loading ? (
              <Notice icon="mdi:loading">{copy.loading}</Notice>
            ) : !configured ? (
              <Notice tone="warn">{copy.notConfigured}</Notice>
            ) : (
              <>
                {currentIsDedicated ? (
                  <div className={styles.stack}>
                    <Notice>
                      {fillCopy(copy.dedicatedLink, { url: link.dedicated?.apiUrl || "—" })}
                    </Notice>
                  </div>
                ) : null}
                {renderConsoles()}
                {renderSite()}
                {duplicateNames.length ? (
                  <div className={styles.stack}>
                    <Notice tone="warn">
                      {fillCopy(copy.duplicateWarning, { names: duplicateNames.join(", ") })}
                    </Notice>
                  </div>
                ) : null}
                {subscribers.length > 0 && selectedConsole ? (
                  <section className={styles.block}>
                    <label className={formStyles.label} htmlFor="unifi-link-sub">
                      {copy.subscriberLabel}
                    </label>
                    <select
                      id="unifi-link-sub"
                      className={formStyles.input}
                      value={subscriberId}
                      onChange={(e) => setSubscriberId(e.target.value)}
                      disabled={saving}
                    >
                      <option value="">{copy.subscriberNone}</option>
                      {subscribers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name || s.id}
                        </option>
                      ))}
                    </select>
                  </section>
                ) : null}
                {renderPreview()}
              </>
            )}
          </div>
        </div>

        <footer className={formStyles.footer}>
          <span
            className={`${formStyles.footerHint} ${currentIsDedicated ? styles.footerHintUrl : ""}`.trim()}
            title={currentIsDedicated ? footerHint : undefined}
          >
            {footerHint}
          </span>
          <div className={formStyles.footerActions}>
            {link?.linked ? (
              <button
                type="button"
                className={`${formStyles.ghostBtn} ${styles.dangerGhost}`}
                onClick={handleUnlink}
                disabled={saving}
              >
                {copy.unlink}
              </button>
            ) : null}
            <button
              type="button"
              className={formStyles.ghostBtn}
              onClick={onClose}
              disabled={saving}
            >
              {copy.cancel}
            </button>
            {configured ? (
              <button
                type="button"
                className={formStyles.primaryBtn}
                onClick={handleSave}
                disabled={!canSave}
              >
                {saving ? copy.saving : copy.save}
              </button>
            ) : null}
          </div>
        </footer>
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
