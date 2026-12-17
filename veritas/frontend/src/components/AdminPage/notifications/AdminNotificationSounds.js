import { Icon } from "@iconify/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import {
  deleteNotificationSound,
  fetchNotificationSounds,
  renameNotificationSound,
  saveNotificationSoundUsages,
  uploadNotificationSound,
} from "../../../api/notifications/notificationSounds";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import {
  BUILTIN_SOUNDS,
  SOUND_BUILTIN,
  SOUND_BUILTIN_PREFIX,
  SOUND_NONE,
  SOUND_USAGE_KEYS,
  previewSound,
} from "../../../utils/notifications/notificationSoundPlayer";
import {
  ALERT_ANIMATIONS,
  DEFAULT_ALERT_ANIMATION,
  alertAnimationClass,
  normalizeAlertAnimation,
} from "../../EquipmentPage/supervision/alertPopupAnimations";
import { ResolvedNoticeCard } from "../../EquipmentPage/supervision/SupervisionResolvedNotice";
import {
  DEFAULT_RESOLVED_NOTICE,
  RESOLVED_NOTICE_ANIMATIONS,
  RESOLVED_NOTICE_POSITIONS,
  RESOLVED_NOTICE_SECONDS,
  RESOLVED_NOTICE_SEVERITIES,
  normalizeResolvedNotice,
} from "../../EquipmentPage/supervision/resolvedNoticeSettings";
import AdminPlatformShell from "../AdminPlatformShell";
import SettingsSection from "../platform/AdminGeneralSettingsSection";
import { Btn, BtnIcon, ConfirmModal, Select, Switch } from "../AdminUi";
import s from "./AdminNotificationSounds.module.css";

