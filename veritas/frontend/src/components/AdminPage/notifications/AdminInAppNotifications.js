import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { Switch } from "../AdminUi";
import { UiKitAlert, UiKitButton } from "../../UiKit";
import SettingsSection from "../platform/AdminGeneralSettingsSection";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import {
  fetchAdminInAppSettings,
  saveAdminInAppSettings,
} from "../../../api/notifications/notifications";
import {
  DEFAULT_IN_APP_SETTINGS,
  IN_APP_AUDIENCE_FIELDS,
  IN_APP_CATEGORIES,
  IN_APP_EVENT_CATALOG,
  normalizeInAppSettings,
} from "../../../utils/notifications/inAppNotificationSettings";
import { getNotificationCenterCopy } from "../../Notifications/notificationCenterI18n";
import { reloadNotificationCenterState } from "../../Notifications/notificationCenterStore";
import styles from "./AdminInAppNotifications.module.css";

const SAVE_DEBOUNCE_MS = 400;

/**
 * Administration › Notifications › Centre de notifications : ce que la cloche annonce, et à qui.
 * Une seule source de vérité (les e-mails ont leurs propres destinataires, dans
 * Administration › E-mails). Chaque changement est enregistré tout de suite.
 */
export default function AdminInAppNotifications() {
  const locale = useAppLocale();
  const copy = useMemo(() => getNotificationCenterCopy(locale), [locale]);
  const a = copy.admin;
  const [settings, setSettings] = useState(DEFAULT_IN_APP_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [saveState, setSaveState] = useState("idle");
  const pendingRef = useRef(null);
  const timerRef = useRef(null);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const payload = await fetchAdminInAppSettings();
      setSettings(normalizeInAppSettings(payload?.settings));
      setLoaded(true);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const flush = useCallback(async () => {
    const next = pendingRef.current;
    pendingRef.current = null;
    if (!next) return;
    setSaveState("saving");
    try {
      const payload = await saveAdminInAppSettings(next);
      if (!pendingRef.current) setSettings(normalizeInAppSettings(payload?.settings || next));
      setSaveState("saved");
      reloadNotificationCenterState();
    } catch {
      setSaveState("error");
      toast.error(a.saveError);
    }
  }, [a.saveError]);

  const update = useCallback(
    (producer) => {
      setSettings((prev) => {
        const next = normalizeInAppSettings({ ...producer(prev), version: 2 });
        pendingRef.current = next;
        return next;
      });
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flush, SAVE_DEBOUNCE_MS);
    },
    [flush],
  );

  useEffect(
    () => () => {
      clearTimeout(timerRef.current);
      if (pendingRef.current) flush();
    },
    [flush],
  );

  const setEventField = (key, field, value) =>
    update((prev) => ({
      ...prev,
      events: { ...prev.events, [key]: { ...prev.events[key], [field]: value } },
    }));

  const audienceCopy = (eventKey, field) => {
    if (field === "notifyTeamWhenUnassigned" && eventKey === "ticket_commented") {
      return copy.audience.notifyTeamWhenUnassignedComment;
    }
    return copy.audience[field];
  };

  const masterOn = settings.enabled !== false;

  const saveChip =
    saveState === "saving" ? (
      <span className={styles.saveChip}>
        <Icon icon="mdi:loading" className={styles.spin} aria-hidden />
      </span>
    ) : saveState === "saved" ? (
      <span className={`${styles.saveChip} ${styles.saveChipOk}`}>
        <Icon icon="mdi:check" aria-hidden />
        {a.saved}
      </span>
    ) : null;

  return (
    <div className={styles.page}>
      {/* Hors du flux : l'apparition de « enregistré » ne décale pas les réglages sous le clic. */}
      <div className={styles.saveFloat} aria-live="polite">
        {saveChip}
      </div>
      <div className={styles.scroll}>
        <SettingsSection title={a.title} description={a.description} icon="mdi:bell-cog-outline">
          {loadError ? (
            <UiKitAlert tone="error">
              {a.loadError}{" "}
              <button type="button" className={styles.linkBtn} onClick={load}>
                {copy.actions.retry}
              </button>
            </UiKitAlert>
          ) : null}

          <div className={`${styles.master} ${!loaded ? styles.loading : ""}`.trim()}>
            <span className={styles.masterIcon} aria-hidden>
              <Icon icon={masterOn ? "mdi:bell-ring-outline" : "mdi:bell-off-outline"} />
            </span>
            <span className={styles.masterText}>
              <span className={styles.masterLabel}>{a.master}</span>
              <span className={styles.masterHint}>{a.masterHint}</span>
            </span>
            <Switch
              checked={masterOn}
              disabled={!loaded}
              onChange={(value) => update((prev) => ({ ...prev, enabled: value }))}
            />
          </div>

          <div className={`${styles.categories} ${!masterOn || !loaded ? styles.off : ""}`.trim()}>
            {IN_APP_CATEGORIES.map((category) => {
              const defs = IN_APP_EVENT_CATALOG.filter((def) => def.category === category.key);
              const label = copy.categories[category.key];
              return (
                <section key={category.key} className={styles.category}>
                  <header className={styles.categoryHeader}>
                    <Icon icon={category.icon} className={styles.categoryIcon} aria-hidden />
                    <h3 className={styles.categoryLabel}>{label.label}</h3>
                    <span className={styles.categoryHint}>{label.description}</span>
                  </header>
                  <ul className={styles.events}>
                    {defs.map((def) => {
                      const event = settings.events[def.key] || {};
                      const enabled = event.enabled !== false;
                      const fields = IN_APP_AUDIENCE_FIELDS.filter(
                        (field) => field in def.defaults,
                      );
                      const text = copy.events[def.key];
                      return (
                        <li
                          key={def.key}
                          className={`${styles.event} ${enabled ? styles.eventOn : ""}`.trim()}
                        >
                          <div className={styles.eventMain}>
                            <span className={styles.eventIcon} aria-hidden>
                              <Icon icon={def.icon} />
                            </span>
                            <span className={styles.eventText}>
                              <span className={styles.eventLabel}>{text.label}</span>
                              <span className={styles.eventHint}>{text.description}</span>
                            </span>
                            <Switch
                              checked={enabled}
                              disabled={!masterOn || !loaded}
                              onChange={(value) => setEventField(def.key, "enabled", value)}
                            />
                          </div>
                          {fields.length && enabled ? (
                            <div className={styles.audienceBlock}>
                              {[
                                {
                                  key: "audience",
                                  title: a.audienceTitle,
                                  list: fields.filter((f) => f !== "excludeInternalComments"),
                                },
                                {
                                  key: "options",
                                  title: "",
                                  list: fields.filter((f) => f === "excludeInternalComments"),
                                },
                              ]
                                .filter((row) => row.list.length > 0)
                                .map((row) => (
                                  <div
                                    key={row.key}
                                    className={styles.audience}
                                    role="group"
                                    aria-label={`${text.label} — ${row.title || a.optionsTitle}`}
                                  >
                                    {row.title ? (
                                      <span className={styles.audienceTitle}>{row.title}</span>
                                    ) : null}
                                    {row.list.map((field) => {
                                      const on = event[field] === true;
                                      const fieldCopy = audienceCopy(def.key, field);
                                      const isExclusion = field === "excludeInternalComments";
                                      return (
                                        <button
                                          key={field}
                                          type="button"
                                          className={`${styles.chip} ${on ? styles.chipOn : ""} ${isExclusion ? styles.chipExclusion : ""}`.trim()}
                                          aria-pressed={on}
                                          aria-label={fieldCopy.label}
                                          title={fieldCopy.hint}
                                          disabled={!masterOn || !loaded}
                                          onClick={() => setEventField(def.key, field, !on)}
                                        >
                                          <Icon
                                            icon={
                                              on
                                                ? "mdi:check"
                                                : isExclusion
                                                  ? "mdi:eye-off-outline"
                                                  : "mdi:plus"
                                            }
                                            aria-hidden
                                          />
                                          {fieldCopy.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                ))}
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>

          <div className={styles.footer}>
            <span className={styles.footerHint}>
              <Icon icon="mdi:email-outline" aria-hidden />
              {a.emailsHint}
            </span>
            <UiKitButton
              variant="ghost"
              icon="mdi:restore"
              disabled={!loaded}
              onClick={() => update(() => DEFAULT_IN_APP_SETTINGS)}
            >
              {a.reset}
            </UiKitButton>
          </div>
        </SettingsSection>
      </div>
    </div>
  );
}
