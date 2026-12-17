import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { Switch } from "../AdminPage/AdminUi";
import { UiKitAlert, UiKitButton, UiKitPanel, uiKitLayoutsStyles as kit } from "../UiKit";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { interpolate } from "../../i18n/translate";
import {
  fetchNotificationPreferences,
  saveNotificationPreferences,
  sendTestNotification,
} from "../../api/notifications/notifications";
import {
  DEFAULT_USER_IN_APP_PREFERENCES,
  IN_APP_CATEGORIES,
  IN_APP_EVENT_CATALOG,
  normalizeInAppSettings,
  normalizeUserInAppPreferences,
} from "../../utils/notifications/inAppNotificationSettings";
import { getNotificationCenterCopy } from "./notificationCenterI18n";
import { previewNotificationSound } from "./notificationAnnouncer";
import { reloadNotificationCenterState } from "./notificationCenterStore";
import styles from "./NotificationPreferencesPanel.module.css";

const SAVE_DEBOUNCE_MS = 350;

function desktopPermission() {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return window.Notification.permission;
}

function PreferenceRow({ icon, label, hint, note, checked, onChange, disabled, extra }) {
  return (
    <div className={`${styles.row} ${disabled ? styles.rowDisabled : ""}`.trim()}>
      <span className={styles.rowIcon} aria-hidden>
        <Icon icon={icon} />
      </span>
      <span className={styles.rowText}>
        <span className={styles.rowLabel}>{label}</span>
        {hint ? <span className={styles.rowHint}>{hint}</span> : null}
        {note}
      </span>
      {extra}
      <Switch checked={checked} onChange={onChange} disabled={disabled} />
    </div>
  );
}

/**
 * Mon profil › Notifications : comment être prévenu (cloche, fenêtre, son, notification du
 * système) et de quoi. Chaque changement est enregistré tout de suite.
 */
