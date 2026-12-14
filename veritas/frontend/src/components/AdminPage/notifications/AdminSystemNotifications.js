import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { BtnIcon, Switch } from "../AdminUi";
import SettingsSection from "../platform/AdminGeneralSettingsSection";
import catalogStyles from "./AdminNotificationCatalog.module.css";
import formStyles from "./NotificationEventFormModal.module.css";
import layout from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { getNotificationEventCopy } from "./notificationEventI18n";
import {
  sendNotificationEmailPreview,
  uploadNotificationEmailAsset,
} from "../../../api/notifications/notificationEmailPreview";
import {
  DEFAULT_IN_APP_SETTINGS,
  normalizeInAppSettings,
} from "../../../utils/notifications/inAppNotificationSettings";
import {
  normalizeSystemNotificationsWithCatalog,
  renderEmailPreview,
  useSystemNotificationCatalog,
} from "../../../api/notifications/emailSettings";
import {
  fetchTicketAutomationConfig,
  getTicketAutomationConfig,
  saveTicketAutomationConfig,
} from "../../../utils/tickets/ticketAutomationStorage";
import { renderNotificationTemplate } from "../../../utils/notifications/notificationEmailPreview";
import { getAdminNotificationCenterCopy, interpolate } from "./adminNotificationCenterI18n";
import { CloseIcon } from "../../Misc/Icons/AppIcons";
import { askTextInEditor } from "../../Misc/PromptDialog/askText";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";

function persist(nextSettings) {
  const current = getTicketAutomationConfig();
  return saveTicketAutomationConfig({
    ...current,
    notificationSettings: nextSettings,
  });
}

function syncEditorBody(editorRef, setDraft) {
  setDraft((prev) => ({
    ...prev,
    body: String(editorRef.current?.innerHTML || prev?.body || ""),
  }));
}

function insertVariable(variable, editorRef, setDraft) {
  const token = `{{${variable}}}`;
  if (document.activeElement?.tagName === "INPUT") {
    const input = document.activeElement;
    const start = input.selectionStart || 0;
    const end = input.selectionEnd || start;
    const next = `${input.value.slice(0, start)}${token}${input.value.slice(end)}`;
    setDraft((prev) => ({
      ...prev,
      subject: next,
    }));
    return;
  }
  editorRef.current?.focus();
  document.execCommand("insertText", false, token);
  syncEditorBody(editorRef, setDraft);
}

