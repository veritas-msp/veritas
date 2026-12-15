import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { createEquipment } from "../../../api/equipment/equipment";
import { fetchUnifiDevices, getClientUnifiLink } from "../../../api/integrations/unifi";
import { showError, showSuccess } from "../../../utils/toast";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import formStyles from "../EnterpriseFormModal.module.css";
import unifiStyles from "../../AdminPage/integrations/UnifiIntegrationModal.module.css";
import styles from "./UnifiModals.module.css";
import { CloseIcon } from "../../Misc/Icons/AppIcons";
import { fillCopy, getUnifiImportCopy } from "./unifiModalsI18n";
import {
  UnifiNotice as Notice,
  UnifiDeviceIcon,
  UnifiStatusPill,
  unifiDeviceMeta,
} from "./unifiDeviceUi";

const UNIFI_IMPORTABLE_MODULES = new Set(["Switch", "BorneWifi", "Routeur"]);

const FILTERS = [
  ["all", "filterAll", () => true],
  ["switch", "filterSwitch", (d) => d.category === "switch"],
  ["ap", "filterAp", (d) => d.category === "ap"],
  ["gateway", "filterGateway", (d) => d.category === "gateway" || d.category === "router"],
];

function normalizeMac(mac) {
  return String(mac || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-f0-9]/g, "");
}

function deviceKey(device) {
  return String(device.id || device.macNormalized || device.mac || "");
}

function isUnifiImportableDevice(device) {
  return UNIFI_IMPORTABLE_MODULES.has(device?.moduleKey);
}

function mapDeviceToFormData(device) {
  return {
    name: device.name,
    manufacturer: "Ubiquiti",
    model: device.model || "",
    ip: device.ip || "",
    firmware: device.version || "",
    version: device.version || "",
    serial: device.serial || "",
    adresseMac: device.mac || "",
    mac: device.mac || "",
    routeurType: device.moduleKey === "Routeur" ? "Routeur" : undefined,
    unifiId: device.id,
    unifiMac: device.mac,
    unifiSiteId: device.siteId || null,
    unifiHostId: device.hostId || null,
  };
}

function isGlobalLink(link) {
  return Boolean(link?.linked && link.mappingMode !== "dedicated" && link.hostId && link.siteId);
}

