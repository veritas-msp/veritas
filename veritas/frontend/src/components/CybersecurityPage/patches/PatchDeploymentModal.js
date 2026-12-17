import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import form from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import { CloseIcon } from "../../Misc/Icons/AppIcons";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";
import msp from "../AntivirusMspDashboard.module.css";
import s from "./Patches.module.css";
import { fmt } from "./patchesI18n";
import {
  STATUS_TONE,
  contentLabel,
  deploymentDraftError,
  deviceSearchText,
  initialTargetKeys,
  parseKbList,
  toDateTimeLocal,
} from "./patchUtils";
import { Chip } from "./patchTableKit";

const SECTIONS = [
  { id: "targets", icon: "mdi:monitor-multiple" },
  { id: "content", icon: "mdi:package-down" },
  { id: "schedule", icon: "mdi:calendar-clock-outline" },
  { id: "reboot", icon: "mdi:restart" },
];
const EXPIRY_OPTIONS = [4, 8, 24, 48, 72, 168];
const ERROR_SECTION = {
  targets: "targets",
  kbs: "content",
  pilot: "schedule",
  startAt: "schedule",
  rebootTime: "reboot",
};

export function emptyDeploymentDraft(devices, keys) {
  return {
    name: "",
    targetKeys: initialTargetKeys(devices, keys),
    scope: "security",
    kbsText: "",
    startMode: "now",
    startAt: toDateTimeLocal(Date.now() + 60 * 60_000),
    pilot: false,
    pilotKeys: new Set(),
    waveDelayHours: 24,
    haltOnFailure: true,
    jobExpiryHours: 24,
    reboot: "never",
    rebootTime: "22:00",
  };
}

function Choice({ name, value, current, title, hint, onChange, children }) {
  const active = current === value;
  return (
    <label className={`${s.choice} ${active ? s.choiceActive : ""}`}>
      <input
        type="radio"
        name={name}
        value={value}
        checked={active}
        onChange={() => onChange(value)}
      />
      <span className={s.choiceTitle}>{title}</span>
      {hint ? <span className={s.choiceHint}>{hint}</span> : null}
      {active && children ? <span className={s.choiceExtra}>{children}</span> : null}
    </label>
  );
}

