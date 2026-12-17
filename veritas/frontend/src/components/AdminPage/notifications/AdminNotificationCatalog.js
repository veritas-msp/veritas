import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-toastify";
import { BtnIcon, Switch } from "../AdminUi";
import SettingsSection from "../platform/AdminGeneralSettingsSection";
import NotificationEventFormModal from "./NotificationEventFormModal";
import { getLocalizedNotificationSources, getNotificationEventCopy } from "./notificationEventI18n";
import NotificationVariablesModal from "./NotificationVariablesModal";
import styles from "./AdminNotificationCatalog.module.css";
import { fetchClientsList } from "../../../api/clients/clients";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import {
  fetchTicketAutomationConfig,
  getTicketAutomationConfig,
  saveTicketAutomationConfig,
} from "../../../utils/tickets/ticketAutomationStorage";
import { getAdminNotificationCenterCopy, interpolate } from "./adminNotificationCenterI18n";
import {
  buildDefaultNotificationEvent,
  getElementOption,
  getSourceOption,
  isDispatchWiredEvent,
  isSoonElementKey,
  normalizeNotificationEventChannels,
  parseEmailTags,
} from "./notificationEventConstants";

function newEventId() {
  return `notif-event-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

// La cloche se règle dans Administration › Notifications › Centre de notifications :
// une règle ne porte que des envois e-mail ou vers une intégration.
const RULE_CHANNELS = ["mail", "webhook"];

// Accepte une règle ({ channels, channel }) ou directement la liste de ses canaux.
function stripInAppChannels(ruleOrChannels = []) {
  return normalizeNotificationEventChannels(ruleOrChannels).filter((key) =>
    RULE_CHANNELS.includes(key),
  );
}

async function persistNotificationSettings(nextSettings) {
  const current = getTicketAutomationConfig();
  return saveTicketAutomationConfig({
    ...current,
    notificationSettings: nextSettings,
  });
}

export default function AdminNotificationCatalog() {
  const locale = useAppLocale();
  const copy = useMemo(() => getAdminNotificationCenterCopy(locale), [locale]);
  const [settings, setSettings] = useState(() => getTicketAutomationConfig()?.notificationSettings);
  const [clients, setClients] = useState([]);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState(null);
  const [modalMode, setModalMode] = useState("create");
  const [saving, setSaving] = useState(false);
  const [variablesOpen, setVariablesOpen] = useState(false);
  const editorRef = useRef(null);
  useEffect(() => {
    fetchTicketAutomationConfig().then((config) => {
      setSettings(config?.notificationSettings);
    });
    fetchClientsList()
      .then((rows) => setClients(Array.isArray(rows) ? rows : []))
      .catch(() => setClients([]));
  }, []);
  const events = Array.isArray(settings?.notificationEvents) ? settings.notificationEvents : [];
  const templates = Array.isArray(settings?.templates) ? settings.templates : [];
  const webhooks = Array.isArray(settings?.webhooks) ? settings.webhooks : [];
  const sourceOptions = useMemo(
    () => getLocalizedNotificationSources(getNotificationEventCopy(locale)),
    [locale],
  );
  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return sourceOptions
      .map((source) => {
        const elements = source.elements.filter((element) => {
          // Un événement que Veritas n'émet jamais n'a rien à faire ici : sa règle ne partirait pas.
          if (!isDispatchWiredEvent(source.key, element.key)) return false;
          if (!needle) return true;
          return `${source.label} ${element.label} ${source.key} ${element.key}`
            .toLowerCase()
            .includes(needle);
        });
        return {
          ...source,
          elements,
        };
      })
      .filter((source) => source.elements.length > 0);
  }, [query, sourceOptions]);
  const describeRow = (source, element) => {
    const matching = events.filter(
      (item) => item.source === source.key && item.element === element.key,
    );
    const globalRule = matching.find((item) => item.scopeType !== "enterprise") || null;
    const overrides = matching.filter((item) => item.scopeType === "enterprise");
    const ruleChannels = globalRule ? stripInAppChannels(globalRule) : [];
    const mailOn = Boolean(globalRule?.enabled !== false && ruleChannels.includes("mail"));
    const webhookOn = Boolean(globalRule?.enabled !== false && ruleChannels.includes("webhook"));
    const active = mailOn || webhookOn;
    return {
      globalRule,
      overrides,
      mailOn,
      webhookOn,
      active,
    };
  };
  const openEditor = (source, element, existingRule = null, mode = "edit") => {
    const base = existingRule || {
      ...buildDefaultNotificationEvent(),
      id: newEventId(),
      source: source.key,
      element: element.key,
      channels: ["mail"],
      channel: "mail",
      enabled: true,
    };
    setModalMode(existingRule ? mode : "create");
    const channels = stripInAppChannels(base);
    setDraft({
      ...base,
      channels: channels.length ? channels : ["mail"],
    });
  };
  const closeEditor = () => {
    if (saving) return;
    setDraft(null);
    setVariablesOpen(false);
  };
  const saveEditor = async () => {
    if (!draft) return;
    const source = getSourceOption(draft.source);
    const element = getElementOption(source.key, draft.element);
    const ruleChannels = stripInAppChannels(normalizeNotificationEventChannels(draft));
    const requiresWebhook = ruleChannels.includes("webhook");
    const requiresEmail = ruleChannels.includes("mail");
    if (requiresWebhook && !String(draft.webhookId || "").trim()) {
      toast.error("Sélectionnez un connecteur.");
      return;
    }
    if (requiresEmail && parseEmailTags(draft.emailTo).length === 0) {
      toast.error("Indiquez au moins un destinataire email.");
      return;
    }
    if (draft.scopeType === "enterprise" && !String(draft.enterpriseId || "").trim()) {
      toast.error("Sélectionnez une entreprise.");
      return;
    }
    if (draft.useTemplate && !String(draft.templateId || "").trim()) {
      toast.error("Sélectionnez un template.");
      return;
    }
    const customMessage = (() => {
      if (draft.useTemplate === true) return "";
      // Si l'éditeur n'est pas monté (autre onglet), garder le draft.
      // S'il est monté mais vide alors que le draft a du contenu, ne pas écraser.
      if (!editorRef.current) return String(draft.customMessage || "");
      const fromEditor = String(editorRef.current.innerHTML || "").replace(
        /\soutline:\s*[^;"']+;?/gi,
        "",
      );
      if (!fromEditor.trim() && String(draft.customMessage || "").trim()) {
        return String(draft.customMessage || "");
      }
      return fromEditor;
    })();
    const payload = {
      id: draft.id || newEventId(),
      source: source.key,
      element: element.key,
      scopeType: draft.scopeType === "enterprise" ? "enterprise" : "all",
      enterpriseId: draft.scopeType === "enterprise" ? String(draft.enterpriseId || "").trim() : "",
      daysBefore: isSoonElementKey(element.key) ? Number(draft.daysBefore || 30) : 30,
      channels: ruleChannels,
      channel: ruleChannels[0] || "",
      webhookId: requiresWebhook ? String(draft.webhookId || "").trim() : "",
      emailTo: requiresEmail ? String(draft.emailTo || "").trim() : "",
      emailCc: requiresEmail ? String(draft.emailCc || "").trim() : "",
      emailSubject: requiresEmail ? String(draft.emailSubject || "").trim() : "",
      useTemplate: draft.useTemplate === true,
      templateId: draft.useTemplate === true ? String(draft.templateId || "").trim() : "",
      customMessage,
      teamsThemeColor: String(draft.teamsThemeColor || "#13BA8E"),
      enabled: draft.enabled !== false && ruleChannels.length > 0,
    };
    setSaving(true);
    try {
      const currentEvents = Array.isArray(settings?.notificationEvents)
        ? settings.notificationEvents
        : [];
      let nextEvents = currentEvents;
      if (ruleChannels.length > 0) {
        const exists = currentEvents.some((item) => String(item.id) === String(payload.id));
        nextEvents = exists
          ? currentEvents.map((item) => (String(item.id) === String(payload.id) ? payload : item))
          : [...currentEvents, payload];
      } else {
        nextEvents = currentEvents.filter((item) => String(item.id) !== String(payload.id));
      }
      const nextSettings = {
        ...settings,
        notificationEvents: nextEvents,
      };
      setSettings(nextSettings);
      await persistNotificationSettings(nextSettings);
      toast.success(copy.catalog.toast.saved);
      closeEditor();
    } catch (error) {
      toast.error(error?.message || copy.catalog.toast.error);
    } finally {
      setSaving(false);
    }
  };
  const deleteRule = async (ruleId) => {
    const nextEvents = events.filter((item) => String(item.id) !== String(ruleId));
    const nextSettings = {
      ...settings,
      notificationEvents: nextEvents,
    };
    const previous = settings;
    setSettings(nextSettings);
    try {
      await persistNotificationSettings(nextSettings);
      toast.success(copy.catalog.toast.deleted);
    } catch (error) {
      setSettings(previous);
      toast.error(error?.message || copy.catalog.toast.error);
    }
  };
  const toggleRow = async (source, element, enabled) => {
    const state = describeRow(source, element);
    if (enabled && !state.globalRule) {
      openEditor(source, element, null);
      return;
    }
    const nextEvents = events.map((item) =>
      item.source === source.key && item.element === element.key && item.scopeType !== "enterprise"
        ? {
            ...item,
            enabled,
          }
        : item,
    );
    const nextSettings = {
      ...settings,
      notificationEvents: nextEvents,
    };
    const previous = settings;
    setSettings(nextSettings);
    try {
      await persistNotificationSettings(nextSettings);
      toast.success(copy.catalog.toast.toggled);
    } catch (error) {
      setSettings(previous);
      toast.error(error?.message || copy.catalog.toast.error);
    }
  };
  return (
    <div className={styles.layout}>
      <SettingsSection
        title={copy.catalog.title}
        description={copy.catalog.description}
        icon="mdi:tune-variant"
      >
        <div className={styles.searchRow}>
          <input
            className={styles.search}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={copy.catalog.searchPlaceholder}
          />
        </div>
        {groups.length === 0 ? (
          <p className={styles.empty}>
            {interpolate(copy.catalog.emptySearch, {
              query,
            })}
          </p>
        ) : (
          <div className={styles.groups}>
            {groups.map((source) => (
              <section key={source.key} className={styles.group}>
                <header className={styles.groupHeader}>
                  <h3 className={styles.groupTitle}>{source.label}</h3>
                </header>
                <div className={styles.rows}>
                  {source.elements.map((element) => {
                    const state = describeRow(source, element);
                    return (
                      <div key={`${source.key}.${element.key}`}>
                        <article className={`${styles.row} ${state.active ? "" : styles.rowOff}`}>
                          <div className={styles.rowMain}>
                            <p className={styles.rowTitle}>{element.label}</p>
                            <div className={styles.rowMeta}>
                              {RULE_CHANNELS.map((channel) => {
                                const on = channel === "mail" ? state.mailOn : state.webhookOn;
                                return (
                                  <span
                                    key={channel}
                                    className={`${styles.chip} ${on ? styles.chipOn : ""}`}
                                    title={copy.catalog.channelHints[channel]}
                                  >
                                    {copy.catalog.channels[channel]}
                                  </span>
                                );
                              })}
                              {!state.globalRule ? (
                                <span className={styles.badge}>{copy.catalog.noRule}</span>
                              ) : null}
                              {state.overrides.length > 0 ? (
                                <span className={styles.badge}>
                                  {interpolate(copy.catalog.overrideCount, {
                                    count: state.overrides.length,
                                  })}
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <Switch
                            checked={state.active}
                            onChange={(value) => toggleRow(source, element, value)}
                            label={state.active ? copy.catalog.masterOn : copy.catalog.masterOff}
                          />
                          <div className={styles.rowActions}>
                            <BtnIcon
                              icon="mdi:pencil-outline"
                              title={copy.catalog.edit}
                              onClick={() => openEditor(source, element, state.globalRule)}
                            />
                            <BtnIcon
                              icon="mdi:office-building-plus-outline"
                              title={copy.catalog.addOverride}
                              onClick={() =>
                                openEditor(
                                  source,
                                  element,
                                  {
                                    ...buildDefaultNotificationEvent(),
                                    id: newEventId(),
                                    source: source.key,
                                    element: element.key,
                                    scopeType: "enterprise",
                                    channels: ["mail"],
                                    channel: "mail",
                                  },
                                  "create",
                                )
                              }
                            />
                          </div>
                        </article>
                        {state.overrides.map((override) => {
                          const company = clients.find(
                            (client) => String(client?.id) === String(override.enterpriseId),
                          );
                          return (
                            <article
                              key={override.id}
                              className={`${styles.row} ${styles.overrideRow} ${override.enabled === false ? styles.rowOff : ""}`}
                            >
                              <div className={styles.rowMain}>
                                <p className={styles.rowTitle}>
                                  {company?.name || override.enterpriseId || "Entreprise"}
                                </p>
                                <div className={styles.rowMeta}>
                                  {normalizeNotificationEventChannels(override).map((channel) => (
                                    <span
                                      key={channel}
                                      className={`${styles.chip} ${styles.chipOn}`}
                                    >
                                      {copy.catalog.channels[channel] || channel}
                                    </span>
                                  ))}
                                </div>
                              </div>
                              <div />
                              <div className={styles.rowActions}>
                                <BtnIcon
                                  icon="mdi:pencil-outline"
                                  title={copy.catalog.edit}
                                  onClick={() => openEditor(source, element, override)}
                                />
                                <BtnIcon
                                  icon="mdi:delete-outline"
                                  title={copy.templates.delete}
                                  onClick={() => deleteRule(override.id)}
                                />
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </SettingsSection>

      <NotificationEventFormModal
        open={Boolean(draft)}
        mode={modalMode}
        draft={draft}
        setDraft={setDraft}
        saving={saving}
        availableClients={clients}
        webhooks={webhooks}
        notificationTemplates={templates}
        availableChannels={RULE_CHANNELS}
        formCopy={copy.form}
        editorRef={editorRef}
        onClose={closeEditor}
        onSave={saveEditor}
        onOpenVariables={() => setVariablesOpen(true)}
      />
      <NotificationVariablesModal
        open={variablesOpen}
        source={draft?.source}
        element={draft?.element}
        title={copy.variables.title}
        intro={copy.variables.intro}
        closeLabel={copy.variables.close}
        onClose={() => setVariablesOpen(false)}
        onInsert={(token) => {
          if (!editorRef.current) return;
          editorRef.current.focus();
          document.execCommand("insertText", false, token);
          setDraft((prev) =>
            prev
              ? {
                  ...prev,
                  customMessage: String(editorRef.current?.innerHTML || ""),
                }
              : prev,
          );
          setVariablesOpen(false);
        }}
      />
    </div>
  );
}
