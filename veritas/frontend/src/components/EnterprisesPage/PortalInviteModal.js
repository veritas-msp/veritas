import { Icon } from "@iconify/react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { sendPortalInvitation } from "../../api/portal/portalInvitations";
import { UiKitButton, uiKitLayoutsStyles as kit } from "../UiKit";
import formStyles from "./EnterpriseFormModal.module.css";
import styles from "./PortalInviteModal.module.css";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function contactName(contact) {
  return [contact.prenom, contact.nom].filter(Boolean).join(" ") || contact.email || "—";
}

function portalState(contact) {
  if (!contact.portal_user_id) return "none";
  if (contact.portal_pending) return "pending";
  return "active";
}

/**
 * Invitation de bienvenue au portail depuis la fiche entreprise :
 * - un contact de l'entreprise : il reçoit le lien d'activation (ou un renvoi) ;
 * - une nouvelle personne : elle reçoit un email de bienvenue et crée elle-même sa fiche.
 * Le lien est affiché après l'envoi, à copier si l'email n'a pas pu partir.
 */
export default function PortalInviteModal({
  open,
  clientId,
  clientName,
  contacts = [],
  copy = {},
  onClose,
  onInvited,
}) {
  const t = copy;
  const [mode, setMode] = useState("new");
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [contactId, setContactId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);

  const invitable = useMemo(
    () =>
      (Array.isArray(contacts) ? contacts : [])
        .filter((c) => c?.id && (c.email || c.portal_email))
        .map((c) => ({ ...c, state: portalState(c) }))
        .sort((a, b) => contactName(a).localeCompare(contactName(b), "fr")),
    [contacts],
  );

  useEffect(() => {
    if (!open) return;
    setMode("new");
    setEmail("");
    setFirstName("");
    setContactId("");
    setError("");
    setResult(null);
    setCopied(false);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const selected = invitable.find((c) => String(c.id) === String(contactId)) || null;
  const emailValid = EMAIL_RE.test(email.trim());
  const canSubmit =
    !busy && (mode === "new" ? emailValid : Boolean(selected) && selected.state !== "active");

  const errorText = (code, fallback) => t.errors?.[code] || fallback || t.errors?.default;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError("");
    try {
      const payload =
        mode === "new"
          ? { clientId, email: email.trim(), firstName: firstName.trim() }
          : { clientId, contactId: selected.id };
      const res = await sendPortalInvitation(payload);
      setResult(res);
      onInvited?.(res);
    } catch (err) {
      setError(errorText(err.code, err.message));
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    if (!result?.link) return;
    try {
      await navigator.clipboard.writeText(result.link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const resultTitle =
    result?.mode === "signup"
      ? t.resultSignup
      : result?.mode === "existing_resent"
        ? t.resultResent
        : t.resultActivation;

  return createPortal(
    <div className={formStyles.overlay} onClick={busy ? undefined : onClose} role="presentation">
      <div
        className={`${formStyles.shell} ${styles.shell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="portal-invite-title"
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:account-plus-outline" width={22} height={22} />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{clientName}</p>
              <h2 className={formStyles.title} id="portal-invite-title">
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
            aria-label={t.close}
            icon="mdi:close"
          />
        </header>

        {result ? (
          <div className={`${formStyles.bodySingle} ${styles.body}`}>
            <div className={`${formStyles.content} ${styles.content}`}>
              <div className={`${kit.contentFadeUp} ${styles.fields}`}>
                <div className={styles.result}>
                  <Icon
                    icon={result.emailSent ? "mdi:email-check-outline" : "mdi:email-alert-outline"}
                    className={result.emailSent ? styles.resultOk : styles.resultWarn}
                    width={28}
                    height={28}
                    aria-hidden
                  />
                  <div>
                    <p className={styles.resultTitle}>{resultTitle}</p>
                    <p className={styles.resultText}>
                      {result.emailSent
                        ? (t.emailSent || "").replace("{email}", result.email)
                        : t.emailNotSent}
                    </p>
                  </div>
                </div>
                {result.link ? (
                  <div className={formStyles.field}>
                    <label className={formStyles.label} htmlFor="portal-invite-link">
                      {t.linkLabel}
                    </label>
                    <div className={styles.linkRow}>
                      <input
                        id="portal-invite-link"
                        className={formStyles.input}
                        value={result.link}
                        readOnly
                        onFocus={(e) => e.target.select()}
                      />
                      <UiKitButton type="button" variant="secondary" onClick={copyLink}>
                        <Icon icon={copied ? "mdi:check" : "mdi:content-copy"} aria-hidden />
                        {copied ? t.copied : t.copy}
                      </UiKitButton>
                    </div>
                    <p className={styles.hint}>
                      {result.mode === "signup" ? t.linkHintSignup : t.linkHintActivation}
                    </p>
                  </div>
                ) : null}
              </div>
            </div>
            <footer className={formStyles.footer}>
              <span className={formStyles.footerHint} />
              <div className={formStyles.footerActions}>
                <UiKitButton
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setResult(null);
                    setEmail("");
                    setFirstName("");
                    setContactId("");
                    setCopied(false);
                  }}
                >
                  {t.inviteAnother}
                </UiKitButton>
                <UiKitButton type="button" variant="primary" onClick={onClose}>
                  {t.done}
                </UiKitButton>
              </div>
            </footer>
          </div>
        ) : (
          <form className={`${formStyles.bodySingle} ${styles.body}`} onSubmit={handleSubmit}>
            <div className={`${formStyles.content} ${styles.content}`}>
              <div className={`${kit.contentFadeUp} ${styles.fields}`}>
                <div className={styles.modes} role="radiogroup" aria-label={t.title}>
                  {[
                    ["new", "mdi:account-plus-outline", t.modeNew, t.modeNewHint],
                    ["existing", "mdi:account-outline", t.modeExisting, t.modeExistingHint],
                  ].map(([key, icon, label, hint]) => (
                    <button
                      key={key}
                      type="button"
                      role="radio"
                      aria-checked={mode === key}
                      className={`${styles.mode}${mode === key ? ` ${styles.modeActive}` : ""}`}
                      onClick={() => {
                        setMode(key);
                        setError("");
                      }}
                    >
                      <Icon icon={icon} width={20} height={20} aria-hidden />
                      <span className={styles.modeLabel}>{label}</span>
                      <span className={styles.modeHint}>{hint}</span>
                    </button>
                  ))}
                </div>

                {mode === "new" ? (
                  <>
                    <div className={formStyles.field}>
                      <label
                        className={`${formStyles.label} ${formStyles.labelRequired}`}
                        htmlFor="portal-invite-email"
                      >
                        {t.email}
                      </label>
                      <input
                        id="portal-invite-email"
                        type="email"
                        className={formStyles.input}
                        value={email}
                        disabled={busy}
                        autoFocus
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="prenom.nom@entreprise.fr"
                      />
                    </div>
                    <div className={formStyles.field}>
                      <label className={formStyles.label} htmlFor="portal-invite-firstname">
                        {t.firstName}
                      </label>
                      <input
                        id="portal-invite-firstname"
                        type="text"
                        className={formStyles.input}
                        value={firstName}
                        disabled={busy}
                        maxLength={60}
                        onChange={(e) => setFirstName(e.target.value)}
                      />
                    </div>
                    <p className={styles.hint}>{t.newHint}</p>
                  </>
                ) : (
                  <div className={formStyles.field}>
                    <label
                      className={`${formStyles.label} ${formStyles.labelRequired}`}
                      htmlFor="portal-invite-contact"
                    >
                      {t.contact}
                    </label>
                    {invitable.length ? (
                      <select
                        id="portal-invite-contact"
                        className={formStyles.input}
                        value={contactId}
                        disabled={busy}
                        onChange={(e) => setContactId(e.target.value)}
                      >
                        <option value="">{t.chooseContact}</option>
                        {invitable.map((c) => (
                          <option key={c.id} value={c.id} disabled={c.state === "active"}>
                            {contactName(c)} · {c.portal_email || c.email}
                            {c.state === "active"
                              ? ` — ${t.stateActive}`
                              : c.state === "pending"
                                ? ` — ${t.statePending}`
                                : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <p className={styles.hint}>{t.noContacts}</p>
                    )}
                    {selected ? (
                      <p className={styles.hint}>
                        {selected.state === "pending" ? t.pendingHint : t.existingHint}
                      </p>
                    ) : null}
                  </div>
                )}

                {error ? (
                  <p className={styles.error} role="alert">
                    {error}
                  </p>
                ) : null}
              </div>
            </div>

            <footer className={formStyles.footer}>
              <span className={formStyles.footerHint} />
              <div className={formStyles.footerActions}>
                <UiKitButton type="button" variant="secondary" disabled={busy} onClick={onClose}>
                  {t.cancel}
                </UiKitButton>
                <UiKitButton type="submit" variant="primary" disabled={!canSubmit}>
                  {busy ? (
                    <Icon icon="mdi:loading" className={formStyles.spinning} aria-hidden />
                  ) : (
                    <Icon icon="mdi:email-fast-outline" aria-hidden />
                  )}
                  {t.send}
                </UiKitButton>
              </div>
            </footer>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
