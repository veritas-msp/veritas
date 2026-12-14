import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { createEquipment } from "../../../api/equipment/equipment";
import { fetchUnifiDevices, getClientUnifiLink } from "../../../api/integrations/unifi";
import { showError, showSuccess } from "../../../utils/toast";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import formStyles from "../EnterpriseFormModal.module.css";
import unifiStyles from "../../AdminPage/integrations/UnifiIntegrationModal.module.css";
import { CloseIcon } from "../../Misc/Icons/AppIcons";

const COPY = {
  fr: {
    title: "Importer depuis UniFi",
    subtitle: "Sélectionnez les équipements du site lié",
    eyebrow: "UniFi",
    closeAria: "Fermer",
    cancel: "Annuler",
    import: "Importer",
    importing: "Import…",
    loading: "Chargement des devices…",
    noLink: "Aucun site UniFi lié. Liez d’abord un site du tenant global.",
    empty: "Aucun device trouvé sur ce site.",
    globalBadge: "Tenant global · Site Manager",
    filterAll: "Tous",
    filterSwitch: "Switch",
    filterAp: "Bornes Wi‑Fi",
    filterGateway: "Gateways / routeurs",
    alreadyImported: "Déjà importé",
    selected: "{count} sélectionné(s)",
    importSuccess: "{count} équipement(s) importé(s).",
    importPartial: "{ok} importé(s), {fail} échec(s).",
    selectAtLeast: "Sélectionnez au moins un device.",
    loadError: "Impossible de charger les devices UniFi.",
    unclassified: "Type non reconnu — non importable",
    warningPrefix: "Attention",
  },
  en: {
    title: "Import from UniFi",
    subtitle: "Select devices from the linked site",
    eyebrow: "UniFi",
    closeAria: "Close",
    cancel: "Cancel",
    import: "Import",
    importing: "Importing…",
    loading: "Loading devices…",
    noLink: "No UniFi site linked. Link a site from the global tenant first.",
    empty: "No devices found on this site.",
    globalBadge: "Global tenant · Site Manager",
    filterAll: "All",
    filterSwitch: "Switches",
    filterAp: "Wi‑Fi APs",
    filterGateway: "Gateways / routers",
    alreadyImported: "Already imported",
    selected: "{count} selected",
    importSuccess: "{count} device(s) imported.",
    importPartial: "{ok} imported, {fail} failed.",
    selectAtLeast: "Select at least one device.",
    loadError: "Unable to load UniFi devices.",
    unclassified: "Unrecognized type — not importable",
    warningPrefix: "Warning",
  },
  de: {
    title: "Aus UniFi importieren",
    subtitle: "Geräte des verknüpften Standorts auswählen",
    eyebrow: "UniFi",
    closeAria: "Schließen",
    cancel: "Abbrechen",
    import: "Importieren",
    importing: "Import läuft…",
    loading: "Geräte werden geladen…",
    noLink:
      "Kein UniFi-Standort verknüpft. Verknüpfen Sie zuerst einen Standort des globalen Tenants.",
    empty: "Keine Geräte an diesem Standort gefunden.",
    globalBadge: "Globaler Tenant · Site Manager",
    filterAll: "Alle",
    filterSwitch: "Switches",
    filterAp: "WLAN-APs",
    filterGateway: "Gateways / Router",
    alreadyImported: "Bereits importiert",
    selected: "{count} ausgewählt",
    importSuccess: "{count} Gerät(e) importiert.",
    importPartial: "{ok} importiert, {fail} fehlgeschlagen.",
    selectAtLeast: "Wählen Sie mindestens ein Gerät.",
    loadError: "UniFi-Geräte konnten nicht geladen werden.",
    unclassified: "Unbekannter Typ — nicht importierbar",
    warningPrefix: "Warnung",
  },
  it: {
    title: "Importa da UniFi",
    subtitle: "Seleziona i dispositivi del sito collegato",
    eyebrow: "UniFi",
    closeAria: "Chiudi",
    cancel: "Annulla",
    import: "Importa",
    importing: "Importazione…",
    loading: "Caricamento dei dispositivi…",
    noLink: "Nessun sito UniFi collegato. Collega prima un sito del tenant globale.",
    empty: "Nessun dispositivo trovato in questo sito.",
    globalBadge: "Tenant globale · Site Manager",
    filterAll: "Tutti",
    filterSwitch: "Switch",
    filterAp: "AP Wi‑Fi",
    filterGateway: "Gateway / router",
    alreadyImported: "Già importato",
    selected: "{count} selezionati",
    importSuccess: "{count} dispositivo/i importato/i.",
    importPartial: "{ok} importati, {fail} non riusciti.",
    selectAtLeast: "Seleziona almeno un dispositivo.",
    loadError: "Impossibile caricare i dispositivi UniFi.",
    unclassified: "Tipo non riconosciuto — non importabile",
    warningPrefix: "Avviso",
  },
  es: {
    title: "Importar desde UniFi",
    subtitle: "Selecciona los dispositivos del sitio vinculado",
    eyebrow: "UniFi",
    closeAria: "Cerrar",
    cancel: "Cancelar",
    import: "Importar",
    importing: "Importando…",
    loading: "Cargando dispositivos…",
    noLink: "Ningún sitio UniFi vinculado. Vincula primero un sitio del tenant global.",
    empty: "No se encontraron dispositivos en este sitio.",
    globalBadge: "Tenant global · Site Manager",
    filterAll: "Todos",
    filterSwitch: "Switches",
    filterAp: "Puntos de acceso Wi‑Fi",
    filterGateway: "Pasarelas / routers",
    alreadyImported: "Ya importado",
    selected: "{count} seleccionados",
    importSuccess: "{count} dispositivo(s) importado(s).",
    importPartial: "{ok} importados, {fail} con error.",
    selectAtLeast: "Selecciona al menos un dispositivo.",
    loadError: "No se pudieron cargar los dispositivos UniFi.",
    unclassified: "Tipo no reconocido — no importable",
    warningPrefix: "Aviso",
  },
};

