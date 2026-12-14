import { toast } from "react-toastify";
import { Icon } from "@iconify/react";
import API_BASE_URL from "../../../config";
import { buildCollectorInboundUrl, collectorType } from "./collectorConstants";
import layout from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import styles from "./CollectorFormModal.module.css";

/** One labelled text input of the collector form. */
function TextField({ id, label, value, onChange, placeholder, hint, type = "text", required }) {
  return (
    <div className={`${layout.field} ${layout.fieldFull}`}>
      <label
        className={`${layout.label}${required ? ` ${layout.labelRequired}` : ""}`}
        htmlFor={id}
      >
        {label}
      </label>
      <input
        id={id}
        type={type}
        className={layout.input}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={type === "password" ? "new-password" : "off"}
        spellCheck={false}
      />
      {hint ? <p className={styles.fieldHint}>{hint}</p> : null}
    </div>
  );
}

/**
 * Connection fields of the non-IMAP collectors: Microsoft 365 (Graph), Gmail (API),
 * webhook and pushed email (secret URL).
 */
export default function CollectorSourceFields({ draft, patchDraft, copy }) {
  const src = copy.collectorForm.sources;
  const type = collectorType(draft);

  if (type === "webhook" || type === "inbound_email") {
    const url = buildCollectorInboundUrl(API_BASE_URL, draft.inboundToken);
    const copyUrl = async () => {
      try {
        await navigator.clipboard.writeText(url);
        toast.success(src.urlCopied);
      } catch {
        toast.error(url);
      }
    };
    return (
      <div className={layout.fieldGrid2}>
        <div className={`${layout.field} ${layout.fieldFull}`}>
          <label className={layout.label} htmlFor="collector-inbound-url">
            {src.urlTitle}
          </label>
          {url ? (
            <div className={styles.folderRow}>
              <input
                id="collector-inbound-url"
                type="text"
                className={layout.input}
                value={url}
                readOnly
                onFocus={(e) => e.target.select()}
              />
              <button
                type="button"
                className={styles.browseBtn}
                title={src.copyUrl}
                onClick={copyUrl}
              >
                <Icon icon="mdi:content-copy" />
              </button>
            </div>
          ) : (
            <p className={styles.providerHelp}>{src.urlPending}</p>
          )}
          {url ? <p className={styles.fieldHint}>{src.urlHint}</p> : null}
          <p className={styles.providerHelp}>
            {type === "webhook" ? src.webhookHelp : src.inboundHelp}
          </p>
        </div>
        <TextField
          id="collector-reply-address"
          label={src.replyAddressLabel}
          value={draft.replyAddress}
          onChange={(value) => patchDraft({ replyAddress: value })}
          placeholder={src.replyAddressPlaceholder}
          hint={src.replyAddressHint}
        />
      </div>
    );
  }

  const mailboxField = (
    <TextField
      id="collector-mailbox"
      label={src.mailboxLabel}
      value={draft.mailbox}
      onChange={(value) =>
        patchDraft({
          mailbox: value,
          ...(!String(draft.name || "").trim() || draft.name === draft.mailbox
            ? { name: value }
            : {}),
        })
      }
      placeholder={src.mailboxPlaceholder}
      hint={src.mailboxHint}
      required
    />
  );

  if (type === "microsoft365") {
    return (
      <div className={layout.fieldGrid2}>
        {mailboxField}
        <TextField
          id="collector-tenant"
          label={src.tenantIdLabel}
          value={draft.tenantId}
          onChange={(value) => patchDraft({ tenantId: value.trim() })}
          placeholder="00000000-0000-0000-0000-000000000000"
          required
        />
        <TextField
          id="collector-client-id"
          label={src.clientIdLabel}
          value={draft.clientId}
          onChange={(value) => patchDraft({ clientId: value.trim() })}
          placeholder="00000000-0000-0000-0000-000000000000"
          required
        />
        <TextField
          id="collector-client-secret"
          label={src.clientSecretLabel}
          type="password"
          value={draft.clientSecret}
          onChange={(value) => patchDraft({ clientSecret: value.trim() })}
          required
        />
        <p className={`${styles.providerHelp} ${layout.fieldFull}`}>{src.m365Help}</p>
      </div>
    );
  }

  // Gmail / Google Workspace
  const oauth = draft.googleAuthMode === "oauth";
  return (
    <div className={layout.fieldGrid2}>
      {mailboxField}
      <div className={`${layout.field} ${layout.fieldFull}`}>
        <label className={layout.label} htmlFor="collector-google-auth">
          {src.googleAuthLabel}
        </label>
        <select
          id="collector-google-auth"
          className={layout.input}
          value={oauth ? "oauth" : "service_account"}
          onChange={(e) => patchDraft({ googleAuthMode: e.target.value })}
        >
          <option value="service_account">{src.googleAuthServiceAccount}</option>
          <option value="oauth">{src.googleAuthOauth}</option>
        </select>
      </div>
      {oauth ? (
        <>
          <TextField
            id="collector-oauth-client-id"
            label={src.oauthClientIdLabel}
            value={draft.clientId}
            onChange={(value) => patchDraft({ clientId: value.trim() })}
            required
          />
          <TextField
            id="collector-oauth-client-secret"
            label={src.oauthClientSecretLabel}
            type="password"
            value={draft.clientSecret}
            onChange={(value) => patchDraft({ clientSecret: value.trim() })}
            required
          />
          <TextField
            id="collector-refresh-token"
            label={src.refreshTokenLabel}
            type="password"
            value={draft.refreshToken}
            onChange={(value) => patchDraft({ refreshToken: value.trim() })}
            required
          />
        </>
      ) : (
        <div className={`${layout.field} ${layout.fieldFull}`}>
          <label className={`${layout.label} ${layout.labelRequired}`} htmlFor="collector-sa-json">
            {src.serviceAccountLabel}
          </label>
          <textarea
            id="collector-sa-json"
            className={layout.input}
            rows={4}
            value={draft.serviceAccountJson || ""}
            onChange={(e) => patchDraft({ serviceAccountJson: e.target.value })}
            placeholder={src.serviceAccountPlaceholder}
            spellCheck={false}
          />
          <p className={styles.providerHelp}>{src.gmailHelp}</p>
        </div>
      )}
    </div>
  );
}