const COPY = {
  fr: {
    loading: "Chargement des paramètres des alertes…",
    animationTitle: "Animation de la popup « Nouvelle alerte »",
    animationHint:
      "Façon dont la popup apparaît sur le centre de supervision. Cliquez sur une animation pour la voir dans l’aperçu.",
    animations: {
      fade: { label: "Fondu (par défaut)", hint: "Apparaît doucement, sans mouvement brusque" },
      slide: { label: "Glissement", hint: "Descend depuis le haut" },
      zoom: { label: "Zoom", hint: "Grandit légèrement en apparaissant" },
      none: { label: "Aucune", hint: "S’affiche directement" },
      shake: { label: "Secousse", hint: "Apparaît puis tremble pour attirer l’œil" },
    },
    preview: "Aperçu",
    replay: "Rejouer",
    previewTitle: "Nouvelle alerte critique !",
    previewCompany: "Entreprise exemple",
    previewDevice: "SRV-DEMO",
    previewService: "Filesystem C:/",
    previewOutput: "CRIT - 97.4% used (195 of 200 GiB)",
    noticeTitle: "Avis « Alerte résolue »",
    noticeHint:
      "Petit avis discret, avec une flèche verte sortante, quand une alerte quitte la file en revenant à la normale. Son son se règle plus bas, à la ligne « Alerte résolue ».",
    noticeEnabled: "Afficher un avis quand une alerte se résout",
    noticeEnabledHint:
      "Seulement pour un retour à la normale constaté par la supervision, pas quand un technicien clôt l’alerte.",
    noticeSeverity: "Alertes annoncées",
    noticeSeverityHint: "Toutes, ou seulement les critiques qui retombent",
    noticeSeverities: { all: "Toutes les alertes", critical: "Critiques seulement" },
    noticePosition: "Coin de l’écran",
    noticePositionHint: "Où l’avis apparaît sur le centre de supervision",
    noticePositions: {
      "bottom-right": "En bas à droite (par défaut)",
      "bottom-left": "En bas à gauche",
      "top-right": "En haut à droite",
      "top-left": "En haut à gauche",
    },
    noticeDuration: "Durée d’affichage",
    noticeDurationHint: "L’avis repart seul ensuite ; un clic sur la croix le ferme avant",
    noticeAnimation: "Animation",
    noticeAnimationHint:
      "Façon dont l’avis apparaît puis repart (le glissement part du bord de l’écran)",
    noticeAnimations: {
      slide: "Glissement (par défaut)",
      fade: "Fondu",
      none: "Aucune",
    },
    noticeOff: "Avis désactivé : seul le son signale les alertes résolues.",
    noticeCardTitle: "Alerte résolue",
    seconds: "{count} s",
    usagesTitle: "Son joué pour chaque événement",
    usagesHint:
      "Choisissez le son de chaque événement du centre de supervision. « Aucun son » le rend silencieux.",
    usages: {
      supervision_new_critical: {
        label: "Nouvelle alerte critique",
        hint: "Popup « Nouvelle alerte ! » d’une alerte critique",
      },
      supervision_new_warning: {
        label: "Nouvelle alerte warning",
        hint: "Popup « Nouvelle alerte ! » d’un avertissement",
      },
      supervision_resolved: {
        label: "Alerte résolue",
        hint: "Une alerte quitte la file (retour à la normale)",
      },
      notification_center: {
        label: "Notification (cloche)",
        hint: "Nouvelle notification d'un agent qui a activé le son dans son profil",
      },
    },
    builtin: "Son Veritas (par défaut)",
    builtinGroup: "Sons Veritas",
    customGroup: "Vos sons",
    none: "Aucun son",
    test: "Écouter",
    volume: "Volume",
    save: "Enregistrer",
    saving: "Enregistrement…",
    saved: "Paramètres des alertes enregistrés",
    libraryTitle: "Bibliothèque de sons",
    libraryHint:
      "MP3, WAV, OGG, M4A ou WebM, 2 Mo maximum. Un son court (1 à 3 s) se remarque sans gêner.",
    upload: "Ajouter un son",
    uploading: "Envoi…",
    uploaded: "Son ajouté",
    empty: "Aucun son ajouté pour l’instant : le son Veritas est utilisé.",
    rename: "Renommer",
    remove: "Supprimer",
    removeTitle: "Supprimer ce son ?",
    removeText:
      "Les événements qui l’utilisent reviendront à leur son par défaut. Le fichier sera supprimé.",
    removeConfirm: "Supprimer",
    cancel: "Annuler",
    usedBy: "Utilisé pour : {list}",
    playError: "Lecture impossible : cliquez une fois sur la page puis réessayez.",
  },
  en: {
    loading: "Loading alert settings…",
    animationTitle: "“New alert” popup animation",
    animationHint:
      "How the popup appears on the supervision centre. Click an animation to see it in the preview.",
    animations: {
      fade: { label: "Fade (default)", hint: "Appears gently, no sudden movement" },
      slide: { label: "Slide", hint: "Comes down from the top" },
      zoom: { label: "Zoom", hint: "Grows slightly as it appears" },
      none: { label: "None", hint: "Shows up straight away" },
      shake: { label: "Shake", hint: "Appears, then shakes to catch the eye" },
    },
    preview: "Preview",
    replay: "Replay",
    previewTitle: "New critical alert!",
    previewCompany: "Sample company",
    previewDevice: "SRV-DEMO",
    previewService: "Filesystem C:/",
    previewOutput: "CRIT - 97.4% used (195 of 200 GiB)",
    noticeTitle: "“Alert resolved” notice",
    noticeHint:
      "A small, discreet notice with a green outgoing arrow when an alert leaves the queue because it is back to normal. Its sound is set below, on the “Alert resolved” line.",
    noticeEnabled: "Show a notice when an alert resolves",
    noticeEnabledHint:
      "Only when monitoring sees it back to normal, not when a technician closes the alert.",
    noticeSeverity: "Alerts announced",
    noticeSeverityHint: "All of them, or only critical ones that clear",
    noticeSeverities: { all: "All alerts", critical: "Critical only" },
    noticePosition: "Screen corner",
    noticePositionHint: "Where the notice appears on the supervision centre",
    noticePositions: {
      "bottom-right": "Bottom right (default)",
      "bottom-left": "Bottom left",
      "top-right": "Top right",
      "top-left": "Top left",
    },
    noticeDuration: "Display time",
    noticeDurationHint: "The notice then leaves on its own; the cross closes it sooner",
    noticeAnimation: "Animation",
    noticeAnimationHint: "How the notice appears and leaves (sliding starts from the screen edge)",
    noticeAnimations: {
      slide: "Slide (default)",
      fade: "Fade",
      none: "None",
    },
    noticeOff: "Notice turned off: only the sound signals resolved alerts.",
    noticeCardTitle: "Alert resolved",
    seconds: "{count} s",
    usagesTitle: "Sound played for each event",
    usagesHint: "Pick the sound for each supervision centre event. “No sound” keeps it silent.",
    usages: {
      supervision_new_critical: {
        label: "New critical alert",
        hint: "“New alert!” popup for a critical alert",
      },
      supervision_new_warning: {
        label: "New warning alert",
        hint: "“New alert!” popup for a warning",
      },
      supervision_resolved: {
        label: "Alert resolved",
        hint: "An alert leaves the queue (back to normal)",
      },
      notification_center: {
        label: "Notification (bell)",
        hint: "New notification, for agents who turned the sound on in their profile",
      },
    },
    builtin: "Veritas sound (default)",
    builtinGroup: "Veritas sounds",
    customGroup: "Your sounds",
    none: "No sound",
    test: "Play",
    volume: "Volume",
    save: "Save",
    saving: "Saving…",
    saved: "Alert settings saved",
    libraryTitle: "Sound library",
    libraryHint:
      "MP3, WAV, OGG, M4A or WebM, 2 MB max. A short sound (1–3 s) gets noticed without annoying.",
    upload: "Add a sound",
    uploading: "Uploading…",
    uploaded: "Sound added",
    empty: "No sound added yet: the Veritas sound is used.",
    rename: "Rename",
    remove: "Delete",
    removeTitle: "Delete this sound?",
    removeText: "Events using it go back to their default sound. The file will be deleted.",
    removeConfirm: "Delete",
    cancel: "Cancel",
    usedBy: "Used for: {list}",
    playError: "Cannot play: click once on the page and try again.",
  },
};

