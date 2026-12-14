import { Icon } from "@iconify/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  fetchClientPortalBranding,
  saveClientPortalBranding,
} from "../../api/portal/clientPortalBranding";
import { UiKitButton } from "../UiKit";
import formStyles from "./EnterpriseFormModal.module.css";
import styles from "./ClientPortalBrandingModal.module.css";

const COLOR_PRESETS = [
  "#2b5fab",
  "#0f766e",
  "#15803d",
  "#b45309",
  "#be123c",
  "#7c3aed",
  "#334155",
  "#0e7490",
];
const LEVELS = ["info", "success", "warning", "critical"];
const LEVEL_ICONS = {
  info: "mdi:bullhorn-outline",
  success: "mdi:check-circle-outline",
  warning: "mdi:alert-outline",
  critical: "mdi:alert-octagon-outline",
};
const LOGO_MAX_W = 480;
const LOGO_MAX_H = 160;

const EMPTY = {
  logo: null,
  accentColor: null,
  welcomeTitle: "",
  welcomeMessage: "",
  announcement: { text: "", level: "info", until: "" },
};

/** Réduit l'image (480×160 max) et la ré-encode en WebP : le logo reste léger en base. */
function readLogoFile(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      reject(new Error("INVALID_LOGO"));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const ratio = Math.min(1, LOGO_MAX_W / img.width, LOGO_MAX_H / img.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * ratio));
      canvas.height = Math.max(1, Math.round(img.height * ratio));
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const webp = canvas.toDataURL("image/webp", 0.9);
      resolve(webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png"));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("INVALID_LOGO"));
    };
    img.src = url;
  });
}

/**
 * Portail client de l'entreprise : logo, couleur, message d'accueil et communication importante
 * que verront tous ses contacts, avec un aperçu.
 */