function pickCopy(locale) {
  return COPY[locale] || COPY.en;
}

function normalizeMac(mac) {
  return String(mac || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-f0-9]/g, "");
}

function deviceKey(device) {
  return String(device.id || device.macNormalized || device.mac || "");
}

const UNIFI_IMPORTABLE_MODULES = new Set(["Switch", "BorneWifi", "Routeur"]);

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

export default function UnifiImportModal({
  open,
  clientId,
  existingEquipment = [],
  onClose,
  onImported,
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => pickCopy(locale), [locale]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [link, setLink] = useState(null);
  const [devices, setDevices] = useState([]);
  const [warning, setWarning] = useState(null);
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState(() => new Set());

  const importedMacs = useMemo(() => {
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
    if (!open || !clientId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setSelected(new Set());
      try {
        const linkRes = await getClientUnifiLink(clientId);
        const current = linkRes?.link || null;
        if (cancelled) return;
        setLink(current);
        if (
          !current?.linked ||
          current.mappingMode === "dedicated" ||
          !current.hostId ||
          !current.siteId
        ) {
          setDevices([]);
          setWarning(null);
          return;
        }
        const devicesRes = await fetchUnifiDevices({
          hostId: current.hostId,
          siteId: current.siteId,
          siteName: current.siteName || undefined,
        });
        if (cancelled) return;
        setDevices(devicesRes.devices || []);
        setWarning(devicesRes.warning || null);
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

  const importableDevices = useMemo(() => devices.filter(isUnifiImportableDevice), [devices]);

  const filtered = useMemo(() => {
    if (filter === "switch") return importableDevices.filter((d) => d.category === "switch");
    if (filter === "ap") return importableDevices.filter((d) => d.category === "ap");
    if (filter === "gateway") {
      return importableDevices.filter((d) => d.category === "gateway" || d.category === "router");
    }
    return importableDevices;
  }, [importableDevices, filter]);

  if (!open) return null;

  const toggle = (key) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleImport = async () => {
    const toImport = filtered.filter(
      (d) => selected.has(deviceKey(d)) && isUnifiImportableDevice(d),
    );
    if (!toImport.length) {
      showError(copy.selectAtLeast);
      return;
    }
    setImporting(true);
    let ok = 0;
    let fail = 0;
    for (const device of toImport) {
      const already =
        (device.macNormalized && importedMacs.has(device.macNormalized)) ||
        (device.id && importedMacs.has(String(device.id)));
      if (already) continue;
      const moduleKey = device.moduleKey;
      if (!UNIFI_IMPORTABLE_MODULES.has(moduleKey)) {
        fail += 1;
        continue;
      }
      try {
        await createEquipment(clientId, moduleKey, mapDeviceToFormData(device));
        ok += 1;
      } catch (err) {
        console.error("[unifi import]", err);
        fail += 1;
      }
    }
    setImporting(false);
    if (ok && !fail) showSuccess(copy.importSuccess.replace("{count}", String(ok)));
    else if (ok)
      showSuccess(copy.importPartial.replace("{ok}", String(ok)).replace("{fail}", String(fail)));
    else
      showError(
        copy.importPartial.replace("{ok}", "0").replace("{fail}", String(fail || toImport.length)),
      );
    if (ok) {
      onImported?.();
      onClose?.();
    }
  };

  return createPortal(
    <div
      className={formStyles.overlay}
      onClick={importing ? undefined : onClose}
      role="presentation"
    >
      <div
        className={formStyles.shell}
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
              <p className={formStyles.subtitle}>
                {link?.linked && link?.mappingMode !== "dedicated"
                  ? `${copy.globalBadge}${link.siteName ? ` — ${link.siteName}` : ""}`
                  : copy.subtitle}
              </p>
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
              <p className={formStyles.sectionDesc}>{copy.loading}</p>
            ) : !link?.linked ||
              link?.mappingMode === "dedicated" ||
              !link?.hostId ||
              !link?.siteId ? (
              <p className={formStyles.sectionDesc}>{copy.noLink}</p>
            ) : (
              <>
                {warning ? (
                  <p
                    className={formStyles.sectionDesc}
                    style={{ marginBottom: "0.85rem", color: "var(--msp-warn, #b45309)" }}
                  >
                    {copy.warningPrefix} : {warning}
                  </p>
                ) : null}
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "0.4rem",
                    marginBottom: "0.85rem",
                  }}
                >
                  {[
                    ["all", copy.filterAll],
                    ["switch", copy.filterSwitch],
                    ["ap", copy.filterAp],
                    ["gateway", copy.filterGateway],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={filter === id ? formStyles.primaryBtn : formStyles.ghostBtn}
                      onClick={() => setFilter(id)}
                      style={{ padding: "0.35rem 0.7rem", fontSize: "0.78rem" }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {filtered.length === 0 ? (
                  <p className={formStyles.sectionDesc}>{copy.empty}</p>
                ) : (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "0.45rem",
                      maxHeight: "min(420px, 50vh)",
                      overflow: "auto",
                    }}
                  >
                    {filtered.map((device) => {
                      const key = deviceKey(device);
                      const already =
                        (device.macNormalized && importedMacs.has(device.macNormalized)) ||
                        (device.id && importedMacs.has(String(device.id)));
                      const isSelected = selected.has(key);
                      const canImport = isUnifiImportableDevice(device);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => !already && canImport && toggle(key)}
                          disabled={already || !canImport}
                          style={{
                            display: "flex",
                            alignItems: "flex-start",
                            gap: "0.65rem",
                            textAlign: "left",
                            padding: "0.7rem 0.8rem",
                            borderRadius: 10,
                            border: `1px solid ${isSelected ? "var(--msp-accent, #2b5fab)" : "var(--msp-border-light, #e2e8f0)"}`,
                            background:
                              already || !canImport
                                ? "var(--msp-surface-2, #f7f9fc)"
                                : isSelected
                                  ? "rgba(43,95,171,0.06)"
                                  : "var(--msp-surface, #fff)",
                            cursor: already || !canImport ? "default" : "pointer",
                            opacity: already || !canImport ? 0.65 : 1,
                            font: "inherit",
                            color: "inherit",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected || already}
                            readOnly
                            disabled={already || !canImport}
                            style={{ marginTop: 3 }}
                          />
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <strong style={{ display: "block", fontSize: "0.88rem" }}>
                              {device.name}
                            </strong>
                            <span
                              style={{ fontSize: "0.75rem", color: "var(--msp-muted, #5c6b82)" }}
                            >
                              {[
                                device.model,
                                device.ip,
                                device.mac,
                                device.moduleKey || device.category,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                            {already ? (
                              <span
                                style={{
                                  display: "block",
                                  fontSize: "0.7rem",
                                  marginTop: 2,
                                  color: "var(--msp-muted, #5c6b82)",
                                }}
                              >
                                {copy.alreadyImported}
                              </span>
                            ) : !canImport ? (
                              <span
                                style={{
                                  display: "block",
                                  fontSize: "0.7rem",
                                  marginTop: 2,
                                  color: "var(--msp-muted, #5c6b82)",
                                }}
                              >
                                {copy.unclassified}
                              </span>
                            ) : null}
                          </span>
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
            {copy.selected.replace("{count}", String(selected.size))}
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
              disabled={importing || loading || !link?.linked || selected.size === 0}
            >
              <Icon
                icon={importing ? "mdi:loading" : "simple-icons:ubiquiti"}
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
