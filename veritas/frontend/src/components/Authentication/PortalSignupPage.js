import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { showError, showSuccess } from "../../utils/toast";
import { useForceLightTheme } from "../../hooks/useForceLightTheme";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { interpolate } from "../../i18n/translate";
import { checkPortalSignup, completePortalSignup } from "../../api/portal/portalInvitations";
import { getAuthCopy } from "./authI18n";
import styles from "./AuthPage.module.css";

const isPortalPassword = (value) =>
  value.length >= 10 && /[a-zA-Z]/.test(value) && /[0-9]/.test(value);

/**
 * Inscription au portail depuis l'email de bienvenue : la personne n'a pas encore de fiche
 * contact. Elle saisit ses coordonnées et son mot de passe ; sa fiche et son accès sont créés,
 * puis elle arrive connectée sur son portail.
 */
export default function PortalSignupPage() {
  useForceLightTheme();
  const locale = useAppLocale();
  const t = useMemo(() => getAuthCopy(locale).signup, [locale]);
  const navigate = useNavigate();
  const [token, setToken] = useState(null);
  const [invite, setInvite] = useState(null);
  const [linkError, setLinkError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    phone: "",
    jobTitle: "",
    password: "",
    confirm: "",
  });
  const errorText = (code) => t.errors[code] || t.errors.default;

  useEffect(() => {
    const hash = window.location.hash?.startsWith("#") ? window.location.hash.slice(1) : "";
    const value = new URLSearchParams(hash).get("token");
    if (!value) {
      setLinkError("INVALID_LINK");
      return;
    }
    setToken(value);
    checkPortalSignup(value)
      .then(setInvite)
      .catch((err) => setLinkError(err.code || "INVALID_LINK"));
  }, []);

  const setField = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.firstName.trim() || !form.lastName.trim())
      return showError(errorText("NAME_REQUIRED"));
    if (!isPortalPassword(form.password)) return showError(errorText("WEAK_PASSWORD"));
    if (form.password !== form.confirm) return showError(t.mismatch);
    setSaving(true);
    try {
      await completePortalSignup({
        token,
        firstName: form.firstName,
        lastName: form.lastName,
        phone: form.phone,
        jobTitle: form.jobTitle,
        password: form.password,
      });
      showSuccess(t.success);
      // Session ouverte par le serveur : rechargement complet pour la prendre en compte.
      window.location.assign("/client");
    } catch (err) {
      if (err.code === "ALREADY_USED" || err.code === "INVALID_LINK") setLinkError(err.code);
      showError(errorText(err.code));
      setSaving(false);
    }
  };

  const field = (key, label, props = {}) => (
    <div className={styles.field}>
      <label htmlFor={`signup-${key}`}>{label}</label>
      <input
        id={`signup-${key}`}
        value={form[key]}
        onChange={setField(key)}
        disabled={saving}
        {...props}
      />
    </div>
  );

  return (
    <div className={styles.wrapper}>
      <aside className={`${styles.left} ${styles.leftClient}`}>
        <div className={styles.leftTop}>
          <div className={styles.brand}>
            <div className={styles.brandIcon}>V</div>
            <span className={styles.brandName}>Veritas</span>
          </div>
          <h2 className={styles.leftHeadline}>{t.headline}</h2>
          <p className={styles.leftSub}>{t.headlineSub}</p>
        </div>
      </aside>

      <main className={styles.right}>
        <div className={styles.card} style={{ minHeight: "auto" }}>
          <header className={styles.cardHeader}>
            <h1 className={styles.cardTitle}>{t.title}</h1>
            <p className={styles.cardSub}>
              {invite ? interpolate(t.sub, { client: invite.clientName }) : t.checking}
            </p>
          </header>

          {linkError ? (
            <div className={styles.form}>
              <p className={styles.cardSub} role="alert">
                {errorText(linkError)}
              </p>
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={() => navigate("/portail")}
              >
                {t.backToLogin}
              </button>
            </div>
          ) : invite ? (
            <form className={styles.form} onSubmit={handleSubmit} noValidate>
              <div className={styles.signupRow}>
                {field("firstName", t.firstName, { autoComplete: "given-name", required: true })}
                {field("lastName", t.lastName, { autoComplete: "family-name", required: true })}
              </div>
              <div className={styles.field}>
                <label htmlFor="signup-email">{t.email}</label>
                <input id="signup-email" type="email" value={invite.email} readOnly disabled />
              </div>
              <div className={styles.signupRow}>
                {field("phone", t.phone, { type: "tel", autoComplete: "tel" })}
                {field("jobTitle", t.jobTitle, { autoComplete: "organization-title" })}
              </div>
              {field("password", t.password, { type: "password", autoComplete: "new-password" })}
              {field("confirm", t.confirm, { type: "password", autoComplete: "new-password" })}
              <p className={styles.signupHint}>{t.passwordHint}</p>
              <button type="submit" className={styles.btnPrimary} disabled={saving}>
                {saving ? t.saving : t.submit}
              </button>
            </form>
          ) : null}
        </div>
      </main>
    </div>
  );
}