export default function ClientPortalBrandingModal({
  open,
  clientId,
  clientName,
  copy = {},
  onClose,
  onSaved,
}) {
  const t = copy;
  const [form, setForm] = useState(EMPTY);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open || !clientId) return undefined;
    let cancelled = false;
    setLoading(true);
    setError("");
    fetchClientPortalBranding(clientId)
      .then((data) => {
        if (cancelled) return;
        setForm({
          ...EMPTY,
          ...data,
          announcement: { ...EMPTY.announcement, ...(data.announcement || {}) },
        });
      })
      .catch((err) => !cancelled && setError(t.errors?.[err.code] || t.errors?.load))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [open, clientId, t.errors]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const setAnnouncement = (patch) =>
    setForm((prev) => ({ ...prev, announcement: { ...prev.announcement, ...patch } }));
  const accent = form.accentColor || "#2b5fab";
  const announcementOn = Boolean(form.announcement.text.trim());

  const handleLogo = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      set({ logo: await readLogoFile(file) });
      setError("");
    } catch {
      setError(t.errors?.INVALID_LOGO);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy || loading) return;
    setBusy(true);
    setError("");
    try {
      const saved = await saveClientPortalBranding(clientId, {
        logo: form.logo,
        accentColor: form.accentColor,
        welcomeTitle: form.welcomeTitle,
        welcomeMessage: form.welcomeMessage,
        announcement: {
          text: form.announcement.text,
          level: form.announcement.level,
          until: form.announcement.until || null,
        },
      });
      onSaved?.(saved);
      onClose?.();
    } catch (err) {
      setError(t.errors?.[err.code] || t.errors?.save);
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className={formStyles.overlay} onClick={busy ? undefined : onClose} role="presentation">
      <div
        className={`${formStyles.shell} ${styles.shell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="portal-branding-title"
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:palette-outline" width={22} height={22} />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{clientName}</p>
              <h2 className={formStyles.title} id="portal-branding-title">
                {t.title}
              </h2>
              <p className={formStyles.subtitle}>{t.subtitle}</p>
            </div>
          </div>
          <UiKitButton
            type="button"
            square
            variant="secondary"
            className={formStyles.closeBtn}
            onClick={onClose}
            disabled={busy}
            aria-label={t.cancel}
            icon="mdi:close"
          />
        </header>

        <form className={`${formStyles.bodySingle} ${styles.body}`} onSubmit={handleSubmit}>
          <div className={`${formStyles.content} ${styles.content}`}>
            {loading ? (
              <p className={styles.hint}>
                <Icon icon="mdi:loading" className={formStyles.spinning} aria-hidden /> {t.loading}
              </p>
            ) : (
              <div className={styles.grid}>
                <div className={styles.fields}>
                  <section className={styles.section}>
                    <h3 className={styles.sectionTitle}>{t.appearance}</h3>
                    <div className={formStyles.field}>
                      <span className={formStyles.label}>{t.logo}</span>
                      <div className={styles.logoRow}>
                        <div className={styles.logoBox}>
                          {form.logo ? (
                            <img src={form.logo} alt="" />
                          ) : (
                            <Icon icon="mdi:image-outline" width={26} height={26} aria-hidden />
                          )}
                        </div>
                        <div className={styles.logoActions}>
                          <UiKitButton
                            type="button"
                            variant="secondary"
                            onClick={() => fileRef.current?.click()}
                            disabled={busy}
                          >
                            <Icon icon="mdi:upload" aria-hidden />
                            {form.logo ? t.logoReplace : t.logoUpload}
                          </UiKitButton>
                          {form.logo ? (
                            <UiKitButton
                              type="button"
                              variant="secondary"
                              onClick={() => set({ logo: null })}
                              disabled={busy}
                            >
                              {t.logoRemove}
                            </UiKitButton>
                          ) : null}
                          <input
                            ref={fileRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            hidden
                            onChange={handleLogo}
                          />
                        </div>
                      </div>
                      <p className={styles.hint}>{t.logoHint}</p>
                    </div>
                    <div className={formStyles.field}>
                      <span className={formStyles.label}>{t.color}</span>
                      <div className={styles.colors} role="radiogroup" aria-label={t.color}>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={!form.accentColor}
                          className={`${styles.colorDefault}${!form.accentColor ? ` ${styles.colorActive}` : ""}`}
                          onClick={() => set({ accentColor: null })}
                        >
                          {t.colorDefault}
                        </button>
                        {COLOR_PRESETS.map((color) => (
                          <button
                            key={color}
                            type="button"
                            role="radio"
                            aria-checked={form.accentColor === color}
                            aria-label={color}
                            className={`${styles.swatch}${form.accentColor === color ? ` ${styles.colorActive}` : ""}`}
                            style={{ background: color }}
                            onClick={() => set({ accentColor: color })}
                          />
                        ))}
                        <label className={styles.customColor} title={t.colorCustom}>
                          <input
                            type="color"
                            value={accent}
                            onChange={(e) => set({ accentColor: e.target.value.toLowerCase() })}
                            aria-label={t.colorCustom}
                          />
                        </label>
                      </div>
                    </div>
                  </section>

                  <section className={styles.section}>
                    <h3 className={styles.sectionTitle}>{t.welcome}</h3>
                    <div className={formStyles.field}>
                      <label className={formStyles.label} htmlFor="branding-welcome-title">
                        {t.welcomeTitle}
                      </label>
                      <input
                        id="branding-welcome-title"
                        className={formStyles.input}
                        value={form.welcomeTitle}
                        maxLength={120}
                        disabled={busy}
                        placeholder={t.welcomeTitlePlaceholder}
                        onChange={(e) => set({ welcomeTitle: e.target.value })}
                      />
                    </div>
                    <div className={formStyles.field}>
                      <label className={formStyles.label} htmlFor="branding-welcome-message">
                        {t.welcomeMessage}
                      </label>
                      <textarea
                        id="branding-welcome-message"
                        className={`${formStyles.input} ${styles.textarea}`}
                        value={form.welcomeMessage}
                        maxLength={2000}
                        disabled={busy}
                        placeholder={t.welcomeMessagePlaceholder}
                        onChange={(e) => set({ welcomeMessage: e.target.value })}
                      />
                    </div>
                  </section>

                  <section className={styles.section}>
                    <h3 className={styles.sectionTitle}>{t.announcement}</h3>
                    <p className={styles.hint}>{t.announcementHint}</p>
                    <div className={formStyles.field}>
                      <label className={formStyles.label} htmlFor="branding-announcement">
                        {t.announcementText}
                      </label>
                      <textarea
                        id="branding-announcement"
                        className={`${formStyles.input} ${styles.textarea}`}
                        value={form.announcement.text}
                        maxLength={600}
                        disabled={busy}
                        placeholder={t.announcementPlaceholder}
                        onChange={(e) => setAnnouncement({ text: e.target.value })}
                      />
                    </div>
                    <div className={styles.announceRow}>
                      <div className={formStyles.field}>
                        <span className={formStyles.label}>{t.level}</span>
                        <div className={styles.levels} role="radiogroup" aria-label={t.level}>
                          {LEVELS.map((level) => (
                            <button
                              key={level}
                              type="button"
                              role="radio"
                              aria-checked={form.announcement.level === level}
                              className={`${styles.level} ${styles[`level_${level}`]}${form.announcement.level === level ? ` ${styles.levelActive}` : ""}`}
                              onClick={() => setAnnouncement({ level })}
                            >
                              <Icon icon={LEVEL_ICONS[level]} aria-hidden />
                              {t.levels?.[level]}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className={formStyles.field}>
                        <label className={formStyles.label} htmlFor="branding-until">
                          {t.until}
                        </label>
                        <input
                          id="branding-until"
                          type="date"
                          className={formStyles.input}
                          value={form.announcement.until || ""}
                          disabled={busy}
                          onChange={(e) => setAnnouncement({ until: e.target.value })}
                        />
                      </div>
                    </div>
                  </section>
                </div>

                <aside className={styles.previewCol} aria-label={t.preview}>
                  <p className={styles.previewLabel}>{t.preview}</p>
                  <div className={styles.preview} style={{ "--preview-accent": accent }}>
                    <div className={styles.previewSide}>
                      {form.logo ? (
                        <img src={form.logo} alt="" className={styles.previewLogo} />
                      ) : (
                        <div className={styles.previewBrand}>
                          <span>V</span> Veritas
                        </div>
                      )}
                      <span className={`${styles.previewNav} ${styles.previewNavActive}`} />
                      <span className={styles.previewNav} />
                      <span className={styles.previewNav} />
                      <span className={styles.previewNav} />
                    </div>
                    <div className={styles.previewMain}>
                      {announcementOn ? (
                        <div
                          className={`${styles.previewAnnounce} ${styles[`level_${form.announcement.level}`]}`}
                        >
                          <Icon icon={LEVEL_ICONS[form.announcement.level]} aria-hidden />
                          <span>{form.announcement.text}</span>
                        </div>
                      ) : null}
                      <div className={styles.previewBody}>
                        {form.welcomeTitle || form.welcomeMessage ? (
                          <div className={styles.previewWelcome}>
                            {form.welcomeTitle ? <strong>{form.welcomeTitle}</strong> : null}
                            {form.welcomeMessage ? <span>{form.welcomeMessage}</span> : null}
                          </div>
                        ) : null}
                        <div className={styles.previewStats}>
                          <span />
                          <span />
                          <span />
                        </div>
                        <span className={styles.previewButton}>{t.previewButton}</span>
                      </div>
                    </div>
                  </div>
                  <p className={styles.hint}>{t.previewHint}</p>
                </aside>
              </div>
            )}
            {error ? (
              <p className={styles.error} role="alert">
                {error}
              </p>
            ) : null}
          </div>

          <footer className={formStyles.footer}>
            <span className={formStyles.footerHint}>{t.footerHint}</span>
            <div className={formStyles.footerActions}>
              <UiKitButton type="button" variant="secondary" disabled={busy} onClick={onClose}>
                {t.cancel}
              </UiKitButton>
              <UiKitButton type="submit" variant="primary" disabled={busy || loading}>
                {busy ? (
                  <Icon icon="mdi:loading" className={formStyles.spinning} aria-hidden />
                ) : (
                  <Icon icon="mdi:content-save-outline" aria-hidden />
                )}
                {t.save}
              </UiKitButton>
            </div>
          </footer>
        </form>
      </div>
    </div>,
    document.body,
  );
}
