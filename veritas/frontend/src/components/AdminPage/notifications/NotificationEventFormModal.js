import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { Switch } from "../AdminUi";
import {
  NOTIFICATION_CHANNEL_OPTIONS,
  TEAMS_THEME_COLOR_PRESETS,
  WEBHOOK_CHANNEL_ICON_BY_KEY,
  describeNotificationEventChannels,
  isSoonElementKey,
  normalizeNotificationEventChannels,
  parseEmailTags,
} from "./notificationEventConstants";
import layout from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import formStyles from "../mail/IngestionRuleFormModal.module.css";
import styles from "./NotificationEventFormModal.module.css";
import {
  sendNotificationEmailPreview,
  uploadNotificationEmailAsset,
} from "../../../api/notifications/notificationEmailPreview";
import { sanitizeHtml, toRichPreviewHtml } from "../../../utils/sanitizeHtml";
import {
  renderNotificationTemplate,
  wrapVeritasEmailPreview,
} from "../../../utils/notifications/notificationEmailPreview";
import { CloseIcon } from "../../Misc/Icons/AppIcons";
import { askTextInEditor } from "../../Misc/PromptDialog/askText";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import {
  getLocalizedNotificationChannels,
  getLocalizedNotificationFormSections,
  getLocalizedNotificationSources,
  getNotificationEventCopy,
} from "./notificationEventI18n";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";
function EmailChipField({
  emails,
  inputValue,
  onInputChange,
  onAdd,
  onRemove,
  placeholder,
  removeLabel,
}) {
  return (
    <div className={styles.emailChipField}>
      {emails.map((email) => (
        <span key={email} className={styles.emailChip}>
          {email}
          <button
            type="button"
            className={styles.emailChipRemove}
            onClick={() => onRemove(email)}
            title={removeLabel}
          >
            <Icon icon="mdi:close" />
          </button>
        </span>
      ))}
      <input
        className={styles.emailChipInput}
        value={inputValue}
        onChange={(e) => onInputChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "," || e.key === "Tab") {
            e.preventDefault();
            onAdd(inputValue);
            onInputChange("");
          }
          if (e.key === "Backspace" && !inputValue.trim() && emails.length > 0) {
            onRemove(emails[emails.length - 1]);
          }
        }}
        onBlur={() => {
          onAdd(inputValue);
          onInputChange("");
        }}
        placeholder={emails.length ? "" : placeholder}
      />
    </div>
  );
}
export default function NotificationEventFormModal({
  open,
  mode = "create",
  draft,
  setDraft,
  saving = false,
  availableClients = [],
  webhooks = [],
  commentTemplates = [],
  notificationTemplates = null,
  availableChannels = null,
  inAppEventOption = null,
  inAppEventSettings = null,
  onInAppEventSettingsChange,
  formCopy = {},
  editorRef,
  onClose,
  onSave,
  onOpenVariables,
}) {
  const locale = useAppLocale();
  const eventCopy = useMemo(() => getNotificationEventCopy(locale), [locale]);
  const t = eventCopy.modal;
  const sourceOptions = useMemo(() => getLocalizedNotificationSources(eventCopy), [eventCopy]);
  const formSections = useMemo(() => getLocalizedNotificationFormSections(eventCopy), [eventCopy]);
  const findSource = (key) => sourceOptions.find((item) => item.key === key) || sourceOptions[0];
  const templates = Array.isArray(notificationTemplates) ? notificationTemplates : commentTemplates;
  const channelOptions = getLocalizedNotificationChannels(
    eventCopy,
    availableChannels
      ? NOTIFICATION_CHANNEL_OPTIONS.filter(
          (item) =>
            availableChannels.includes(item.key) ||
            (item.key === "sms" && availableChannels.includes("sms")),
        )
      : NOTIFICATION_CHANNEL_OPTIONS,
  );
  const isCreate = mode === "create";
  const [activeSection, setActiveSection] = useState("trigger");
  const [emailToInput, setEmailToInput] = useState("");
  const [emailCcInput, setEmailCcInput] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [showEmailPreview, setShowEmailPreview] = useState(false);
  const [sendingPreview, setSendingPreview] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [webhookSelectOpen, setWebhookSelectOpen] = useState(false);
  const webhookSelectRef = useRef(null);
  const imageInputRef = useRef(null);
  const internalEditorRef = useRef(null);
  const resolvedEditorRef = editorRef || internalEditorRef;
  useEffect(() => {
    if (!open) return;
    setActiveSection("trigger");
    setEmailToInput("");
    setEmailCcInput("");
    setShowPreview(false);
    setShowEmailPreview(false);
    setWebhookSelectOpen(false);
  }, [open]);
  // Éditeur monté uniquement sur l'onglet Contenu : sync à l'entrée.
  useEffect(() => {
    if (!open || activeSection !== "content" || draft?.useTemplate) return undefined;
    let cancelled = false;
    const fill = () => {
      if (cancelled || !resolvedEditorRef?.current) return false;
      resolvedEditorRef.current.innerHTML = String(draft?.customMessage || "");
      return true;
    };
    if (fill())
      return () => {
        cancelled = true;
      };
    const frame = window.requestAnimationFrame(() => {
      fill();
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeSection, draft?.useTemplate, draft?.id, resolvedEditorRef]);
  useEffect(() => {
    if (!open) return;
    const handleDocumentClick = (event) => {
      if (!webhookSelectRef.current) return;
      if (!webhookSelectRef.current.contains(event.target)) {
        setWebhookSelectOpen(false);
      }
    };
    document.addEventListener("mousedown", handleDocumentClick);
    return () => document.removeEventListener("mousedown", handleDocumentClick);
  }, [open]);
  const selectedWebhook = useMemo(
    () => webhooks.find((webhook) => String(webhook?.id || "") === String(draft?.webhookId || "")),
    [webhooks, draft?.webhookId],
  );
  const selectedChannels = useMemo(() => normalizeNotificationEventChannels(draft), [draft]);
  const usesMail = selectedChannels.includes("mail");
  const usesWebhook = selectedChannels.includes("webhook");
  const usesInApp = selectedChannels.includes("inapp") || selectedChannels.includes("browser");
  const runtimeChannels = selectedChannels.filter(
    (key) => key !== "inapp" && key !== "browser" && key !== "sms",
  );
  const isTeamsWebhook =
    usesWebhook && String(selectedWebhook?.channel || "").toLowerCase() === "teams";
  const sectionMeta = useMemo(() => {
    const mailOk = !usesMail || parseEmailTags(draft?.emailTo).length > 0;
    const webhookOk = !usesWebhook || Boolean(String(draft?.webhookId || "").trim());
    const channelOk = (usesInApp || runtimeChannels.length > 0) && mailOk && webhookOk;
    const contentOk =
      runtimeChannels.length === 0 ||
      (draft?.useTemplate
        ? Boolean(String(draft?.templateId || "").trim())
        : Boolean(String(draft?.customMessage || "").trim()));
    return {
      trigger: Boolean(draft?.source && draft?.element),
      target:
        draft?.scopeType !== "enterprise" || Boolean(String(draft?.enterpriseId || "").trim()),
      channel: channelOk,
      content: contentOk,
    };
  }, [draft, usesMail, usesWebhook, usesInApp, runtimeChannels]);
  const emailPreviewDoc = useMemo(() => {
    if (!showEmailPreview || !draft) return "";
    const body = String(draft.customMessage || "");
    return wrapVeritasEmailPreview({
      title: renderNotificationTemplate(String(draft.emailSubject || "Notification")),
      content: toRichPreviewHtml(renderNotificationTemplate(body)),
    });
  }, [showEmailPreview, draft]);
  if (!open || !draft) return null;
  const patchDraft = (patch) =>
    setDraft((prev) => ({
      ...prev,
      ...patch,
    }));
  const toggleChannel = (channelKey, enabled) => {
    setDraft((prev) => {
      const current = normalizeNotificationEventChannels(prev);
      const next = enabled
        ? Array.from(new Set([...current, channelKey]))
        : current.filter((item) => item !== channelKey);
      return {
        ...prev,
        channels: next,
        channel: next[0] || "",
        webhookId: next.includes("webhook") ? prev.webhookId : "",
      };
    });
  };
  const addEmailChip = (field, rawValue) => {
    const candidate = String(rawValue || "")
      .trim()
      .replace(/,$/, "");
    if (!candidate) return;
    setDraft((prev) => {
      const current = parseEmailTags(prev?.[field] || "");
      const exists = current.some((email) => email.toLowerCase() === candidate.toLowerCase());
      if (exists) return prev;
      return {
        ...prev,
        [field]: [...current, candidate].join(", "),
      };
    });
  };
  const removeEmailChip = (field, valueToRemove) => {
    setDraft((prev) => {
      const nextList = parseEmailTags(prev?.[field] || "").filter(
        (email) => email.toLowerCase() !== String(valueToRemove || "").toLowerCase(),
      );
      return {
        ...prev,
        [field]: nextList.join(", "),
      };
    });
  };
  const execEditorCommand = (command, value = null) => {
    if (!resolvedEditorRef.current) return;
    resolvedEditorRef.current.focus();
    document.execCommand(command, false, value);
    patchDraft({
      customMessage: String(resolvedEditorRef.current?.innerHTML || "").replace(
        /\soutline:\s*[^;"']+;?/gi,
        "",
      ),
    });
  };
  const insertImageUrl = async () => {
    const rawUrl = await askTextInEditor({
      title: "URL publique de l'image (https://…)",
      defaultValue: "https://",
      type: "url",
    });
    if (!rawUrl) return;
    const url = String(rawUrl || "").trim();
    if (!/^https?:\/\//i.test(url)) {
      toast.error("URL invalide. Utilisez une adresse http(s) publique.");
      return;
    }
    execEditorCommand("insertImage", url);
  };
  const onPickImageFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploadingImage(true);
    try {
      const uploaded = await uploadNotificationEmailAsset(file);
      const url = String(uploaded?.url || "").trim();
      if (!url) throw new Error(t.uploadFailed);
      execEditorCommand("insertImage", url);
    } catch (error) {
      toast.error(error?.message || t.uploadFailed);
    } finally {
      setUploadingImage(false);
    }
  };
  const sendPreviewEmail = async () => {
    const htmlContent = String(resolvedEditorRef.current?.innerHTML || draft?.customMessage || "");
    patchDraft({
      customMessage: htmlContent,
    });
    setSendingPreview(true);
    try {
      const result = await sendNotificationEmailPreview({
        subject: draft?.emailSubject || "Notification Veritas",
        title: draft?.emailSubject || "Notification Veritas",
        htmlContent,
      });
      if (result?.skipped) {
        toast.info(`Aperçu journalisé (SMTP non configuré) — ${result.to || ""}`);
      } else {
        toast.success(`Aperçu envoyé à ${result?.to || ""}`);
      }
    } catch (error) {
      toast.error(error?.message || t.previewError);
    } finally {
      setSendingPreview(false);
    }
  };
  const selectSection = (sectionId) => {
    if (sectionId === activeSection) return;
    if (activeSection === "content" && !draft?.useTemplate && resolvedEditorRef?.current) {
      patchDraft({
        customMessage: String(resolvedEditorRef.current.innerHTML || "").replace(
          /\soutline:\s*[^;"']+;?/gi,
          "",
        ),
      });
    }
    setActiveSection(sectionId);
  };
  const modalTitle = isCreate ? t.createTitle : t.editTitle;
  const modalSubtitle = isCreate ? t.createSubtitle : t.editSubtitle;
  const renderWebhookSelect = () => {
    const disabled = !usesWebhook;
    const selectedIcon =
      WEBHOOK_CHANNEL_ICON_BY_KEY[String(selectedWebhook?.channel || "").toLowerCase()] ||
      "mingcute:link-2-fill";
    return (
      <div className={styles.webhookSelectWrap} ref={webhookSelectRef}>
        <button
          type="button"
          className={`${layout.input} ${styles.webhookSelectBtn}`}
          disabled={disabled}
          onClick={() => setWebhookSelectOpen((prev) => !prev)}
        >
          <span className={styles.webhookSelectLabel}>
            <Icon icon={selectedWebhook ? selectedIcon : "mingcute:link-2-fill"} aria-hidden />
            <span className={styles.webhookSelectText}>
              {selectedWebhook ? selectedWebhook.name || selectedWebhook.url : t.selectWebhook}
            </span>
          </span>
          <Icon icon={webhookSelectOpen ? "mdi:chevron-up" : "mdi:chevron-down"} aria-hidden />
        </button>
        {webhookSelectOpen && !disabled && (
          <div className={styles.webhookDropdown}>
            {webhooks.length === 0 && <div className={styles.webhookEmpty}>{t.noWebhooks}</div>}
            {webhooks.map((webhook) => {
              const iconName =
                WEBHOOK_CHANNEL_ICON_BY_KEY[String(webhook?.channel || "").toLowerCase()] ||
                "mingcute:link-2-fill";
              const selected = String(draft.webhookId || "") === String(webhook.id || "");
              return (
                <button
                  key={webhook.id}
                  type="button"
                  className={`${styles.webhookOption} ${selected ? styles.webhookOptionSelected : ""}`}
                  onClick={() => {
                    patchDraft({
                      webhookId: String(webhook.id || ""),
                    });
                    setWebhookSelectOpen(false);
                  }}
                >
                  <Icon icon={iconName} aria-hidden />
                  <span className={styles.webhookSelectText}>{webhook.name || webhook.url}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };
  const renderSectionContent = () => {
    switch (activeSection) {
      case "trigger":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>{eventCopy.sections.trigger.label}</h3>
            </div>

            <div className={formStyles.statusRow}>
              <div>
                <div className={formStyles.statusLabel}>{t.activeEvent}</div>
                <p className={formStyles.statusHint}>{t.activeEventHint}</p>
              </div>
              <Switch
                checked={Boolean(draft.enabled)}
                onChange={(on) =>
                  patchDraft({
                    enabled: on,
                  })
                }
                label={draft.enabled ? t.active : t.inactive}
              />
            </div>

            <div className={layout.fieldGrid2}>
              <div className={layout.field}>
                <label className={layout.label} htmlFor="notif-source">
                  {t.source}
                </label>
                <select
                  id="notif-source"
                  className={layout.input}
                  value={draft.source || "tickets"}
                  onChange={(e) => {
                    const nextSource = e.target.value;
                    const firstElement = findSource(nextSource).elements[0];
                    patchDraft({
                      source: nextSource,
                      element: firstElement?.key || "",
                    });
                  }}
                >
                  {sourceOptions.map((sourceItem) => (
                    <option key={sourceItem.key} value={sourceItem.key}>
                      {sourceItem.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className={layout.field}>
                <label className={layout.label} htmlFor="notif-element">
                  {t.element}
                </label>
                <select
                  id="notif-element"
                  className={layout.input}
                  value={draft.element || findSource(draft.source || "tickets").elements[0]?.key}
                  onChange={(e) =>
                    patchDraft({
                      element: e.target.value,
                    })
                  }
                >
                  {findSource(draft.source || "tickets").elements.map((elementItem) => (
                    <option key={elementItem.key} value={elementItem.key}>
                      {elementItem.label}
                    </option>
                  ))}
                </select>
              </div>
              {isSoonElementKey(draft.element) && (
                <div className={layout.field}>
                  <label className={layout.label} htmlFor="notif-days-before">
                    {t.daysBefore}
                  </label>
                  <input
                    id="notif-days-before"
                    type="number"
                    min="1"
                    className={layout.input}
                    value={Number(draft.daysBefore ?? 30)}
                    onChange={(e) =>
                      patchDraft({
                        daysBefore: Number(e.target.value || 1),
                      })
                    }
                  />
                </div>
              )}
            </div>
          </>
        );
      case "target":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>{eventCopy.sections.target.label}</h3>
            </div>
            <div className={layout.fieldGrid2}>
              <div className={layout.field}>
                <label className={layout.label} htmlFor="notif-scope">
                  {t.scope}
                </label>
                <select
                  id="notif-scope"
                  className={layout.input}
                  value={draft.scopeType || "all"}
                  onChange={(e) =>
                    patchDraft({
                      scopeType: e.target.value,
                      enterpriseId: e.target.value === "enterprise" ? draft.enterpriseId : "",
                    })
                  }
                >
                  <option value="all">{t.scopeAll}</option>
                  <option value="enterprise">{t.scopeEnterprise}</option>
                </select>
              </div>
              <div className={layout.field}>
                <label className={layout.label} htmlFor="notif-enterprise">
                  {t.company}
                </label>
                <select
                  id="notif-enterprise"
                  className={layout.input}
                  value={draft.enterpriseId || ""}
                  onChange={(e) =>
                    patchDraft({
                      enterpriseId: e.target.value,
                    })
                  }
                  disabled={(draft.scopeType || "all") !== "enterprise"}
                >
                  <option value="">{t.selectCompany}</option>
                  {availableClients.map((client) => (
                    <option key={String(client?.id)} value={String(client?.id)}>
                      {client?.name || client?.nom || `Company ${client?.id}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </>
        );
      case "channel":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>{eventCopy.sections.channel.label}</h3>
            </div>

            {channelOptions.map((channelItem) => {
              const checked = selectedChannels.includes(channelItem.key);
              const comingSoon = Boolean(channelItem.comingSoon);
              const hint = comingSoon
                ? t.soonHint
                : channelItem.key === "inapp"
                  ? formCopy.inAppHint || t.inAppHint
                  : channelItem.key === "mail"
                    ? formCopy.mailHint || t.mailHint
                    : formCopy.webhookHint || t.webhookHint;
              return (
                <div key={channelItem.key} className={formStyles.statusRow}>
                  <div>
                    <div className={formStyles.statusLabel}>{channelItem.label}</div>
                    <p className={formStyles.statusHint}>{hint}</p>
                  </div>
                  <Switch
                    checked={checked}
                    disabled={comingSoon}
                    onChange={(on) => toggleChannel(channelItem.key, on)}
                    label={checked ? t.enabled : t.disabled}
                  />
                </div>
              );
            })}

            {usesInApp &&
            inAppEventOption &&
            Array.isArray(inAppEventOption.fields) &&
            inAppEventOption.fields.length > 0 &&
            inAppEventSettings ? (
              <div
                style={{
                  marginTop: "0.75rem",
                }}
              >
                <div className={formStyles.statusLabel}>
                  {formCopy.inAppOptions || t.inAppOptions}
                </div>
                {inAppEventOption.fields.map((field) => (
                  <div key={field.key} className={formStyles.statusRow}>
                    <div>
                      <div className={formStyles.statusLabel}>{field.label}</div>
                      <p className={formStyles.statusHint}>{field.hint}</p>
                    </div>
                    <Switch
                      checked={inAppEventSettings[field.key] === true}
                      onChange={(on) =>
                        onInAppEventSettingsChange?.((prev) => ({
                          ...(prev || {}),
                          [field.key]: on,
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
            ) : null}

            {usesMail && (
              <>
                <div
                  className={`${layout.field} ${layout.fieldFull}`}
                  style={{
                    marginTop: "0.75rem",
                  }}
                >
                  <label className={layout.label}>{formCopy.subjectLabel || t.subjectLabel}</label>
                  <input
                    className={layout.input}
                    value={draft.emailSubject || ""}
                    onChange={(e) =>
                      patchDraft({
                        emailSubject: e.target.value,
                      })
                    }
                    placeholder={formCopy.subjectPlaceholder || ""}
                  />
                </div>
                <div
                  className={`${layout.field} ${layout.fieldFull}`}
                  style={{
                    marginTop: "0.75rem",
                  }}
                >
                  <label className={layout.label}>{t.recipients}</label>
                  <EmailChipField
                    removeLabel={t.remove}
                    emails={parseEmailTags(draft.emailTo)}
                    inputValue={emailToInput}
                    onInputChange={setEmailToInput}
                    onAdd={(value) => addEmailChip("emailTo", value)}
                    onRemove={(email) => removeEmailChip("emailTo", email)}
                    placeholder={t.addRecipient}
                  />
                </div>
                <div
                  className={`${layout.field} ${layout.fieldFull}`}
                  style={{
                    marginTop: "0.75rem",
                  }}
                >
                  <label className={layout.label}>{t.cc}</label>
                  <EmailChipField
                    removeLabel={t.remove}
                    emails={parseEmailTags(draft.emailCc)}
                    inputValue={emailCcInput}
                    onInputChange={setEmailCcInput}
                    onAdd={(value) => addEmailChip("emailCc", value)}
                    onRemove={(email) => removeEmailChip("emailCc", email)}
                    placeholder={t.addCc}
                  />
                </div>
              </>
            )}

            {usesWebhook && (
              <div
                className={`${layout.field} ${layout.fieldFull}`}
                style={{
                  marginTop: "0.75rem",
                }}
              >
                <label className={layout.label}>{t.webhook}</label>
                {renderWebhookSelect()}
              </div>
            )}
          </>
        );
      case "content":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>{eventCopy.sections.content.label}</h3>
            </div>

            <div className={formStyles.statusRow}>
              <div>
                <div className={formStyles.statusLabel}>{t.useTemplate}</div>
                <p className={formStyles.statusHint}>
                  {formCopy.useTemplateHint || "Réutilise un template du catalogue Notifications."}
                </p>
              </div>
              <Switch
                checked={Boolean(draft.useTemplate)}
                onChange={(on) =>
                  patchDraft({
                    useTemplate: on,
                    templateId: on ? draft.templateId : "",
                  })
                }
                label={draft.useTemplate ? t.enabled : t.disabled}
              />
            </div>

            {draft.useTemplate ? (
              <div className={`${layout.field} ${layout.fieldFull}`}>
                <label className={layout.label} htmlFor="notif-template">
                  {t.selectedTemplate}
                </label>
                <select
                  id="notif-template"
                  className={layout.input}
                  value={draft.templateId || ""}
                  onChange={(e) =>
                    patchDraft({
                      templateId: e.target.value,
                    })
                  }
                >
                  <option value="">{t.selectTemplate}</option>
                  {templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name || t.unnamedTemplate}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <>
                <div className={styles.toolbar}>
                  <button
                    type="button"
                    className={styles.toolBtn}
                    onClick={() => execEditorCommand("bold")}
                  >
                    <strong>B</strong>
                  </button>
                  <button
                    type="button"
                    className={styles.toolBtn}
                    onClick={() => execEditorCommand("italic")}
                  >
                    <em>I</em>
                  </button>
                  <button
                    type="button"
                    className={styles.toolBtn}
                    onClick={() => execEditorCommand("underline")}
                  >
                    <u>U</u>
                  </button>
                  <button
                    type="button"
                    className={styles.toolBtn}
                    onClick={() => execEditorCommand("insertUnorderedList")}
                  >
                    • List
                  </button>
                  <button
                    type="button"
                    className={styles.toolBtn}
                    onClick={async () => {
                      const url = await askTextInEditor({
                        title: t.linkUrl,
                        defaultValue: "https://",
                        type: "url",
                      });
                      if (url) execEditorCommand("createLink", url);
                    }}
                  >
                    Link
                  </button>
                  <button type="button" className={styles.toolBtn} onClick={onOpenVariables}>
                    Variables
                  </button>
                  <button type="button" className={styles.toolBtn} onClick={insertImageUrl}>
                    <Icon icon="mdi:link-box-outline" aria-hidden />
                    Image URL
                  </button>
                  <button
                    type="button"
                    className={styles.toolBtn}
                    disabled={uploadingImage}
                    onClick={() => imageInputRef.current?.click()}
                  >
                    <Icon
                      icon={uploadingImage ? "mdi:loading" : "mdi:image-outline"}
                      className={uploadingImage ? layout.spinning : undefined}
                      aria-hidden
                    />
                    Image
                  </button>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    hidden
                    onChange={onPickImageFile}
                  />
                  <input
                    type="color"
                    className={styles.colorInput}
                    onChange={(e) => execEditorCommand("foreColor", e.target.value)}
                    title={t.textColor}
                  />
                  <button
                    type="button"
                    className={styles.toolBtn}
                    onClick={() => {
                      patchDraft({
                        customMessage: String(
                          resolvedEditorRef.current?.innerHTML || draft.customMessage || "",
                        ),
                      });
                      setShowEmailPreview((prev) => !prev);
                    }}
                  >
                    <Icon
                      icon={showEmailPreview ? "mdi:eye-off-outline" : "mdi:eye-outline"}
                      aria-hidden
                    />
                    {showEmailPreview ? t.hidePreview : t.showPreview}
                  </button>
                  <button
                    type="button"
                    className={styles.toolBtn}
                    onClick={() => setShowPreview((prev) => !prev)}
                    disabled={!isTeamsWebhook}
                  >
                    <Icon icon={showPreview ? "mdi:chevron-up" : "mdi:chevron-down"} aria-hidden />
                    {t.teamsPreview}
                  </button>
                </div>

                {isTeamsWebhook && (
                  <div
                    style={{
                      marginBottom: "0.75rem",
                    }}
                  >
                    <label className={layout.label}>{t.teamsAccent}</label>
                    <div className={styles.colorSwatches}>
                      {TEAMS_THEME_COLOR_PRESETS.map((color) => {
                        const selected =
                          String(draft.teamsThemeColor || "").toLowerCase() ===
                          String(color).toLowerCase();
                        return (
                          <button
                            key={color}
                            type="button"
                            title={color}
                            className={`${styles.colorSwatch} ${selected ? styles.colorSwatchSelected : ""}`}
                            style={{
                              background: color,
                            }}
                            onClick={() =>
                              patchDraft({
                                teamsThemeColor: color,
                              })
                            }
                          />
                        );
                      })}
                      <div className={styles.customColorRow}>
                        <span className={styles.customColorLabel}>{t.custom}</span>
                        <input
                          type="color"
                          className={styles.colorInput}
                          value={String(draft.teamsThemeColor || "#13BA8E")}
                          onChange={(e) =>
                            patchDraft({
                              teamsThemeColor: e.target.value,
                            })
                          }
                          title={t.customColor}
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div
                  ref={resolvedEditorRef}
                  className={styles.editor}
                  contentEditable
                  suppressContentEditableWarning
                  onInput={(e) =>
                    patchDraft({
                      customMessage: String(e.currentTarget?.innerHTML || "").replace(
                        /\soutline:\s*[^;"']+;?/gi,
                        "",
                      ),
                    })
                  }
                />

                <div className={styles.emailPreviewActions}>
                  <button
                    type="button"
                    className={layout.ghostBtn}
                    onClick={sendPreviewEmail}
                    disabled={sendingPreview || saving}
                  >
                    {sendingPreview ? (
                      <Icon icon="mdi:loading" className={layout.spinning} />
                    ) : (
                      <Icon icon="mdi:email-fast-outline" />
                    )}
                    {sendingPreview ? t.sending : t.sendPreview}
                  </button>
                </div>

                {showEmailPreview && (
                  <div className={styles.emailPreviewWrap}>
                    <div className={styles.emailPreviewHeader}>
                      <span className={styles.emailPreviewLabel}>
                        Aperçu e-mail (données d'exemple)
                      </span>
                    </div>
                    <iframe
                      className={styles.emailPreviewFrame}
                      title="email-preview"
                      sandbox=""
                      srcDoc={emailPreviewDoc}
                    />
                  </div>
                )}

                {showPreview && isTeamsWebhook && (
                  <div className={styles.previewWrap}>
                    <div className={styles.previewLabel}>{t.teamsPreview}</div>
                    <div
                      className={styles.previewCard}
                      style={{
                        borderTop: `4px solid ${String(draft.teamsThemeColor || "#13BA8E")}`,
                      }}
                    >
                      <div className={styles.previewTitle}>Veritas - Notification</div>
                      <div
                        className={styles.previewBody}
                        dangerouslySetInnerHTML={{
                          __html: sanitizeHtml(
                            String(
                              resolvedEditorRef.current?.innerHTML || draft.customMessage || "",
                            ).trim() || `<em>${t.noCustomMessage}</em>`,
                          ),
                        }}
                      />
                    </div>
                  </div>
                )}

                {!isTeamsWebhook && !showEmailPreview && (
                  <p className={styles.hintText}>
                    Utilisez « Aperçu email » pour visualiser le rendu, ou activez un webhook Teams
                    pour la preview Teams.
                  </p>
                )}
              </>
            )}
          </>
        );
      default:
        return null;
    }
  };
  return createPortal(
    <div className={layout.overlay} onClick={onClose} role="presentation">
      <div
        className={layout.shell}
        style={{
          maxWidth: "min(920px, 100%)",
        }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="notification-event-form-title"
      >
        <div className={layout.accentBar} aria-hidden />
        <header className={layout.header}>
          <div className={layout.headerMain}>
            <div className={layout.headerIconWrap} aria-hidden>
              <Icon icon={isCreate ? "mdi:bell-plus-outline" : "mdi:bell-cog-outline"} />
            </div>
            <div className={layout.headerText}>
              <p className={layout.eyebrow}>{t.eyebrow}</p>
              <h2 className={layout.title} id="notification-event-form-title">
                {modalTitle}
              </h2>
              <p className={layout.subtitle}>{modalSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            className={layout.closeBtn}
            onClick={onClose}
            disabled={saving}
            aria-label={t.close}
          >
            <CloseIcon />
          </button>
        </header>

        <div className={layout.body}>
          <nav className={layout.nav} aria-label={t.sectionsAria}>
            <UiKitSlidingIndicator variant="none" className={layout.navIndicator} />
            {formSections.map((section) => (
              <button
                key={section.id}
                type="button"
                className={`${layout.navItem} ${activeSection === section.id ? layout.navItemActive : ""}`}
                onClick={() => selectSection(section.id)}
                aria-current={activeSection === section.id ? "step" : undefined}
              >
                <Icon icon={section.icon} className={layout.navItemIcon} aria-hidden />
                <span className={layout.navItemText}>
                  <span className={layout.navItemLabel}>{section.label}</span>
                  <span className={layout.navItemHint}>{section.description}</span>
                </span>
                {sectionMeta[section.id] && <span className={layout.navBadge}>✓</span>}
              </button>
            ))}
          </nav>

          <div className={layout.content}>{renderSectionContent()}</div>
        </div>

        <footer className={layout.footer}>
          <span className={layout.footerHint}>
            {findSource(draft.source).label} · {describeNotificationEventChannels(draft)}
          </span>
          <div className={layout.footerActions}>
            <button type="button" className={layout.ghostBtn} onClick={onClose} disabled={saving}>
              {t.cancel}
            </button>
            <button
              type="button"
              className={layout.primaryBtn}
              onClick={() => {
                if (
                  activeSection === "content" &&
                  !draft?.useTemplate &&
                  resolvedEditorRef?.current
                ) {
                  patchDraft({
                    customMessage: String(resolvedEditorRef.current.innerHTML || "").replace(
                      /\soutline:\s*[^;"']+;?/gi,
                      "",
                    ),
                  });
                }
                onSave?.();
              }}
              disabled={saving}
            >
              {saving ? (
                <>
                  <Icon icon="mdi:loading" className={layout.spinning} aria-hidden />
                  {t.saving}
                </>
              ) : isCreate ? (
                <>
                  <Icon icon="mdi:check" aria-hidden />
                  {t.create}
                </>
              ) : (
                <>
                  <Icon icon="mdi:content-save-outline" aria-hidden />
                  {t.save}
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