export default function PatchDeploymentModal({
  open,
  copy,
  devices,
  draft,
  setDraft,
  saving,
  timeZone,
  onClose,
  onSubmit,
}) {
  const m = copy.modal;
  const [section, setSection] = useState("targets");
  const [pickSearch, setPickSearch] = useState("");
  const [showError, setShowError] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSection("targets");
    setPickSearch("");
    setShowError(false);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, saving, onClose]);

  const visibleDevices = useMemo(() => {
    const q = pickSearch.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    return q ? devices.filter((d) => deviceSearchText(d).includes(q)) : devices;
  }, [devices, pickSearch]);

  if (!open || !draft) return null;

  const patch = (p) => setDraft((prev) => ({ ...prev, ...p }));
  const toggleKey = (field, key) =>
    setDraft((prev) => {
      const next = new Set(prev[field]);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return { ...prev, [field]: next };
    });
  const pickWhere = (predicate) =>
    patch({ targetKeys: new Set(devices.filter(predicate).map((d) => d.key)) });

  const error = deploymentDraftError(draft);
  const errorText = error ? m.errors[error] : null;
  const selectedDevices = devices.filter((d) => draft.targetKeys.has(d.key));
  const pilotCount = selectedDevices.filter((d) => draft.pilotKeys.has(d.key)).length;
  const kbs = draft.scope === "kbs" ? parseKbList(draft.kbsText) || [] : [];
  const summaryContent = contentLabel(copy, {
    scope: draft.scope === "all" ? "all" : "security",
    kbs: draft.scope === "kbs" ? kbs : undefined,
  });

  const submit = () => {
    if (error) {
      setShowError(true);
      setSection(ERROR_SECTION[error] || section);
      return;
    }
    onSubmit();
  };

  const sectionDone = {
    targets: draft.targetKeys.size > 0,
    content: draft.scope !== "kbs" || kbs.length > 0,
    schedule: !["pilot", "startAt"].includes(error),
    reboot: error !== "rebootTime",
  };

  const renderTargets = () => (
    <>
      <div className={form.sectionHead}>
        <h3 className={form.sectionTitle}>{m.targetsTitle}</h3>
      </div>
      <p className={s.note}>{m.targetsHint}</p>
      <div className={s.pickTools}>
        <input
          type="search"
          className={`${form.input} ${s.pickSearch}`}
          value={pickSearch}
          onChange={(e) => setPickSearch(e.target.value)}
          placeholder={copy.search.devices}
          aria-label={copy.search.devices}
        />
        <button
          type="button"
          className={s.btn}
          onClick={() => pickWhere((d) => d.exposure?.status === "vulnerable")}
        >
          {m.pickVulnerable}
        </button>
        <button
          type="button"
          className={s.btn}
          onClick={() => pickWhere((d) => (d.exposure?.exploited || 0) > 0)}
        >
          {m.pickExploited}
        </button>
        <button type="button" className={s.btn} onClick={() => patch({ targetKeys: new Set() })}>
          {m.pickNone}
        </button>
      </div>
      <p className={s.note}>
        {fmt(m.targetsCount, { n: draft.targetKeys.size, total: devices.length })}
      </p>
      <div className={s.pickList} role="group" aria-label={m.targetsTitle}>
        {visibleDevices.map((d) => (
          <label key={d.key} className={s.pickRow}>
            <input
              type="checkbox"
              checked={draft.targetKeys.has(d.key)}
              onChange={() => toggleKey("targetKeys", d.key)}
            />
            <span className={s.cellStack}>
              <span className={s.cellMain}>{d.name}</span>
              <span className={s.cellSub}>
                {[d.clientName, d.os?.displayVersion, !d.online ? copy.devices.offline : null]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <Chip styles={msp} tone={STATUS_TONE[d.exposure?.status] || "neutral"}>
              {d.exposure?.cves > 0
                ? fmt(copy.counts.cves, { n: d.exposure.cves })
                : copy.status[d.exposure?.status] || "—"}
            </Chip>
          </label>
        ))}
      </div>
    </>
  );

  const renderContent = () => (
    <>
      <div className={form.sectionHead}>
        <h3 className={form.sectionTitle}>{m.contentTitle}</h3>
      </div>
      <div>
        <Choice
          name="patch-scope"
          value="security"
          current={draft.scope}
          title={m.scopeSecurity}
          hint={m.scopeSecurityHint}
          onChange={(v) => patch({ scope: v })}
        />
        <Choice
          name="patch-scope"
          value="all"
          current={draft.scope}
          title={m.scopeAll}
          hint={m.scopeAllHint}
          onChange={(v) => patch({ scope: v })}
        />
        <Choice
          name="patch-scope"
          value="kbs"
          current={draft.scope}
          title={m.scopeKbs}
          hint={m.scopeKbsHint}
          onChange={(v) => patch({ scope: v })}
        >
          <input
            type="text"
            className={form.input}
            value={draft.kbsText}
            onChange={(e) => patch({ kbsText: e.target.value })}
            placeholder={m.kbsPlaceholder}
            aria-label={m.scopeKbs}
          />
        </Choice>
      </div>
    </>
  );

  const renderSchedule = () => (
    <div className={s.stackGap}>
      <div className={form.sectionHead}>
        <h3 className={form.sectionTitle}>{m.scheduleTitle}</h3>
      </div>
      <div className={form.fieldGrid2}>
        <div className={`${form.field} ${form.fieldFull}`}>
          <label className={form.label} htmlFor="patch-deploy-name">
            {m.name}
          </label>
          <input
            id="patch-deploy-name"
            type="text"
            className={form.input}
            value={draft.name}
            maxLength={120}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder={fmt(m.namePlaceholder, { date: new Date().toLocaleDateString() })}
          />
        </div>
      </div>
      <div>
        <Choice
          name="patch-start"
          value="now"
          current={draft.startMode}
          title={m.startNow}
          onChange={(v) => patch({ startMode: v })}
        />
        <Choice
          name="patch-start"
          value="at"
          current={draft.startMode}
          title={m.startAt}
          onChange={(v) => patch({ startMode: v })}
        >
          <input
            type="datetime-local"
            className={form.input}
            value={draft.startAt}
            min={toDateTimeLocal(Date.now())}
            onChange={(e) => patch({ startAt: e.target.value })}
            aria-label={m.startAt}
          />
        </Choice>
      </div>
      <label className={s.checkLine}>
        <input
          type="checkbox"
          checked={draft.pilot}
          onChange={(e) => patch({ pilot: e.target.checked })}
        />
        <span className={s.choiceTitle}>{m.pilotToggle}</span>
      </label>
      {draft.pilot ? (
        <>
          <p className={s.note}>{m.pilotHint}</p>
          <p className={s.note}>{fmt(m.pilotPick, { n: pilotCount })}</p>
          <div className={s.pickList} role="group" aria-label={fmt(m.pilotPick, { n: pilotCount })}>
            {selectedDevices.map((d) => (
              <label key={d.key} className={s.pickRow}>
                <input
                  type="checkbox"
                  checked={draft.pilotKeys.has(d.key)}
                  onChange={() => toggleKey("pilotKeys", d.key)}
                />
                <span className={s.cellStack}>
                  <span className={s.cellMain}>{d.name}</span>
                  <span className={s.cellSub}>{d.clientName || ""}</span>
                </span>
                <span />
              </label>
            ))}
          </div>
          <div className={s.inlineField}>
            <label htmlFor="patch-wave-delay">{m.delay}</label>
            <input
              id="patch-wave-delay"
              type="number"
              min={0}
              max={168}
              className={`${form.input} ${s.smallInput}`}
              value={draft.waveDelayHours}
              onChange={(e) => patch({ waveDelayHours: e.target.value })}
            />
            <span>{m.hours}</span>
          </div>
          <label className={s.checkLine}>
            <input
              type="checkbox"
              checked={draft.haltOnFailure}
              onChange={(e) => patch({ haltOnFailure: e.target.checked })}
            />
            <span>{m.halt}</span>
          </label>
        </>
      ) : null}
      <div className={s.inlineField}>
        <label htmlFor="patch-expiry">{m.expiry}</label>
        <select
          id="patch-expiry"
          className={`${form.input} ${s.smallInput}`}
          value={draft.jobExpiryHours}
          onChange={(e) => patch({ jobExpiryHours: Number(e.target.value) })}
        >
          {EXPIRY_OPTIONS.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
        <span>{m.hours}</span>
      </div>
      <p className={s.note}>{m.expiryHint}</p>
    </div>
  );

  const renderReboot = () => (
    <>
      <div className={form.sectionHead}>
        <h3 className={form.sectionTitle}>{m.rebootTitle}</h3>
      </div>
      <div>
        <Choice
          name="patch-reboot"
          value="never"
          current={draft.reboot}
          title={m.rebootNever}
          hint={m.rebootNeverHint}
          onChange={(v) => patch({ reboot: v })}
        />
        <Choice
          name="patch-reboot"
          value="if_required"
          current={draft.reboot}
          title={m.rebootIfRequired}
          hint={m.rebootIfRequiredHint}
          onChange={(v) => patch({ reboot: v })}
        />
        <Choice
          name="patch-reboot"
          value="scheduled"
          current={draft.reboot}
          title={m.rebootScheduled}
          hint={fmt(m.rebootScheduledHint, { tz: timeZone })}
          onChange={(v) => patch({ reboot: v })}
        >
          <input
            type="time"
            className={`${form.input} ${s.smallInput}`}
            value={draft.rebootTime}
            onChange={(e) => patch({ rebootTime: e.target.value })}
            aria-label={m.rebootScheduled}
          />
        </Choice>
      </div>
    </>
  );

  const content = {
    targets: renderTargets,
    content: renderContent,
    schedule: renderSchedule,
    reboot: renderReboot,
  }[section]();

  const scheduled = draft.startMode === "at";
  return createPortal(
    <div className={form.overlay} onClick={saving ? undefined : onClose} role="presentation">
      <div
        className={form.shell}
        style={{ maxWidth: "min(860px, 100%)" }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="patch-deploy-title"
      >
        <div className={form.accentBar} aria-hidden />
        <header className={form.header}>
          <div className={form.headerMain}>
            <div className={form.headerIconWrap} aria-hidden>
              <Icon icon="mdi:rocket-launch-outline" />
            </div>
            <div className={form.headerText}>
              <p className={form.eyebrow}>{m.eyebrow}</p>
              <h2 className={form.title} id="patch-deploy-title">
                {m.title}
              </h2>
              <p className={form.subtitle}>{m.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            className={form.closeBtn}
            onClick={onClose}
            disabled={saving}
            aria-label={m.cancel}
          >
            <CloseIcon />
          </button>
        </header>
        <div className={form.body}>
          <nav className={form.nav} aria-label={m.sectionsAria}>
            <UiKitSlidingIndicator variant="none" className={form.navIndicator} />
            {SECTIONS.map((sec) => (
              <button
                key={sec.id}
                type="button"
                className={`${form.navItem} ${section === sec.id ? form.navItemActive : ""}`}
                onClick={() => setSection(sec.id)}
                aria-current={section === sec.id ? "step" : undefined}
              >
                <Icon icon={sec.icon} className={form.navItemIcon} aria-hidden />
                <span className={form.navItemText}>
                  <span className={form.navItemLabel}>{m.sections[sec.id].label}</span>
                  <span className={form.navItemHint}>{m.sections[sec.id].hint}</span>
                </span>
                {sec.id === "targets" && draft.targetKeys.size ? (
                  <span className={form.navBadge}>{draft.targetKeys.size}</span>
                ) : sectionDone[sec.id] ? (
                  <span className={form.navBadge}>✓</span>
                ) : null}
              </button>
            ))}
          </nav>
          <div className={form.content}>{content}</div>
        </div>
        <footer className={form.footer}>
          <span className={form.footerHint}>
            {showError && errorText ? (
              <span className={s.formError}>{errorText}</span>
            ) : (
              fmt(m.footer, { n: draft.targetKeys.size, content: summaryContent })
            )}
          </span>
          <div className={form.footerActions}>
            <button type="button" className={form.ghostBtn} onClick={onClose} disabled={saving}>
              {m.cancel}
            </button>
            <button type="button" className={form.primaryBtn} onClick={submit} disabled={saving}>
              {saving ? (
                <>
                  <Icon icon="mdi:loading" className={form.spinning} aria-hidden />
                  {m.creating}
                </>
              ) : (
                <>
                  <Icon icon={scheduled ? "mdi:calendar-check" : "mdi:rocket-launch"} aria-hidden />
                  {scheduled ? m.schedule : m.launch}
                </>
              )}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
