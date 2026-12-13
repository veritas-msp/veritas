import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-toastify";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { interpolate } from "../../../i18n/translate";
import {
  fetchEmailAppearance,
  renderEmailPreview,
  saveEmailAppearance,
} from "../../../api/notifications/emailSettings";
import {
  sendNotificationEmailPreview,
  uploadNotificationEmailAsset,
} from "../../../api/notifications/notificationEmailPreview";
import SettingsSection from "../platform/AdminGeneralSettingsSection";
import AdminGeneralSettingsLoading from "../platform/AdminGeneralSettingsLoading";
import { Btn, Field, FormGrid, Input, Textarea } from "../AdminUi";
import { getAdminEmailsCopy } from "./adminEmailsI18n";
import s from "./AdminEmailAppearance.module.css";

const K = {
  brandName: "email_brand_name",
  logoUrl: "email_logo_url",
  headerColor: "email_header_color",
  accentColor: "email_accent_color",
  signature: "email_signature_html",
  footer: "email_footer_text",
};
const DEFAULTS = {
  [K.brandName]: "",
  [K.logoUrl]: "",
  [K.headerColor]: "#162641",
  [K.accentColor]: "#2b5fab",
  [K.signature]: "",
  [K.footer]: "",
};

function ColorField({ label, value, onChange }) {
  return (
    <Field label={label}>
      <span className={s.colorRow}>
        <input
          type="color"
          className={s.colorSwatch}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
        />
        <Input value={value} onChange={(e) => onChange(e.target.value)} maxLength={7} />
      </span>
    </Field>
  );
}

/** Administration › E-mails › Apparence : habillage commun de tous les e-mails. */
export default function AdminEmailAppearance() {
  const locale = useAppLocale();
  const copy = useMemo(() => getAdminEmailsCopy(locale).appearance, [locale]);
  const [form, setForm] = useState(DEFAULTS);
  const [defaults, setDefaults] = useState({ brandName: "Veritas", footer: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const fileRef = useRef(null);

  useEffect(() => {
    fetchEmailAppearance()
      .then((data) => {
        setForm({ ...DEFAULTS, ...(data?.settings || {}) });
        setDefaults({ ...defaults, ...(data?.defaults || {}) });
      })
      .catch(() => toast.error(copy.loadError))
      .finally(() => setLoading(false));
    // Chargement unique.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Aperçu rendu par le serveur avec le brouillon : exactement l'e-mail qui partira.
  useEffect(() => {
    if (loading) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      renderEmailPreview({
        title: copy.sampleTitle,
        htmlContent: copy.sampleBody,
        appearance: form,
      })
        .then((result) => !cancelled && setPreviewHtml(result?.html || ""))
        .catch(() => {});
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [form, loading, copy.sampleTitle, copy.sampleBody]);

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const onPickLogo = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadNotificationEmailAsset(file);
      if (!uploaded?.url) throw new Error(copy.saveError);
      setField(K.logoUrl, uploaded.url);
    } catch (err) {
      toast.error(err?.message || copy.saveError);
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const result = await saveEmailAppearance(form);
      setForm({ ...DEFAULTS, ...(result?.settings || form) });
      toast.success(copy.saved);
    } catch (err) {
      toast.error(err?.message || copy.saveError);
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      // L'e-mail de test part avec l'apparence enregistrée : on enregistre d'abord.
      await saveEmailAppearance(form);
      const result = await sendNotificationEmailPreview({
        subject: copy.sampleTitle,
        title: copy.sampleTitle,
        htmlContent: copy.sampleBody,
      });
      const email = result?.to || "";
      if (result?.skipped) toast.info(interpolate(copy.testSkipped, { email }));
      else toast.success(interpolate(copy.testSent, { email }));
    } catch (err) {
      toast.error(err?.message || copy.testError);
    } finally {
      setTesting(false);
    }
  };

  if (loading) return <AdminGeneralSettingsLoading message="…" />;

  return (
    <div className={s.layout}>
      <div className={s.form}>
        <SettingsSection
          title={copy.identityTitle}
          description={copy.identityDescription}
          icon="mdi:card-account-details-outline"
        >
          <FormGrid cols={1}>
            <Field
              label={copy.brandName}
              hint={interpolate(copy.brandNameHint, { name: defaults.brandName })}
            >
              <Input
                value={form[K.brandName]}
                placeholder={defaults.brandName}
                maxLength={120}
                onChange={(e) => setField(K.brandName, e.target.value)}
              />
            </Field>
            <Field label={copy.logo} hint={copy.logoHint}>
              <div className={s.logoRow}>
                {form[K.logoUrl] ? (
                  <span className={s.logoPreview} style={{ background: form[K.headerColor] }}>
                    <img src={form[K.logoUrl]} alt="" />
                  </span>
                ) : null}
                <Btn
                  variant="secondary"
                  icon={uploading ? "mdi:loading" : "mdi:image-outline"}
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                >
                  {uploading ? copy.logoUploading : copy.logoUpload}
                </Btn>
                {form[K.logoUrl] ? (
                  <Btn
                    variant="ghost"
                    icon="mdi:close"
                    onClick={() => setField(K.logoUrl, "")}
                    disabled={uploading}
                  >
                    {copy.logoRemove}
                  </Btn>
                ) : null}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  onChange={onPickLogo}
                />
              </div>
            </Field>
          </FormGrid>
        </SettingsSection>

        <SettingsSection
          title={copy.colorsTitle}
          description={copy.colorsDescription}
          icon="mdi:palette-outline"
        >
          <FormGrid cols={2}>
            <ColorField
              label={copy.headerColor}
              value={form[K.headerColor]}
              onChange={(value) => setField(K.headerColor, value)}
            />
            <ColorField
              label={copy.accentColor}
              value={form[K.accentColor]}
              onChange={(value) => setField(K.accentColor, value)}
            />
          </FormGrid>
        </SettingsSection>

        <SettingsSection
          title={copy.textTitle}
          description={copy.textDescription}
          icon="mdi:signature-freehand"
        >
          <FormGrid cols={1}>
            <Field label={copy.signature} hint={copy.signatureHint}>
              <Textarea
                rows={3}
                value={form[K.signature]}
                onChange={(e) => setField(K.signature, e.target.value)}
              />
            </Field>
            <Field label={copy.footer} hint={copy.footerHint}>
              <Textarea
                rows={2}
                value={form[K.footer]}
                placeholder={defaults.footer}
                onChange={(e) => setField(K.footer, e.target.value)}
              />
            </Field>
          </FormGrid>
        </SettingsSection>

        <div className={s.footerBar}>
          <Btn
            variant="ghost"
            icon="mdi:restore"
            onClick={() => setForm(DEFAULTS)}
            disabled={saving || testing}
          >
            {copy.reset}
          </Btn>
          <Btn
            variant="secondary"
            icon={testing ? "mdi:loading" : "mdi:email-fast-outline"}
            onClick={sendTest}
            disabled={saving || testing}
          >
            {testing ? copy.sendingTest : copy.sendTest}
          </Btn>
          <Btn icon="mdi:content-save-outline" onClick={save} disabled={saving || testing}>
            {saving ? copy.saving : copy.save}
          </Btn>
        </div>
      </div>

      <aside className={s.preview} aria-label={copy.previewTitle}>
        <div className={s.previewHead}>
          <strong>{copy.previewTitle}</strong>
          <span>{copy.previewHint}</span>
        </div>
        <iframe
          className={s.previewFrame}
          title={copy.previewTitle}
          sandbox=""
          srcDoc={previewHtml}
        />
      </aside>
    </div>
  );
}