export default function AdminSystemNotifications() {
  const locale = useAppLocale();
  const copy = useMemo(() => getAdminNotificationCenterCopy(locale), [locale]);
  const editorCopy = useMemo(() => getNotificationEventCopy(locale).modal, [locale]);
  const [settings, setSettings] = useState(() => getTicketAutomationConfig()?.notificationSettings);
  const [draftKey, setDraftKey] = useState("");
  const [draft, setDraft] = useState(null);
  const [activeSection, setActiveSection] = useState("channels");
  const [showEmailPreview, setShowEmailPreview] = useState(false);
  const [sendingPreview, setSendingPreview] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const editorRef = useRef(null);
  const imageInputRef = useRef(null);
  // Catalogue (modèles par défaut, thèmes, variables) lu sur le serveur : source unique.
  const { catalog } = useSystemNotificationCatalog();
  const defs = useMemo(() => catalog?.items || [], [catalog]);
  const system = useMemo(
    () => normalizeSystemNotificationsWithCatalog(catalog, settings?.systemNotifications),
    [catalog, settings],
  );

  useEffect(() => {
    fetchTicketAutomationConfig().then((config) => setSettings(config?.notificationSettings));
  }, []);

  // L'éditeur n'est monté que sur l'onglet Email : synchroniser le HTML à l'entrée
  // (sinon innerHTML reste vide et Enregistrer écrase le template sauvegardé).
  useEffect(() => {
    if (!draftKey || activeSection !== "email") return undefined;
    let cancelled = false;
    const fill = () => {
      if (cancelled || !editorRef.current) return false;
      editorRef.current.innerHTML = String(draft?.body || "");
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
    // Intentionnellement : ne pas dépendre de draft.body (sinon reset pendant la saisie).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey, activeSection]);

  const def = defs.find((item) => item.key === draftKey);

  const sections = useMemo(() => {
    if (!def) return [];
    const list = [
      {
        id: "channels",
        label: copy.system.sections?.channels?.label || "Activation",
        description: copy.system.sections?.channels?.description || "",
        icon: "mdi:toggle-switch-outline",
      },
    ];
    if (def.channels.includes("email")) {
      list.push({
        id: "email",
        label: copy.system.sections?.email?.label || "Email",
        description: copy.system.sections?.email?.description || "",
        icon: "mdi:email-outline",
      });
    }
    if (def.channels.includes("inapp")) {
      list.push({
        id: "inapp",
        label: copy.system.sections?.inapp?.label || "Centre de notifications",
        description: copy.system.sections?.inapp?.description || "",
        icon: "mdi:bell-outline",
      });
    }
    return list;
  }, [def, copy]);

  useEffect(() => {
    if (!sections.length) return;
    if (!sections.some((section) => section.id === activeSection)) {
      setActiveSection(sections[0].id);
    }
  }, [sections, activeSection]);

  const openEdit = (key) => {
    const itemDef = defs.find((item) => item.key === key);
    const inApp = normalizeInAppSettings(settings?.inAppSettings);
    const event = itemDef?.inAppKey
      ? inApp.events[itemDef.inAppKey] || DEFAULT_IN_APP_SETTINGS.events[itemDef.inAppKey] || {}
      : {};
    setDraftKey(key);
    setActiveSection("channels");
    setShowEmailPreview(false);
    setDraft({
      ...system[key],
      notifyAssignees: event.notifyAssignees !== false,
      notifyWatchers: event.notifyWatchers === true,
      excludeInternalComments: event.excludeInternalComments === true,
    });
  };

  const close = () => {
    if (saving || sendingPreview) return;
    setDraftKey("");
    setDraft(null);
    setActiveSection("channels");
    setShowEmailPreview(false);
  };

  const readEditorBody = () => {
    if (activeSection === "email" && editorRef.current) {
      const fromEditor = String(editorRef.current.innerHTML || "");
      // Garde-fou : éditeur pas encore synchronisé
      if (!fromEditor.trim() && String(draft?.body || "").trim()) {
        return String(draft.body || "");
      }
      return fromEditor;
    }
    return String(draft?.body || "");
  };

  const saveDraft = async () => {
    if (!draft || !draftKey) return;
    const itemDef = defs.find((item) => item.key === draftKey);
    const body = readEditorBody();
    const nextItem = {
      enabled: draft.enabled !== false,
      emailEnabled: draft.emailEnabled === true,
      inAppEnabled: draft.inAppEnabled === true,
      subject: String(draft.subject || ""),
      title: String(draft.title || draft.subject || ""),
      body,
      inAppTitle: String(draft.inAppTitle || ""),
      inAppBody: String(draft.inAppBody || ""),
    };
    const nextSystem = {
      ...system,
      [draftKey]: nextItem,
    };
    let nextInApp = normalizeInAppSettings(settings?.inAppSettings);
    if (itemDef?.inAppKey) {
      const currentEvent =
        nextInApp.events[itemDef.inAppKey] ||
        DEFAULT_IN_APP_SETTINGS.events[itemDef.inAppKey] ||
        {};
      const fields = itemDef.inAppFields || [];
      nextInApp = {
        ...nextInApp,
        enabled: nextItem.inAppEnabled ? true : nextInApp.enabled,
        events: {
          ...nextInApp.events,
          [itemDef.inAppKey]: {
            ...currentEvent,
            enabled: nextItem.enabled && nextItem.inAppEnabled,
            ...(fields.includes("notifyAssignees")
              ? {
                  notifyAssignees: draft.notifyAssignees !== false,
                }
              : {}),
            ...(fields.includes("notifyWatchers")
              ? {
                  notifyWatchers: draft.notifyWatchers === true,
                }
              : {}),
            ...(fields.includes("excludeInternalComments")
              ? {
                  excludeInternalComments: draft.excludeInternalComments === true,
                }
              : {}),
          },
        },
      };
    }
    const nextSettings = {
      ...settings,
      systemNotifications: nextSystem,
      inAppSettings: nextInApp,
    };
    setSaving(true);
    try {
      setSettings(nextSettings);
      await persist(nextSettings);
      toast.success(copy.system.toast.saved);
      close();
    } catch (error) {
      toast.error(error?.message || copy.system.toast.error);
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (key, enabled) => {
    const itemDef = defs.find((item) => item.key === key);
    const nextSystem = {
      ...system,
      [key]: {
        ...system[key],
        enabled,
      },
    };
    let nextInApp = normalizeInAppSettings(settings?.inAppSettings);
    if (itemDef?.inAppKey) {
      const inAppOn = enabled && nextSystem[key].inAppEnabled;
      nextInApp = {
        ...nextInApp,
        enabled: inAppOn ? true : nextInApp.enabled,
        events: {
          ...nextInApp.events,
          [itemDef.inAppKey]: {
            ...(nextInApp.events[itemDef.inAppKey] || {}),
            enabled: inAppOn,
          },
        },
      };
    }
    const nextSettings = {
      ...settings,
      systemNotifications: nextSystem,
      inAppSettings: nextInApp,
    };
    const previous = settings;
    setSettings(nextSettings);
    try {
      await persist(nextSettings);
    } catch (error) {
      setSettings(previous);
      toast.error(error?.message || copy.system.toast.error);
    }
  };

  const inAppFields = def?.inAppFields || [];

  const execEditorCommand = (command, value = null) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    document.execCommand(command, false, value);
    syncEditorBody(editorRef, setDraft);
  };

  const insertImageUrl = async () => {
    const rawUrl = await askTextInEditor({
      title: copy.system.fields.imageUrlPrompt || "URL",
      defaultValue: "https://",
      type: "url",
    });
    if (!rawUrl) return;
    const url = String(rawUrl || "").trim();
    if (!/^https?:\/\//i.test(url)) {
      toast.error(copy.system.fields.imageUrlInvalid);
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
      if (!url) throw new Error(copy.system.fields.imageUploadError);
      execEditorCommand("insertImage", url);
    } catch (error) {
      toast.error(error?.message || copy.system.fields.imageUploadError);
    } finally {
      setUploadingImage(false);
    }
  };

  const currentBodyHtml = () => readEditorBody();

  const selectSection = (sectionId) => {
    if (sectionId === activeSection) return;
    if (activeSection === "email" && editorRef.current) {
      syncEditorBody(editorRef, setDraft);
    }
    setActiveSection(sectionId);
  };

  // Aperçu rendu par le serveur : même gabarit et même apparence que l'e-mail réel.
  const [previewHtmlDoc, setPreviewHtmlDoc] = useState("");
  const previewSubject = draft?.subject;
  const previewTitle = draft?.title;
  const previewBody = draft?.body;
  useEffect(() => {
    if (!showEmailPreview) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      renderEmailPreview({
        subject: previewSubject || "",
        title: previewTitle || previewSubject || "",
        htmlContent: previewBody || "",
      })
        .then((result) => !cancelled && setPreviewHtmlDoc(result?.html || ""))
        .catch(() => !cancelled && setPreviewHtmlDoc(""));
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showEmailPreview, previewSubject, previewTitle, previewBody]);

  /** Remet objet, titre et contenu du modèle par défaut (à enregistrer ensuite). */
  const resetToDefault = () => {
    if (!def) return;
    setDraft((prev) => ({
      ...prev,
      subject: def.defaults.subject,
      title: def.defaults.title,
      body: def.defaults.body,
    }));
    if (editorRef.current) editorRef.current.innerHTML = def.defaults.body;
    toast.info(copy.system.fields.resetDone);
  };

  const toggleEmailPreview = () => {
    syncEditorBody(editorRef, setDraft);
    setShowEmailPreview((prev) => !prev);
  };

  const sendPreviewEmail = async () => {
    if (!draft) return;
    syncEditorBody(editorRef, setDraft);
    const htmlContent = currentBodyHtml();
    setSendingPreview(true);
    try {
      const result = await sendNotificationEmailPreview({
        subject: draft.subject || "",
        title: draft.title || draft.subject || "",
        htmlContent,
      });
      const email = result?.to || "";
      if (result?.skipped) {
        toast.info(
          interpolate(copy.system.fields.previewSkipped, {
            email,
          }),
        );
      } else {
        toast.success(
          interpolate(copy.system.fields.previewSent, {
            email,
          }),
        );
      }
    } catch (error) {
      toast.error(error?.message || copy.system.fields.previewError);
    } finally {
      setSendingPreview(false);
    }
  };

  const renderSectionContent = () => {
    if (!draft || !def) return null;
    switch (activeSection) {
      case "channels":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>
                {copy.system.sections?.channels?.title || "Activation"}
              </h3>
              <p className={layout.sectionDesc}>{copy.system.sections?.channels?.desc || ""}</p>
            </div>
            <div className={layout.fieldGroupBlock}>
              <div className={formStyles.statusRow}>
                <div>
                  <div className={formStyles.statusLabel}>{copy.system.fields.enabled}</div>
                  <p className={formStyles.statusHint}>
                    {def.essential
                      ? copy.system.fields.essentialHint
                      : copy.system.fields.enabledHint}
                  </p>
                </div>
                {def.essential ? (
                  <span className={catalogStyles.badge}>{copy.system.fields.essential}</span>
                ) : (
                  <Switch
                    checked={draft.enabled !== false}
                    onChange={(on) =>
                      setDraft((prev) => ({
                        ...prev,
                        enabled: on,
                      }))
                    }
                  />
                )}
              </div>
              {def.channels.includes("email") && !def.essential ? (
                <div className={formStyles.statusRow}>
                  <div>
                    <div className={formStyles.statusLabel}>{copy.catalog.channels.mail}</div>
                    <p className={formStyles.statusHint}>{copy.system.fields.emailHint}</p>
                  </div>
                  <Switch
                    checked={draft.emailEnabled === true}
                    onChange={(on) =>
                      setDraft((prev) => ({
                        ...prev,
                        emailEnabled: on,
                      }))
                    }
                  />
                </div>
              ) : null}
              {def.channels.includes("inapp") ? (
                <div className={formStyles.statusRow}>
                  <div>
                    <div className={formStyles.statusLabel}>
                      {copy.system.fields.center || copy.catalog.channels.inapp}
                    </div>
                    <p className={formStyles.statusHint}>{copy.system.fields.inAppHint}</p>
                  </div>
                  <Switch
                    checked={draft.inAppEnabled === true}
                    onChange={(on) =>
                      setDraft((prev) => ({
                        ...prev,
                        inAppEnabled: on,
                      }))
                    }
                  />
                </div>
              ) : null}
            </div>
            {inAppFields.length ? (
              <div className={layout.fieldGroupBlock}>
                <h4 className={layout.fieldGroupTitle}>
                  {copy.system.sections?.channels?.recipientsTitle || "Destinataires"}
                </h4>
                {inAppFields.includes("notifyAssignees") ? (
                  <div className={formStyles.statusRow}>
                    <div>
                      <div className={formStyles.statusLabel}>
                        {copy.system.fields.notifyAssignees}
                      </div>
                      <p className={formStyles.statusHint}>
                        {copy.system.fields.notifyAssigneesHint}
                      </p>
                    </div>
                    <Switch
                      checked={draft.notifyAssignees !== false}
                      onChange={(on) =>
                        setDraft((prev) => ({
                          ...prev,
                          notifyAssignees: on,
                        }))
                      }
                    />
                  </div>
                ) : null}
                {inAppFields.includes("notifyWatchers") ? (
                  <div className={formStyles.statusRow}>
                    <div>
                      <div className={formStyles.statusLabel}>
                        {copy.system.fields.notifyWatchers}
                      </div>
                      <p className={formStyles.statusHint}>
                        {copy.system.fields.notifyWatchersHint}
                      </p>
                    </div>
                    <Switch
                      checked={draft.notifyWatchers === true}
                      onChange={(on) =>
                        setDraft((prev) => ({
                          ...prev,
                          notifyWatchers: on,
                        }))
                      }
                    />
                  </div>
                ) : null}
                {inAppFields.includes("excludeInternalComments") ? (
                  <div className={formStyles.statusRow}>
                    <div>
                      <div className={formStyles.statusLabel}>
                        {copy.system.fields.excludeInternal}
                      </div>
                      <p className={formStyles.statusHint}>
                        {copy.system.fields.excludeInternalHint}
                      </p>
                    </div>
                    <Switch
                      checked={draft.excludeInternalComments === true}
                      onChange={(on) =>
                        setDraft((prev) => ({
                          ...prev,
                          excludeInternalComments: on,
                        }))
                      }
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        );
      case "email":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>
                {copy.system.sections?.email?.title || "Email"}
              </h3>
              <p className={layout.sectionDesc}>{copy.system.sections?.email?.desc || ""}</p>
            </div>
            <div className={layout.fieldGroupBlock}>
              <div className={layout.field}>
                <label className={layout.label}>{copy.system.fields.subject}</label>
                <input
                  className={layout.input}
                  value={draft.subject || ""}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      subject: event.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <div className={layout.fieldGroupBlock}>
              <div className={layout.field}>
                <label className={layout.label}>{copy.system.fields.body}</label>
                <div className={formStyles.toolbar}>
                  <button
                    type="button"
                    className={formStyles.toolBtn}
                    title={editorCopy.bold}
                    onClick={() => execEditorCommand("bold")}
                  >
                    <strong>B</strong>
                  </button>
                  <button
                    type="button"
                    className={formStyles.toolBtn}
                    title={editorCopy.italic}
                    onClick={() => execEditorCommand("italic")}
                  >
                    <em>I</em>
                  </button>
                  <button
                    type="button"
                    className={formStyles.toolBtn}
                    title={editorCopy.underline}
                    onClick={() => execEditorCommand("underline")}
                  >
                    <u>U</u>
                  </button>
                  <span className={formStyles.toolbarDivider} aria-hidden />
                  <button
                    type="button"
                    className={formStyles.toolBtn}
                    onClick={() => execEditorCommand("insertUnorderedList")}
                  >
                    <Icon icon="mdi:format-list-bulleted" aria-hidden />
                    {copy.system.fields.toolbarList}
                  </button>
                  <button
                    type="button"
                    className={formStyles.toolBtn}
                    onClick={async () => {
                      const url = await askTextInEditor({
                        title: copy.system.fields.toolbarLink,
                        defaultValue: "https://",
                        type: "url",
                      });
                      if (url) execEditorCommand("createLink", url);
                    }}
                  >
                    <Icon icon="mdi:link-variant" aria-hidden />
                    {copy.system.fields.toolbarLink}
                  </button>
                  <span className={formStyles.toolbarDivider} aria-hidden />
                  <button type="button" className={formStyles.toolBtn} onClick={insertImageUrl}>
                    <Icon icon="mdi:link-box-outline" aria-hidden />
                    {copy.system.fields.toolbarImageUrl}
                  </button>
                  <button
                    type="button"
                    className={formStyles.toolBtn}
                    disabled={uploadingImage}
                    onClick={() => imageInputRef.current?.click()}
                  >
                    <Icon
                      icon={uploadingImage ? "mdi:loading" : "mdi:image-outline"}
                      className={uploadingImage ? layout.spinning : undefined}
                      aria-hidden
                    />
                    {copy.system.fields.toolbarImageUpload}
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
                    className={formStyles.colorInput}
                    onChange={(e) => execEditorCommand("foreColor", e.target.value)}
                    title={editorCopy.textColor}
                  />
                  <span className={formStyles.toolbarDivider} aria-hidden />
                  <button type="button" className={formStyles.toolBtn} onClick={toggleEmailPreview}>
                    <Icon
                      icon={showEmailPreview ? "mdi:eye-off-outline" : "mdi:eye-outline"}
                      aria-hidden
                    />
                    {showEmailPreview
                      ? copy.system.fields.toolbarHidePreview
                      : copy.system.fields.toolbarPreview}
                  </button>
                </div>
                <div
                  ref={editorRef}
                  className={formStyles.editor}
                  contentEditable
                  suppressContentEditableWarning
                  onInput={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      body: String(event.currentTarget?.innerHTML || ""),
                    }))
                  }
                />
                <p className={formStyles.hintText}>{copy.system.fields.variablesHint}</p>
                <div className={formStyles.variableChips}>
                  {def.variables.map((variable) => (
                    <button
                      key={variable}
                      type="button"
                      className={formStyles.toolBtn}
                      onClick={() => insertVariable(variable, editorRef, setDraft)}
                    >
                      {`{{${variable}}}`}
                    </button>
                  ))}
                </div>
                <div className={formStyles.emailPreviewActions}>
                  <button
                    type="button"
                    className={layout.ghostBtn}
                    onClick={resetToDefault}
                    disabled={saving}
                  >
                    <Icon icon="mdi:restore" />
                    {copy.system.fields.resetDefault}
                  </button>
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
                    {sendingPreview
                      ? copy.system.fields.sendingPreview
                      : copy.system.fields.sendPreview}
                  </button>
                </div>
                {showEmailPreview ? (
                  <div className={formStyles.emailPreviewWrap}>
                    <div className={formStyles.emailPreviewHeader}>
                      <span className={formStyles.emailPreviewLabel}>
                        {copy.system.fields.previewLabel}
                      </span>
                      <span className={formStyles.emailPreviewLabel}>
                        {copy.system.fields.previewSubject} :{" "}
                        {renderNotificationTemplate(String(draft.subject || ""))}
                      </span>
                    </div>
                    <iframe
                      className={formStyles.emailPreviewFrame}
                      title="email-preview"
                      sandbox=""
                      srcDoc={previewHtmlDoc}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          </>
        );
      case "inapp":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>
                {copy.system.sections?.inapp?.title || "Centre de notifications"}
              </h3>
              <p className={layout.sectionDesc}>{copy.system.sections?.inapp?.desc || ""}</p>
            </div>
            <div className={layout.fieldGroupBlock}>
              <div className={layout.field}>
                <label className={layout.label}>{copy.system.fields.inAppTitle}</label>
                <input
                  className={layout.input}
                  value={draft.inAppTitle || ""}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      inAppTitle: event.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <div className={layout.fieldGroupBlock}>
              <div className={layout.field}>
                <label className={layout.label}>{copy.system.fields.inAppBody}</label>
                <textarea
                  className={layout.input}
                  rows={4}
                  value={draft.inAppBody || ""}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      inAppBody: event.target.value,
                    }))
                  }
                />
              </div>
            </div>
          </>
        );
      default:
        return null;
    }
  };

  return (
    <div className={catalogStyles.layout}>
      <SettingsSection
        title={copy.system.title}
        description={copy.system.description}
        icon="mdi:email-edit-outline"
      >
        <div className={catalogStyles.groups}>
          {!catalog ? <p className={catalogStyles.rowMeta}>…</p> : null}
          {(catalog?.groups || []).map((groupId) => (
            <section key={groupId} className={catalogStyles.group}>
              <header className={catalogStyles.groupHeader}>
                <h3 className={catalogStyles.groupTitle}>
                  {copy.system.groups[groupId] || groupId}
                </h3>
              </header>
              <div className={catalogStyles.rows}>
                {defs
                  .filter((item) => item.group === groupId)
                  .map((item) => {
                    const state = system[item.key];
                    const active = state.enabled !== false;
                    const customized =
                      state.subject !== item.defaults.subject || state.body !== item.defaults.body;
                    return (
                      <article
                        key={item.key}
                        className={`${catalogStyles.row} ${active ? "" : catalogStyles.rowOff}`}
                      >
                        <div className={catalogStyles.rowMain}>
                          <p className={catalogStyles.rowTitle}>
                            {copy.system.items[item.key]?.label || item.key}
                          </p>
                          <div className={catalogStyles.rowMeta}>
                            {item.channels.includes("email") ? (
                              <span
                                className={`${catalogStyles.chip} ${state.emailEnabled && active ? catalogStyles.chipOn : ""}`}
                              >
                                {copy.catalog.channels.mail}
                              </span>
                            ) : null}
                            {item.channels.includes("inapp") ? (
                              <span
                                className={`${catalogStyles.chip} ${state.inAppEnabled && active ? catalogStyles.chipOn : ""}`}
                              >
                                {copy.system.fields.center || copy.catalog.channels.inapp}
                              </span>
                            ) : null}
                            <span className={catalogStyles.badge}>
                              {copy.system.items[item.key]?.recipients || item.recipients}
                            </span>
                            {customized ? (
                              <span className={catalogStyles.badge}>
                                {copy.system.fields.customized}
                              </span>
                            ) : null}
                          </div>
                          {copy.system.items[item.key]?.hint ? (
                            <p className={catalogStyles.rowHint}>
                              {copy.system.items[item.key].hint}
                            </p>
                          ) : null}
                        </div>
                        {item.essential ? (
                          <span
                            className={`${catalogStyles.chip} ${catalogStyles.chipOn}`}
                            title={copy.system.fields.essentialHint}
                          >
                            {copy.system.fields.essential}
                          </span>
                        ) : (
                          <Switch
                            checked={active}
                            onChange={(value) => toggleEnabled(item.key, value)}
                            label={active ? copy.catalog.masterOn : copy.catalog.masterOff}
                          />
                        )}
                        <div className={catalogStyles.rowActions}>
                          <BtnIcon
                            icon="mdi:pencil-outline"
                            title={copy.catalog.edit}
                            onClick={() => openEdit(item.key)}
                          />
                        </div>
                      </article>
                    );
                  })}
              </div>
            </section>
          ))}
        </div>
      </SettingsSection>

      {draft && def
        ? createPortal(
            <div className={layout.overlay} onClick={close} role="presentation">
              <div
                className={layout.shell}
                style={{
                  maxWidth: "min(920px, 100%)",
                }}
                onClick={(event) => event.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby="system-notification-form-title"
              >
                <div className={layout.accentBar} aria-hidden />
                <header className={layout.header}>
                  <div className={layout.headerMain}>
                    <div className={layout.headerIconWrap} aria-hidden>
                      <Icon icon="mdi:email-edit-outline" />
                    </div>
                    <div className={layout.headerText}>
                      <p className={layout.eyebrow}>{editorCopy.eyebrow}</p>
                      <h2 className={layout.title} id="system-notification-form-title">
                        {copy.system.items[def.key]?.label || def.key}
                      </h2>
                      <p className={layout.subtitle}>
                        {copy.system.items[def.key]?.hint || def.recipients}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={layout.closeBtn}
                    onClick={close}
                    aria-label={copy.variables.close}
                    disabled={saving}
                  >
                    <CloseIcon />
                  </button>
                </header>

                <div className={layout.body}>
                  <nav className={layout.nav} aria-label={editorCopy.sectionsAria}>
                    <UiKitSlidingIndicator variant="none" className={layout.navIndicator} />
                    {sections.map((section) => (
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
                      </button>
                    ))}
                  </nav>
                  <div className={layout.content}>{renderSectionContent()}</div>
                </div>

                <footer className={layout.footer}>
                  <span className={layout.footerHint}>
                    {copy.system.items[def.key]?.recipients || def.recipients}
                  </span>
                  <div className={layout.footerActions}>
                    <button
                      type="button"
                      className={layout.ghostBtn}
                      onClick={close}
                      disabled={saving}
                    >
                      {copy.templates.cancel}
                    </button>
                    <button
                      type="button"
                      className={layout.primaryBtn}
                      onClick={saveDraft}
                      disabled={saving}
                    >
                      {saving ? (
                        <Icon icon="mdi:loading" className={layout.spinning} />
                      ) : (
                        <Icon icon="mdi:content-save-outline" />
                      )}
                      {copy.templates.save}
                    </button>
                  </div>
                </footer>
              </div>
            </div>,
            document.getElementById("modal-root") || document.body,
          )
        : null}
    </div>
  );
}