export default function UnifiImportModal({
  open,
  clientId,
  existingEquipment = [],
  onClose,
  onImported,
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => getUnifiImportCopy(locale), [locale]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [link, setLink] = useState(null);
  const [devices, setDevices] = useState([]);
  const [scope, setScope] = useState(null);
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState(() => new Set());

  const importedKeys = useMemo(() => {
    const set = new Set();
    (existingEquipment || []).forEach((eq) => {
      const mac =
        eq.adresseMac ||
        eq.mac ||
        eq.rawData?.adresseMac ||
        eq.rawData?.mac ||
        eq.rawData?.data?.adresseMac ||
        eq.rawData?.data?.mac ||
        eq.rawData?.data?.unifiMac ||
        eq.unifiMac;
      const norm = normalizeMac(mac);
      if (norm) set.add(norm);
      const unifiId = eq.unifiId || eq.rawData?.data?.unifiId || eq.rawData?.unifiId;
      if (unifiId) set.add(String(unifiId));
    });
    return set;
  }, [existingEquipment]);

  useEffect(() => {
    if (!open || !clientId) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setSelected(new Set());
      setFilter("all");
      try {
        const linkRes = await getClientUnifiLink(clientId);
        const current = linkRes?.link || null;
        if (cancelled) return;
        setLink(current);
        if (!isGlobalLink(current)) {
          setDevices([]);
          setScope(null);
          return;
        }
        const devicesRes = await fetchUnifiDevices({
          hostId: current.hostId,
          siteId: current.siteId,
          siteName: current.siteName || undefined,
        });
        if (cancelled) return;
        setDevices(devicesRes.devices || []);
        setScope(devicesRes.scope || null);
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

  const isImported = (device) =>
    (device.macNormalized && importedKeys.has(device.macNormalized)) ||
    (device.id && importedKeys.has(String(device.id)));

  const importableDevices = useMemo(() => devices.filter(isUnifiImportableDevice), [devices]);

  const counts = useMemo(
    () =>
      Object.fromEntries(
        FILTERS.map(([id, , test]) => [id, importableDevices.filter(test).length]),
      ),
    [importableDevices],
  );

  const filtered = useMemo(() => {
    const test = FILTERS.find(([id]) => id === filter)?.[2] || (() => true);
    return importableDevices.filter(test);
  }, [importableDevices, filter]);

  if (!open) return null;

  const selectable = filtered.filter((d) => !isImported(d));
  const allSelected = selectable.length > 0 && selectable.every((d) => selected.has(deviceKey(d)));

  const toggle = (key) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      selectable.forEach((d) => (allSelected ? next.delete(deviceKey(d)) : next.add(deviceKey(d))));
      return next;
    });
  };

  const handleImport = async () => {
    const toImport = importableDevices.filter((d) => selected.has(deviceKey(d)) && !isImported(d));
    if (!toImport.length) {
      showError(copy.selectAtLeast);
      return;
    }
    setImporting(true);
    let ok = 0;
    let fail = 0;
    for (const device of toImport) {
      try {
        await createEquipment(clientId, device.moduleKey, mapDeviceToFormData(device));
        ok += 1;
      } catch (err) {
        console.error("[unifi import]", err);
        fail += 1;
      }
    }
    setImporting(false);
    if (ok && !fail) showSuccess(fillCopy(copy.importSuccess, { count: ok }));
    else if (ok) showSuccess(fillCopy(copy.importPartial, { ok, fail }));
    else showError(fillCopy(copy.importPartial, { ok: 0, fail: fail || toImport.length }));
    if (ok) {
      onImported?.();
      onClose?.();
    }
  };

  const linked = isGlobalLink(link);
  const subtitle = linked
    ? [link.hostName, link.siteName].filter(Boolean).join(" · ") || copy.subtitle
    : copy.subtitle;

  return createPortal(
    <div
      className={formStyles.overlay}
      onClick={importing ? undefined : onClose}
      role="presentation"
    >
      <div
        className={`${formStyles.shell} ${styles.shell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="unifi-import-title"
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
              <h2 className={formStyles.title} id="unifi-import-title">
                {copy.title}
              </h2>
              <p className={formStyles.subtitle}>{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            className={formStyles.closeBtn}
            onClick={onClose}
            disabled={importing}
            aria-label={copy.closeAria}
          >
            <CloseIcon />
          </button>
        </header>

        <div className={formStyles.bodySingle}>
          <div className={formStyles.content}>
            {loading ? (
              <Notice icon="mdi:loading">{copy.loading}</Notice>
            ) : !linked ? (
              <Notice tone="warn">{copy.noLink}</Notice>
            ) : (
              <>
                {scope === "console" ? (
                  <div className={styles.stack}>
                    <Notice tone="warn">{copy.scopeConsoleWarning}</Notice>
                  </div>
                ) : null}
                <div className={styles.toolbar}>
                  <div className={styles.chips} role="tablist">
                    {FILTERS.map(([id, labelKey]) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={filter === id}
                        className={`${styles.chip} ${filter === id ? styles.chipActive : ""}`}
                        onClick={() => setFilter(id)}
                      >
                        {copy[labelKey]}
                        <span className={styles.chipCount}>{counts[id] || 0}</span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={styles.linkBtn}
                    onClick={toggleAll}
                    disabled={!selectable.length || importing}
                  >
                    {copy.selectAll}
                  </button>
                </div>
                {filtered.length === 0 ? (
                  <Notice>{copy.empty}</Notice>
                ) : (
                  <div className={`${styles.deviceList} ${styles.deviceListScroll}`}>
                    {filtered.map((device) => {
                      const key = deviceKey(device);
                      const already = isImported(device);
                      const isSelected = selected.has(key);
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`${styles.deviceRow} ${isSelected ? styles.deviceRowSelected : ""}`}
                          onClick={() => toggle(key)}
                          disabled={already || importing}
                          aria-pressed={isSelected}
                        >
                          <Icon
                            icon={
                              isSelected || already
                                ? "mdi:checkbox-marked"
                                : "mdi:checkbox-blank-outline"
                            }
                            className={styles.checkbox}
                            aria-hidden
                          />
                          <UnifiDeviceIcon category={device.category} />
                          <span className={styles.deviceMain}>
                            <span className={styles.deviceName}>{device.name}</span>
                            <span className={styles.deviceMeta}>
                              {unifiDeviceMeta(device, copy.categories)}
                            </span>
                            {already ? (
                              <span className={styles.deviceNote}>{copy.alreadyImported}</span>
                            ) : null}
                          </span>
                          <UnifiStatusPill
                            status={device.status}
                            onlineLabel={copy.online}
                            offlineLabel={copy.offline}
                          />
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <footer className={formStyles.footer}>
          <span className={formStyles.footerHint}>
            {fillCopy(copy.selected, { count: selected.size })}
          </span>
          <div className={formStyles.footerActions}>
            <button
              type="button"
              className={formStyles.ghostBtn}
              onClick={onClose}
              disabled={importing}
            >
              {copy.cancel}
            </button>
            <button
              type="button"
              className={formStyles.primaryBtn}
              onClick={handleImport}
              disabled={importing || loading || !linked || selected.size === 0}
            >
              <Icon
                icon={importing ? "mdi:loading" : "mdi:tray-arrow-down"}
                className={importing ? formStyles.spinning : ""}
                aria-hidden
              />
              {importing ? copy.importing : copy.import}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
