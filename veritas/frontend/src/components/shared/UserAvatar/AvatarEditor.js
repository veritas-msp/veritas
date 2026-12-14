import { useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  clearUserAvatar,
  saveUserAvatarPreset,
  uploadUserAvatar,
} from "../../../api/platform/users";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { PRESET_AVATARS } from "../../../utils/auth/userAvatarUtils";
import { getAvatarPath } from "../../../utils/assetHelper";
import { getAvatarEditorCopy } from "./avatarEditorI18n";
import UserAvatar from "./UserAvatar";
import styles from "./AvatarEditor.module.css";
/**
 * Éditeur de photo de profil : l'avatar lui-même est cliquable (ou accepte un dépôt de fichier)
 * pour importer une image ; les avatars prédéfinis restent proposés juste à côté.
 * `children` permet d'afficher un en-tête (nom, e-mail…) à droite de l'avatar.
 */
export default function AvatarEditor({ user, displayName, onUpdated, children }) {
  const locale = useAppLocale();
  const t = useMemo(() => getAvatarEditorCopy(locale), [locale]);
  const fileInputRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const avatar = user?.avatar || null;
  const activePresetId = avatar?.type === "preset" ? avatar.presetId : null;
  const handlePreset = async (presetId) => {
    setSaving(true);
    try {
      const result = await saveUserAvatarPreset(presetId);
      onUpdated?.(result.avatar);
      toast.success(t.toast.presetUpdated);
    } catch {
      toast.error(t.toast.presetError);
    } finally {
      setSaving(false);
    }
  };
  const handleUpload = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    uploadFile(file);
  };
  const handleDrop = (event) => {
    event.preventDefault();
    setDragOver(false);
    if (saving) return;
    uploadFile(event.dataTransfer?.files?.[0]);
  };
  const uploadFile = async (file) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error(t.toast.invalidFormat);
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error(t.toast.tooLarge);
      return;
    }
    setSaving(true);
    try {
      const result = await uploadUserAvatar(file);
      onUpdated?.(result.avatar);
      toast.success(t.toast.photoSaved);
    } catch {
      toast.error(t.toast.uploadError);
    } finally {
      setSaving(false);
    }
  };
  const handleClear = async () => {
    setSaving(true);
    try {
      await clearUserAvatar();
      onUpdated?.(null);
      toast.success(t.toast.cleared);
    } catch {
      toast.error(t.toast.clearError);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className={styles.editor}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className={styles.uploadInput}
        onChange={handleUpload}
        tabIndex={-1}
        aria-hidden
      />
      <button
        type="button"
        className={`${styles.avatarButton} ${dragOver ? styles.avatarButtonDrag : ""} ${saving ? styles.avatarButtonBusy : ""}`}
        disabled={saving}
        title={t.upload}
        aria-label={t.upload}
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          if (!saving) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        <UserAvatar user={user} name={displayName} size={80} className={styles.avatar} />
        <span className={styles.avatarOverlay} aria-hidden>
          <Icon
            icon={saving ? "mdi:loading" : "mdi:camera-outline"}
            className={saving ? styles.spin : ""}
          />
        </span>
      </button>

      <div className={styles.body}>
        {children || <span className={styles.currentLabel}>{t.currentLabel}</span>}

        <div className={styles.presetRow}>
          {PRESET_AVATARS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`${styles.presetBtn} ${activePresetId === preset.id ? styles.presetBtnActive : ""}`}
              title={preset.label}
              aria-label={preset.label}
              aria-pressed={activePresetId === preset.id}
              disabled={saving}
              onClick={() => handlePreset(preset.id)}
            >
              <img src={getAvatarPath(`${preset.id}.svg`)} alt="" width={32} height={32} />
            </button>
          ))}
          {avatar ? (
            <button
              type="button"
              className={styles.clearBtn}
              disabled={saving}
              onClick={handleClear}
              title={t.remove}
            >
              <Icon icon="mdi:close" aria-hidden />
              {t.remove}
            </button>
          ) : null}
        </div>

        <span className={styles.currentHint}>{t.currentHint}</span>
      </div>
    </div>
  );
}