export default function NotificationPreferencesPanel() {
  const locale = useAppLocale();
  const copy = useMemo(() => getNotificationCenterCopy(locale), [locale]);
  const p = copy.prefs;
  const [loaded, setLoaded] = useState(false);
  const [admin, setAdmin] = useState(() => normalizeInAppSettings({ version: 2 }));
  const [prefs, setPrefs] = useState(DEFAULT_USER_IN_APP_PREFERENCES);
  const [saveState, setSaveState] = useState("idle");
  const [permission, setPermission] = useState(desktopPermission);
  const [testing, setTesting] = useState(false);
  const saveTimerRef = useRef(null);
  const pendingRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    fetchNotificationPreferences()
      .then((payload) => {
        if (cancelled) return;
        setAdmin(normalizeInAppSettings(payload?.adminDefaults));
        setPrefs(normalizeUserInAppPreferences(payload?.userPreferences));
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const flush = useCallback(async () => {
    const next = pendingRef.current;
    pendingRef.current = null;
    if (!next) return;
    setSaveState("saving");
    try {
      await saveNotificationPreferences(next);
      setSaveState("saved");
      reloadNotificationCenterState();
    } catch {
      setSaveState("error");
      toast.error(p.saveError);
    }
  }, [p.saveError]);

  // Enregistrement immédiat, regroupé quand plusieurs interrupteurs bougent vite.
  const update = useCallback(
    (producer) => {
      setPrefs((prev) => {
        const next = normalizeUserInAppPreferences(producer(prev));
        pendingRef.current = next;
        return next;
      });
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(flush, SAVE_DEBOUNCE_MS);
    },
    [flush],
  );

  useEffect(
    () => () => {
      clearTimeout(saveTimerRef.current);
      if (pendingRef.current) flush();
    },
    [flush],
  );

  const setDelivery = (field, value) =>
    update((prev) => ({ ...prev, delivery: { ...prev.delivery, [field]: value } }));

  const setEvent = (key, value) =>
    update((prev) => ({ ...prev, events: { ...prev.events, [key]: { enabled: value } } }));

  const toggleDesktop = async (value) => {
    if (!value) {
      setDelivery("desktop", false);
      return;
    }
    let current = desktopPermission();
    if (current === "default") {
      try {
        current = await window.Notification.requestPermission();
      } catch {
        current = desktopPermission();
      }
      setPermission(current);
    }
    setDelivery("desktop", current === "granted");
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      await sendTestNotification(locale);
      // La fenêtre de la notification elle-même suffit ; sinon, confirmer l'envoi.
      if (admin.enabled === false || prefs.enabled === false || !prefs.delivery.toast) {
        toast.info(p.testSent, { autoClose: 2500 });
      }
    } catch {
      toast.error(p.saveError);
    } finally {
      setTesting(false);
    }
  };

  const adminOff = admin.enabled === false;
  const userOn = prefs.enabled !== false;
  const receiving = !adminOff && userOn;
  const activeCount = IN_APP_EVENT_CATALOG.filter(
    (def) =>
      receiving &&
      admin.events[def.key]?.enabled !== false &&
      prefs.events[def.key]?.enabled !== false,
  ).length;
  const availableKeys = IN_APP_EVENT_CATALOG.filter(
    (def) => admin.events[def.key]?.enabled !== false,
  );
  const allOn = availableKeys.every((def) => prefs.events[def.key]?.enabled !== false);

  const desktopNote =
    permission === "unsupported" ? (
      <span className={styles.rowNote}>{p.desktopUnsupported}</span>
    ) : permission === "denied" ? (
      <span className={styles.rowNoteWarn}>{p.desktopBlocked}</span>
    ) : null;

  const saveChip =
    saveState === "saving" ? (
      <span className={styles.saveChip}>
        <Icon icon="mdi:loading" className={styles.spin} aria-hidden />
      </span>
    ) : saveState === "saved" ? (
      <span className={`${styles.saveChip} ${styles.saveChipOk}`}>
        <Icon icon="mdi:check" aria-hidden />
        {p.saved}
      </span>
    ) : null;

  return (
    <div className={kit.settingsGrid}>
      <UiKitPanel
        bare
        title={p.receptionTitle}
        description={p.receptionDescription}
        titleMeta={saveChip}
        className={kit.settingsPanelFull}
      >
        {adminOff ? <UiKitAlert tone="warn">{p.adminOff}</UiKitAlert> : null}
        <div className={`${styles.rows} ${!loaded ? styles.loading : ""}`.trim()}>
          <PreferenceRow
            icon="mdi:bell-ring-outline"
            label={p.master}
            hint={p.masterHint}
            checked={userOn}
            disabled={adminOff}
            onChange={(value) => update((prev) => ({ ...prev, enabled: value }))}
          />
          <PreferenceRow
            icon="mdi:message-badge-outline"
            label={p.toast}
            hint={p.toastHint}
            checked={prefs.delivery.toast}
            disabled={!receiving}
            onChange={(value) => setDelivery("toast", value)}
          />
          <PreferenceRow
            icon="mdi:volume-high"
            label={p.sound}
            hint={p.soundHint}
            checked={prefs.delivery.sound}
            disabled={!receiving}
            onChange={(value) => setDelivery("sound", value)}
            extra={
              <button
                type="button"
                className={styles.iconBtn}
                onClick={() => previewNotificationSound()}
                title={p.sound}
                aria-label={p.sound}
                disabled={!receiving}
              >
                <Icon icon="mdi:play-circle-outline" />
              </button>
            }
          />
          <PreferenceRow
            icon="mdi:monitor-dashboard"
            label={p.desktop}
            hint={p.desktopHint}
            checked={prefs.delivery.desktop && permission === "granted"}
            disabled={!receiving || permission === "unsupported" || permission === "denied"}
            onChange={toggleDesktop}
            note={desktopNote}
          />
        </div>
        <div className={styles.actions}>
          <UiKitButton
            variant="secondary"
            icon="mdi:bell-check-outline"
            onClick={sendTest}
            disabled={!receiving || testing}
          >
            {p.test}
          </UiKitButton>
        </div>
      </UiKitPanel>

      <UiKitPanel
        bare
        title={p.eventsTitle}
        description={interpolate(p.eventsDescription, {
          count: activeCount,
          total: IN_APP_EVENT_CATALOG.length,
        })}
        className={kit.settingsPanelFull}
      >
        <div className={`${styles.categories} ${!receiving ? styles.categoriesOff : ""}`.trim()}>
          {IN_APP_CATEGORIES.map((category) => {
            const defs = IN_APP_EVENT_CATALOG.filter((def) => def.category === category.key);
            const label = copy.categories[category.key];
            return (
              <section key={category.key} className={styles.category}>
                <header className={styles.categoryHeader}>
                  <Icon icon={category.icon} className={styles.categoryIcon} aria-hidden />
                  <span className={styles.categoryText}>
                    <span className={styles.categoryLabel}>{label.label}</span>
                    <span className={styles.categoryHint}>{label.description}</span>
                  </span>
                </header>
                <div className={styles.events}>
                  {defs.map((def) => {
                    const event = copy.events[def.key];
                    const adminEnabled = admin.events[def.key]?.enabled !== false;
                    const checked = adminEnabled && prefs.events[def.key]?.enabled !== false;
                    return (
                      <div
                        key={def.key}
                        className={`${styles.event} ${checked && receiving ? styles.eventOn : ""} ${!adminEnabled ? styles.eventLocked : ""}`.trim()}
                      >
                        <span className={styles.eventIcon} aria-hidden>
                          <Icon icon={def.icon} />
                        </span>
                        <span className={styles.eventText}>
                          <span className={styles.eventLabel}>{event.label}</span>
                          <span className={styles.eventHint}>
                            {adminEnabled ? event.description : p.lockedByAdmin}
                          </span>
                        </span>
                        <Switch
                          checked={checked}
                          disabled={!adminEnabled || !receiving}
                          onChange={(value) => setEvent(def.key, value)}
                        />
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
        <div className={styles.actions}>
          {!allOn ? (
            <UiKitButton
              variant="ghost"
              icon="mdi:toggle-switch-outline"
              disabled={!receiving}
              onClick={() =>
                update((prev) => ({
                  ...prev,
                  events: Object.fromEntries(
                    IN_APP_EVENT_CATALOG.map((def) => [def.key, { enabled: true }]),
                  ),
                }))
              }
            >
              {p.allOn}
            </UiKitButton>
          ) : null}
          <UiKitButton
            variant="ghost"
            icon="mdi:restore"
            onClick={() => update(() => DEFAULT_USER_IN_APP_PREFERENCES)}
          >
            {p.reset}
          </UiKitButton>
        </div>
      </UiKitPanel>
    </div>
  );
}
