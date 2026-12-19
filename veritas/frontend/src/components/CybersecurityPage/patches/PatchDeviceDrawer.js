import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { fetchDevicePatchCves } from "../../../api/cyber/patches";
import { CloseIcon } from "../../Misc/Icons/AppIcons";
import ProFeatureBadge from "../../Misc/ProFeature/ProFeatureBadge";
import msp from "../AntivirusMspDashboard.module.css";
import s from "./Patches.module.css";
import { fmt } from "./patchesI18n";
import { SEVERITY_TONE, STATUS_TONE } from "./patchUtils";
import { Chip } from "./patchTableKit";
import { CveExploitChips, MSRC_CVE_URL } from "./PatchCvesView";

/** Side panel: the CVEs one machine is missing. */
export default function PatchDeviceDrawer({
  copy,
  device,
  canAct,
  deployLocked = false,
  onClose,
  onDeploy,
  onOpenEquipment,
  formatDate,
}) {
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    if (!device) return undefined;
    const controller = new AbortController();
    setState({ loading: true, data: null, error: null });
    fetchDevicePatchCves(device.family, device.id, controller.signal)
      .then((data) => setState({ loading: false, data, error: null }))
      .catch((error) => {
        if (error?.name === "AbortError") return;
        setState({ loading: false, data: null, error: error?.message || copy.toasts.loadError });
      });
    return () => controller.abort();
  }, [device, copy.toasts.loadError]);

  useEffect(() => {
    if (!device) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [device, onClose]);

  if (!device) return null;
  const ex = device.exposure || {};
  const os = device.os || {};
  const version = os.build != null ? `${os.build}${os.ubr != null ? `.${os.ubr}` : ""}` : "—";
  const cves = state.data?.cves || [];
  const reason = ex.reason ? copy.reasons[ex.reason] : null;

  return createPortal(
    <div className={s.drawerOverlay} onClick={onClose} role="presentation">
      <aside
        className={s.drawer}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="patch-drawer-title"
      >
        <header className={s.drawerHead}>
          <div>
            <h2 className={s.drawerTitle} id="patch-drawer-title">
              {fmt(copy.drawer.deviceTitle, { name: device.name })}
            </h2>
            <p className={s.drawerSub}>
              {device.clientName ? `${device.clientName} · ` : ""}
              {fmt(copy.drawer.deviceSubtitle, {
                os: [os.name, os.displayVersion].filter(Boolean).join(" ") || "Windows",
                version,
              })}
            </p>
          </div>
          <button
            type="button"
            className={`${s.iconAction} ${s.drawerClose}`}
            onClick={onClose}
            aria-label={copy.drawer.close}
          >
            <CloseIcon />
          </button>
        </header>
        <div className={s.drawerBody}>
          <div className={s.chips}>
            <Chip styles={msp} tone={STATUS_TONE[ex.status] || "neutral"}>
              {copy.status[ex.status] || ex.status}
            </Chip>
            {ex.cves > 0 ? (
              <Chip styles={msp} tone="neutral">
                {fmt(copy.counts.cves, { n: ex.cves })}
              </Chip>
            ) : null}
            {ex.exploited > 0 ? (
              <Chip styles={msp} tone="bad">
                {fmt(copy.devices.exploited, { n: ex.exploited })}
              </Chip>
            ) : null}
            {ex.critical > 0 ? (
              <Chip styles={msp} tone="warn">
                {fmt(copy.devices.critical, { n: ex.critical })}
              </Chip>
            ) : null}
          </div>
          {reason ? <p className={s.note}>{reason}</p> : null}
          {ex.latestKb && os.build != null ? (
            <p className={s.note}>
              {fmt(copy.drawer.latest, { kb: ex.latestKb, version: `${os.build}.${ex.latestUbr}` })}
            </p>
          ) : null}
          {state.loading ? <p className={s.note}>{copy.drawer.loading}</p> : null}
          {state.error ? <p className={s.formError}>{state.error}</p> : null}
          {!state.loading && !state.error && !cves.length && ex.status === "ok" ? (
            <p className={s.note}>{copy.drawer.none}</p>
          ) : null}
          {cves.length ? (
            <ul className={s.drawerList}>
              {cves.map((cve) => (
                <li key={cve.cveId} className={s.drawerItem}>
                  <span className={s.drawerItemTitle}>{cve.title || cve.cveId}</span>
                  <span className={s.chips}>
                    {cve.severity ? (
                      <Chip styles={msp} tone={SEVERITY_TONE[cve.severity] || "neutral"}>
                        {copy.severity[cve.severity] || cve.severity}
                      </Chip>
                    ) : null}
                  </span>
                  <span className={s.drawerItemMeta}>
                    <a
                      className={`${s.extLink} ${s.mono}`}
                      href={`${MSRC_CVE_URL}${encodeURIComponent(cve.cveId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {cve.cveId}
                    </a>
                    {cve.cvss != null ? <span>CVSS {cve.cvss.toFixed(1)}</span> : null}
                    {cve.releasedAt ? <span>{formatDate(cve.releasedAt)}</span> : null}
                    {cve.kb ? <span className={s.mono}>{cve.kb}</span> : null}
                    <CveExploitChips copy={copy} cve={cve} formatDate={formatDate} />
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {state.data?.truncated ? (
            <p className={s.note}>{fmt(copy.cves.truncated, { n: cves.length })}</p>
          ) : null}
        </div>
        <footer className={s.drawerFoot}>
          <button type="button" className={s.btn} onClick={() => onOpenEquipment(device)}>
            <Icon icon="mdi:open-in-new" aria-hidden />
            {copy.devices.openDevice}
          </button>
          {canAct ? (
            <button
              type="button"
              className={`${s.btn} ${s.btnPrimary}`}
              onClick={() => onDeploy([device.key])}
            >
              <Icon icon="mdi:rocket-launch-outline" aria-hidden />
              {copy.drawer.deploy}
              {deployLocked ? <ProFeatureBadge variant="inline" /> : null}
            </button>
          ) : null}
        </footer>
      </aside>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