function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} Ko`;
  return `${(n / 1024 / 1024).toFixed(1)} Mo`;
}

/**
 * Administration › Paramètres des alertes : animation de la popup « Nouvelle alerte », avis
 * discret « Alerte résolue » (coin, durée, animation), choix du son pour chaque événement du
 * centre de supervision (nouvelle alerte critique, warning…) et bibliothèque de sons envoyés.
 */
export default function AdminNotificationSounds() {
  const locale = useAppLocale();
  const t = COPY[locale] || (String(locale).startsWith("fr") ? COPY.fr : COPY.en);
  const [loading, setLoading] = useState(true);
  const [sounds, setSounds] = useState([]);
  const [usages, setUsages] = useState({});
  const [volume, setVolume] = useState(80);
  const [animation, setAnimation] = useState(DEFAULT_ALERT_ANIMATION);
  const [previewRun, setPreviewRun] = useState(0);
  const [resolvedNotice, setResolvedNotice] = useState(DEFAULT_RESOLVED_NOTICE);
  const [noticeRun, setNoticeRun] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [renaming, setRenaming] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const fileRef = useRef(null);

  const apply = useCallback((data, { keepChoices = false } = {}) => {
    setSounds(Array.isArray(data?.sounds) ? data.sounds : []);
    if (!keepChoices) {
      setUsages(data?.usages || {});
      setVolume(Number.isFinite(Number(data?.volume)) ? Number(data.volume) : 80);
      setAnimation(normalizeAlertAnimation(data?.animation));
      setResolvedNotice(normalizeResolvedNotice(data?.resolvedNotice));
      setDirty(false);
    }
  }, []);

  useEffect(() => {
    fetchNotificationSounds()
      .then((data) => apply(data))
      .catch((err) => toast.error(err.message))
      .finally(() => setLoading(false));
  }, [apply]);

  const play = (choice) => previewSound(choice, volume).catch(() => toast.info(t.playError));

  const setUsage = (usage, value) => {
    setUsages((prev) => ({ ...prev, [usage]: value }));
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      apply(await saveNotificationSoundUsages({ usages, volume, animation, resolvedNotice }));
      toast.success(t.saved);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const onFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      apply(await uploadNotificationSound({ file }), { keepChoices: true });
      toast.success(t.uploaded);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  };

  const commitRename = async () => {
    if (!renaming) return;
    const name = renaming.name.trim();
    const current = sounds.find((sound) => sound.id === renaming.id);
    setRenaming(null);
    if (!name || name === current?.name) return;
    try {
      apply(await renameNotificationSound(renaming.id, name), { keepChoices: true });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const confirmDelete = async () => {
    const sound = toDelete;
    setToDelete(null);
    if (!sound) return;
    try {
      // Le serveur remet les usages concernés à leur défaut : on reprend ses choix.
      apply(await deleteNotificationSound(sound.id), { keepChoices: !dirty });
      if (!dirty) return;
      setUsages((prev) =>
        Object.fromEntries(
          Object.entries(prev).map(([usage, value]) => [
            usage,
            value === sound.id
              ? usage === "supervision_resolved"
                ? SOUND_NONE
                : SOUND_BUILTIN
              : value,
          ]),
        ),
      );
    } catch (err) {
      toast.error(err.message);
    }
  };

  const chooseAnimation = (value) => {
    if (value !== animation) {
      setAnimation(value);
      setDirty(true);
    }
    setPreviewRun((n) => n + 1);
  };

  // Tout changement de l'avis le rejoue dans l'aperçu.
  const setNotice = (patch) => {
    setResolvedNotice((prev) => normalizeResolvedNotice({ ...prev, ...patch }));
    setDirty(true);
    setNoticeRun((n) => n + 1);
  };

  const noticePreviewItem = {
    id: "preview",
    severity: "critical",
    clientName: t.previewCompany,
    serviceName: t.previewService,
    alertState: { meta: { equipmentName: t.previewDevice } },
  };

  const saveButton = (
    <Btn icon="mdi:content-save-outline" onClick={save} disabled={saving || !dirty}>
      {saving ? t.saving : t.save}
    </Btn>
  );

  const usageLabelsFor = (soundId) =>
    SOUND_USAGE_KEYS.filter((usage) => usages[usage] === soundId)
      .map((usage) => t.usages[usage]?.label || usage)
      .join(", ");

  return (
    <AdminPlatformShell loading={loading} loadingMessage={t.loading}>
      <SettingsSection
        icon="mdi:animation-play-outline"
        title={t.animationTitle}
        description={t.animationHint}
        action={saveButton}
      >
        <div className={s.animationLayout}>
          <div className={s.animationOptions} role="radiogroup" aria-label={t.animationTitle}>
            {ALERT_ANIMATIONS.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={animation === value}
                className={`${s.animationOption} ${animation === value ? s.animationOptionActive : ""}`}
                onClick={() => chooseAnimation(value)}
              >
                <Icon
                  icon={animation === value ? "mdi:radiobox-marked" : "mdi:radiobox-blank"}
                  aria-hidden
                />
                <span className={s.usageText}>
                  <span className={s.usageLabel}>{t.animations[value]?.label}</span>
                  <span className={s.usageHint}>{t.animations[value]?.hint}</span>
                </span>
              </button>
            ))}
          </div>
          <div className={s.animationPreview}>
            <div className={s.animationPreviewHead}>
              <span className={s.usageLabel}>{t.preview}</span>
              <Btn
                icon="mdi:replay"
                variant="secondary"
                onClick={() => setPreviewRun((n) => n + 1)}
              >
                {t.replay}
              </Btn>
            </div>
            <div className={s.animationStage}>
              <div
                key={`${animation}-${previewRun}`}
                className={`${s.miniCard} ${alertAnimationClass(animation)}`}
                aria-hidden
              >
                <span className={s.miniHead}>
                  <span className={s.miniBadge}>
                    <Icon icon="ph:bell-simple-fill" />
                  </span>
                  <span className={s.miniHeadText}>
                    <strong>{t.previewTitle}</strong>
                    <span>
                      <Icon icon="ph:buildings-bold" /> {t.previewCompany}
                    </span>
                  </span>
                </span>
                <span className={s.miniBody}>
                  <span className={s.miniDevice}>
                    <Icon icon="ph:hard-drives-bold" /> {t.previewDevice}
                  </span>
                  <span className={s.miniService}>
                    <Icon icon="ph:pulse-bold" /> {t.previewService}
                  </span>
                  <span className={s.miniOutput}>{t.previewOutput}</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        icon="mdi:arrow-top-right-thick"
        title={t.noticeTitle}
        description={t.noticeHint}
        action={saveButton}
      >
        <div className={s.animationLayout}>
          <div className={s.usages}>
            <div className={s.noticeRow}>
              <div className={s.usageText}>
                <span className={s.usageLabel}>{t.noticeEnabled}</span>
                <span className={s.usageHint}>{t.noticeEnabledHint}</span>
              </div>
              <Switch
                checked={resolvedNotice.enabled}
                onChange={(checked) => setNotice({ enabled: checked })}
              />
            </div>
            <div className={s.noticeRow}>
              <div className={s.usageText}>
                <span className={s.usageLabel}>{t.noticeSeverity}</span>
                <span className={s.usageHint}>{t.noticeSeverityHint}</span>
              </div>
              <Select
                value={resolvedNotice.severity}
                disabled={!resolvedNotice.enabled}
                onChange={(e) => setNotice({ severity: e.target.value })}
              >
                {RESOLVED_NOTICE_SEVERITIES.map((value) => (
                  <option key={value} value={value}>
                    {t.noticeSeverities[value]}
                  </option>
                ))}
              </Select>
            </div>
            <div className={s.noticeRow}>
              <div className={s.usageText}>
                <span className={s.usageLabel}>{t.noticePosition}</span>
                <span className={s.usageHint}>{t.noticePositionHint}</span>
              </div>
              <Select
                value={resolvedNotice.position}
                disabled={!resolvedNotice.enabled}
                onChange={(e) => setNotice({ position: e.target.value })}
              >
                {RESOLVED_NOTICE_POSITIONS.map((value) => (
                  <option key={value} value={value}>
                    {t.noticePositions[value]}
                  </option>
                ))}
              </Select>
            </div>
            <div className={s.noticeRow}>
              <div className={s.usageText}>
                <span className={s.usageLabel}>{t.noticeAnimation}</span>
                <span className={s.usageHint}>{t.noticeAnimationHint}</span>
              </div>
              <Select
                value={resolvedNotice.animation}
                disabled={!resolvedNotice.enabled}
                onChange={(e) => setNotice({ animation: e.target.value })}
              >
                {RESOLVED_NOTICE_ANIMATIONS.map((value) => (
                  <option key={value} value={value}>
                    {t.noticeAnimations[value]}
                  </option>
                ))}
              </Select>
            </div>
            <label className={s.noticeRow}>
              <span className={s.usageText}>
                <span className={s.usageLabel}>{t.noticeDuration}</span>
                <span className={s.usageHint}>{t.noticeDurationHint}</span>
              </span>
              <span className={s.noticeDuration}>
                <input
                  type="range"
                  min={RESOLVED_NOTICE_SECONDS.min}
                  max={RESOLVED_NOTICE_SECONDS.max}
                  step={1}
                  value={resolvedNotice.durationSeconds}
                  disabled={!resolvedNotice.enabled}
                  onChange={(e) => setNotice({ durationSeconds: Number(e.target.value) })}
                />
                <span className={s.volumeValue}>
                  {t.seconds.replace("{count}", String(resolvedNotice.durationSeconds))}
                </span>
              </span>
            </label>
          </div>
          <div className={s.animationPreview}>
            <div className={s.animationPreviewHead}>
              <span className={s.usageLabel}>{t.preview}</span>
              <Btn
                icon="mdi:replay"
                variant="secondary"
                disabled={!resolvedNotice.enabled}
                onClick={() => setNoticeRun((n) => n + 1)}
              >
                {t.replay}
              </Btn>
            </div>
            <div className={s.noticeStage} aria-hidden>
              {resolvedNotice.enabled ? (
                <div className={`${s.noticeSpot} ${s[`spot_${resolvedNotice.position}`] || ""}`}>
                  <ResolvedNoticeCard
                    key={noticeRun}
                    item={noticePreviewItem}
                    copy={{ title: t.noticeCardTitle }}
                    durationMs={resolvedNotice.durationSeconds * 1000}
                    animation={resolvedNotice.animation}
                    position={resolvedNotice.position}
                  />
                </div>
              ) : (
                <p className={s.noticeOff}>{t.noticeOff}</p>
              )}
            </div>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        icon="mdi:bell-ring-outline"
        title={t.usagesTitle}
        description={t.usagesHint}
        action={saveButton}
      >
        <div className={s.usages}>
          {SOUND_USAGE_KEYS.map((usage) => {
            const value = usages[usage] || SOUND_NONE;
            return (
              <div key={usage} className={s.usageRow}>
                <div className={s.usageText}>
                  <span className={s.usageLabel}>{t.usages[usage]?.label}</span>
                  <span className={s.usageHint}>{t.usages[usage]?.hint}</span>
                </div>
                <Select value={value} onChange={(e) => setUsage(usage, e.target.value)}>
                  <option value={SOUND_NONE}>{t.none}</option>
                  <optgroup label={t.builtinGroup}>
                    <option value={SOUND_BUILTIN}>{t.builtin}</option>
                    {BUILTIN_SOUNDS.map((sound) => (
                      <option key={sound.key} value={`${SOUND_BUILTIN_PREFIX}${sound.key}`}>
                        {sound.label}
                      </option>
                    ))}
                  </optgroup>
                  {sounds.length ? (
                    <optgroup label={t.customGroup}>
                      {sounds.map((sound) => (
                        <option key={sound.id} value={sound.id}>
                          {sound.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </Select>
                <BtnIcon
                  icon="mdi:play-circle-outline"
                  title={t.test}
                  disabled={value === SOUND_NONE}
                  onClick={() => play(value)}
                />
              </div>
            );
          })}
          <label className={s.volumeRow}>
            <span className={s.usageLabel}>
              <Icon icon={volume === 0 ? "mdi:volume-off" : "mdi:volume-high"} aria-hidden />
              {t.volume}
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={volume}
              onChange={(e) => {
                setVolume(Number(e.target.value));
                setDirty(true);
              }}
            />
            <span className={s.volumeValue}>{volume} %</span>
          </label>
        </div>
      </SettingsSection>

      <SettingsSection
        icon="mdi:music-box-multiple-outline"
        title={t.libraryTitle}
        description={t.libraryHint}
        action={
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".mp3,.wav,.ogg,.oga,.m4a,.webm,audio/*"
              hidden
              onChange={onFile}
            />
            <Btn
              icon={uploading ? "mdi:loading" : "mdi:upload"}
              variant="secondary"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? t.uploading : t.upload}
            </Btn>
          </>
        }
      >
        {sounds.length === 0 ? (
          <p className={s.empty}>{t.empty}</p>
        ) : (
          <ul className={s.library}>
            {sounds.map((sound) => {
              const usedBy = usageLabelsFor(sound.id);
              return (
                <li key={sound.id} className={s.soundRow}>
                  <BtnIcon
                    icon="mdi:play"
                    variant="primary"
                    title={t.test}
                    onClick={() => play(sound.id)}
                  />
                  <div className={s.soundText}>
                    {renaming?.id === sound.id ? (
                      <input
                        className={s.renameInput}
                        value={renaming.name}
                        maxLength={60}
                        autoFocus
                        onChange={(e) => setRenaming({ id: sound.id, name: e.target.value })}
                        onBlur={commitRename}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename();
                          if (e.key === "Escape") setRenaming(null);
                        }}
                      />
                    ) : (
                      <span className={s.soundName}>{sound.name}</span>
                    )}
                    <span className={s.soundMeta}>
                      {sound.fileName} · {formatSize(sound.size)}
                      {usedBy ? ` · ${t.usedBy.replace("{list}", usedBy)}` : ""}
                    </span>
                  </div>
                  <BtnIcon
                    icon="mdi:pencil-outline"
                    title={t.rename}
                    onClick={() => setRenaming({ id: sound.id, name: sound.name })}
                  />
                  <BtnIcon
                    icon="mdi:trash-can-outline"
                    variant="danger"
                    title={t.remove}
                    onClick={() => setToDelete(sound)}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </SettingsSection>

      <ConfirmModal
        open={Boolean(toDelete)}
        title={t.removeTitle}
        message={t.removeText}
        icon="mdi:trash-can-outline"
        confirmLabel={t.removeConfirm}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </AdminPlatformShell>
  );
}
