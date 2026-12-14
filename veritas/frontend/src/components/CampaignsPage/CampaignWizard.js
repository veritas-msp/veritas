import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { createClientCampaign, updateCampaign } from "../../api/campaigns";
import { fetchClientsList } from "../../api/clients/clients";
import {
  getClientOffice365Credentials,
  unwrapOffice365CredentialsList,
} from "../../api/integrations/clientOffice365";
import { useAppFormatters, useAppLocale } from "../../hooks/useAppGeneralSettings";
import { toDateInputValue, todayDateInputValue } from "../../utils/dateInputValue";
import { showSuccess } from "../../utils/toast";
import {
  formatMicrosoftTenantSummary,
  normalizeMicrosoftTenantCredentials,
} from "../EnterprisesPage/solutions/microsoftTenantSolutionUtils";
import {
  UiKitAlert,
  UiKitButton,
  UiKitField,
  UiKitInput,
  UiKitTextarea,
  uiKitFormsStyles as formStyles,
} from "../UiKit";
import { campaignErrorMessage, getCampaignCopy, interpolate } from "./campaignI18n";
import {
  ALLOWED_METHOD_CHOICES,
  ENFORCEMENT_ICONS,
  ENFORCEMENT_MODES,
  METHOD_META,
  STRENGTHS,
} from "./campaignModel";
import { getCampaignWizardCopy } from "./campaignWizardI18n";
import styles from "./CampaignWizard.module.css";
import UiKitSlidingIndicator from "../UiKit/components/UiKitSlidingIndicator";

const cx = (...parts) => parts.filter(Boolean).join(" ");

export const WIZARD_STEPS = ["general", "calendar", "strategy", "scope", "summary"];
const STEP_ICONS = {
  general: "mdi:domain",
  calendar: "mdi:calendar-range",
  strategy: "mdi:shield-lock-outline",
  scope: "mdi:account-group-outline",
  summary: "mdi:clipboard-check-outline",
};
const DEFAULT_LENGTH_DAYS = 42;
const EMAIL_PATTERN = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
const PHISHING_RESISTANT_METHODS = ["fido2", "windowsHello"];
const PASSWORDLESS_METHODS = ["authenticator", "fido2", "windowsHello"];
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function addDays(dateText, days) {
  const base = dateText ? new Date(`${dateText}T12:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) return "";
  base.setDate(base.getDate() + days);
  return toDateInputValue(base);
}

function daysBetween(start, end) {
  const a = new Date(`${start}T12:00:00`).getTime();
  const b = new Date(`${end}T12:00:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

function clientLabel(client) {
  if (!client) return "";
  return client.name || client.nom || `#${client.id}`;
}

export function defaultCampaignConfig() {
  return {
    objectives: { usersRate: 95, adminsRate: 100, phishingResistantAdmins: false },
    scope: { includeGuests: false, includeUnlicensed: false, excludeServiceAccounts: true },
    enforcement: {
      mode: "undecided",
      strength: "mfa",
      blockLegacyAuth: true,
      registrationCampaign: true,
      gracePeriodDays: 14,
      notes: "",
    },
    methods: {
      allowed: ["authenticator", "fido2", "windowsHello", "softwareOath"],
      preferred: "authenticator",
      notes: "",
    },
    communication: { contactName: "", contactEmail: "", supportInfo: "" },
  };
}

function configFromCampaign(campaign) {
  const base = defaultCampaignConfig();
  const config = campaign?.config || {};
  const scope = config.scope || {};
  return {
    objectives: { ...base.objectives, ...(config.objectives || {}) },
    scope: {
      includeGuests: Boolean(scope.includeGuests ?? base.scope.includeGuests),
      includeUnlicensed: Boolean(scope.includeUnlicensed ?? base.scope.includeUnlicensed),
      excludeServiceAccounts: Boolean(
        scope.excludeServiceAccounts ?? base.scope.excludeServiceAccounts,
      ),
    },
    enforcement: { ...base.enforcement, ...(config.enforcement || {}) },
    methods: {
      ...base.methods,
      ...(config.methods || {}),
      allowed: Array.isArray(config.methods?.allowed)
        ? config.methods.allowed.filter((m) => ALLOWED_METHOD_CHOICES.includes(m))
        : base.methods.allowed,
    },
    communication: { ...base.communication, ...(config.communication || {}) },
  };
}

function buildInitialForm({ campaign, lockedClient, initialClientId, clients }) {
  if (campaign) {
    return {
      clientId: campaign.client_id != null ? String(campaign.client_id) : "",
      clientName: campaign.client_name || "",
      credentialId:
        campaign.azure_credential_id != null ? String(campaign.azure_credential_id) : "",
      tenantId: campaign.tenant_id || "",
      name: campaign.name || "",
      nameTouched: true,
      description: campaign.description || "",
      start_date: toDateInputValue(campaign.start_date),
      end_date: toDateInputValue(campaign.end_date),
      config: configFromCampaign(campaign),
    };
  }
  const start = todayDateInputValue();
  const preset =
    lockedClient ||
    (initialClientId
      ? (clients || []).find((c) => String(c.id) === String(initialClientId)) || {
          id: initialClientId,
        }
      : null);
  return {
    clientId: preset?.id != null ? String(preset.id) : "",
    clientName: preset ? clientLabel(preset) : "",
    credentialId: "",
    tenantId: "",
    name: "",
    nameTouched: false,
    description: "",
    start_date: start,
    end_date: addDays(start, DEFAULT_LENGTH_DAYS),
    config: defaultCampaignConfig(),
  };
}

function rateError(value) {
  const n = Number(value);
  return !Number.isFinite(n) || n < 1 || n > 100;
}

/** Erreurs bloquantes d'une étape : { champ: message } (objet vide = étape valide). */
export function validateWizardStep(step, form, { copy, tenantLocked = false } = {}) {
  const errors = {};
  const { config } = form;
  if (step === "general") {
    if (!form.clientId) errors.client = copy.general.client;
    if (!tenantLocked && (!form.credentialId || !form.tenantId))
      errors.tenant = copy.general.tenant;
    if (!String(form.name || "").trim()) errors.name = copy.general.name;
  }
  if (step === "calendar") {
    if (!form.start_date) errors.start = copy.calendar.start;
    if (!form.end_date) errors.end = copy.calendar.end;
    else if (form.start_date && form.end_date < form.start_date) {
      errors.end = copy.calendar.endBeforeStart;
    }
    if (rateError(config.objectives.usersRate)) errors.usersRate = copy.calendar.rateInvalid;
    if (rateError(config.objectives.adminsRate)) errors.adminsRate = copy.calendar.rateInvalid;
  }
  if (step === "strategy") {
    const allowed = config.methods.allowed || [];
    if (!allowed.length) errors.methods = copy.strategy.methodsRequired;
    else if (
      config.enforcement.strength === "phishingResistant" &&
      !allowed.some((m) => PHISHING_RESISTANT_METHODS.includes(m))
    ) {
      errors.methods = copy.strategy.phishingResistantMissing;
    } else if (
      config.enforcement.strength === "passwordless" &&
      !allowed.some((m) => PASSWORDLESS_METHODS.includes(m))
    ) {
      errors.methods = copy.strategy.passwordlessMissing;
    }
    const grace = Number(config.enforcement.gracePeriodDays);
    if (!Number.isFinite(grace) || grace < 0 || grace > 90) {
      errors.grace = copy.strategy.gracePeriodInvalid;
    }
  }
  if (step === "scope") {
    const email = String(config.communication.contactEmail || "").trim();
    if (email && !EMAIL_PATTERN.test(email)) errors.contactEmail = copy.scope.contactEmailInvalid;
  }
  return errors;
}

function payloadConfig(config) {
  return {
    objectives: {
      usersRate: Math.round(Number(config.objectives.usersRate)),
      adminsRate: Math.round(Number(config.objectives.adminsRate)),
      phishingResistantAdmins: Boolean(config.objectives.phishingResistantAdmins),
    },
    // Les exclusions nominatives se gèrent dans l'onglet Comptes : jamais envoyées ici.
    scope: {
      includeGuests: Boolean(config.scope.includeGuests),
      includeUnlicensed: Boolean(config.scope.includeUnlicensed),
      excludeServiceAccounts: Boolean(config.scope.excludeServiceAccounts),
    },
    enforcement: {
      ...config.enforcement,
      gracePeriodDays: Math.round(Number(config.enforcement.gracePeriodDays) || 0),
    },
    methods: {
      allowed: config.methods.allowed,
      preferred: config.methods.allowed.includes(config.methods.preferred)
        ? config.methods.preferred
        : config.methods.allowed[0],
      notes: config.methods.notes || "",
    },
    communication: {
      contactName: String(config.communication.contactName || "").trim(),
      contactEmail: String(config.communication.contactEmail || "").trim(),
      supportInfo: String(config.communication.supportInfo || "").trim(),
    },
  };
}

// ---------------------------------------------------------------------------
// Petits composants de formulaire
// ---------------------------------------------------------------------------

function Toggle({ id, checked, onChange, label, hint, disabled = false }) {
  return (
    <label className={cx(styles.toggle, disabled && styles.toggleDisabled)} htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className={styles.toggleInput}
        checked={Boolean(checked)}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className={styles.toggleTrack} aria-hidden>
        <span className={styles.toggleThumb} />
      </span>
      <span className={styles.toggleText}>
        <span className={styles.toggleLabel}>{label}</span>
        {hint ? <span className={styles.toggleHint}>{hint}</span> : null}
      </span>
    </label>
  );
}

function RateField({ id, label, hint, value, onChange, error }) {
  return (
    <div className={styles.rateField}>
      <div className={styles.rateHead}>
        <label htmlFor={id} className={formStyles.fieldLabel}>
          {label}
        </label>
        <span className={styles.rateInputWrap}>
          <input
            id={id}
            type="number"
            min={1}
            max={100}
            step={1}
            className={cx(formStyles.input, formStyles.inputM, styles.rateInput)}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            aria-invalid={error ? true : undefined}
          />
          <span className={styles.rateUnit}>%</span>
        </span>
      </div>
      <input
        type="range"
        min={50}
        max={100}
        step={1}
        className={styles.rateSlider}
        value={Math.min(100, Math.max(50, Number(value) || 50))}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
      />
      {error ? <p className={formStyles.fieldError}>{error}</p> : null}
      {hint && !error ? <p className={formStyles.fieldHint}>{hint}</p> : null}
    </div>
  );
}

function ClientPicker({ clients, loading, value, valueLabel, onSelect, copy, disabled }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    const list = (clients || []).filter((client) => {
      if (!needle) return true;
      return clientLabel(client)
        .toLowerCase()
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .includes(needle);
    });
    return list.slice(0, 8);
  }, [clients, query]);

  if (value && !open) {
    return (
      <div className={styles.pickedClient}>
        <span className={styles.pickedIcon} aria-hidden>
          <Icon icon="mdi:domain" />
        </span>
        <strong>{valueLabel}</strong>
        {!disabled ? (
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => {
              setQuery("");
              setActive(0);
              setOpen(true);
            }}
          >
            {copy.general.clientChange}
          </button>
        ) : null}
      </div>
    );
  }

  const choose = (client) => {
    if (!client) return;
    onSelect(client);
    setOpen(false);
    setQuery("");
  };

  return (
    <div className={styles.combo}>
      <div className={formStyles.iconField}>
        <span className={formStyles.iconFieldLead} aria-hidden>
          <Icon icon="mdi:magnify" />
        </span>
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={copy.general.client}
          className={formStyles.input}
          placeholder={loading ? copy.general.clientLoading : copy.general.clientPlaceholder}
          value={query}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((index) => Math.min(matches.length - 1, index + 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((index) => Math.max(0, index - 1));
            } else if (event.key === "Enter") {
              event.preventDefault();
              choose(matches[active]);
            } else if (event.key === "Escape" && value) {
              event.stopPropagation();
              setOpen(false);
            }
          }}
        />
      </div>
      {open ? (
        <ul id={listId} role="listbox" className={styles.comboList}>
          {loading && !clients?.length ? (
            <li className={styles.comboEmpty}>{copy.general.clientLoading}</li>
          ) : matches.length ? (
            matches.map((client, index) => (
              <li
                key={client.id}
                role="option"
                aria-selected={index === active}
                className={cx(styles.comboOption, index === active && styles.comboOptionActive)}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(client)}
              >
                <Icon icon="mdi:domain" aria-hidden />
                {clientLabel(client)}
              </li>
            ))
          ) : (
            <li className={styles.comboEmpty}>{copy.general.clientEmpty}</li>
          )}
        </ul>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Étapes
// ---------------------------------------------------------------------------

function GeneralStep({ form, patch, copy, clientsState, tenantsState, locked, tenantLocked }) {
  const idPrefix = useId();
  return (
    <div className={styles.stepBody}>
      <UiKitField label={copy.general.client} required>
        <ClientPicker
          clients={clientsState.list}
          loading={clientsState.loading}
          value={form.clientId}
          valueLabel={form.clientName}
          disabled={locked}
          copy={copy}
          onSelect={(client) =>
            patch({
              clientId: String(client.id),
              clientName: clientLabel(client),
              credentialId: "",
              tenantId: "",
            })
          }
        />
      </UiKitField>

      <div className={formStyles.formField}>
        <span className={formStyles.fieldLabel}>{copy.general.tenant}</span>
        {!form.clientId ? (
          <p className={formStyles.fieldHint}>{copy.general.pickClientFirst}</p>
        ) : tenantsState.status === "loading" ? (
          <p className={styles.inlineNote}>
            <Icon icon="mdi:loading" className={styles.spin} aria-hidden />
            {copy.general.tenantLoading}
          </p>
        ) : tenantsState.status === "error" ? (
          <UiKitAlert tone="danger">{copy.general.tenantError}</UiKitAlert>
        ) : tenantsState.list.length === 0 && !tenantLocked ? (
          <UiKitAlert tone="warn">{copy.general.tenantNone}</UiKitAlert>
        ) : (
          <div className={styles.tenantList} role="radiogroup" aria-label={copy.general.tenant}>
            {(tenantsState.list.length
              ? tenantsState.list
              : [{ id: form.credentialId, tenantId: form.tenantId }]
            ).map((tenant) => {
              const summary = formatMicrosoftTenantSummary(tenant);
              const selected =
                String(tenant.id || "") === String(form.credentialId || "") ||
                (!form.credentialId && tenant.tenantId === form.tenantId);
              return (
                <button
                  key={tenant.id || tenant.tenantId}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={tenantLocked}
                  className={cx(styles.tenantCard, selected && styles.tenantCardSelected)}
                  onClick={() =>
                    patch({ credentialId: String(tenant.id || ""), tenantId: tenant.tenantId })
                  }
                >
                  <span className={styles.tenantIcon} aria-hidden>
                    <Icon icon="mdi:microsoft" />
                  </span>
                  <span className={styles.tenantText}>
                    <strong>{summary.label || copy.general.tenantFallback}</strong>
                    <span className={styles.mono}>{summary.tenantId || "—"}</span>
                  </span>
                  {selected ? (
                    <Icon icon="mdi:check-circle" className={styles.tenantCheck} aria-hidden />
                  ) : null}
                </button>
              );
            })}
            {tenantLocked ? (
              <p className={formStyles.fieldHint}>{copy.general.tenantLocked}</p>
            ) : null}
          </div>
        )}
      </div>

      <UiKitField label={copy.general.name} required htmlFor={`${idPrefix}-name`}>
        <UiKitInput
          id={`${idPrefix}-name`}
          value={form.name}
          maxLength={255}
          onChange={(event) => patch({ name: event.target.value, nameTouched: true })}
        />
      </UiKitField>

      <UiKitField
        label={copy.general.description}
        hint={copy.general.descriptionHint}
        htmlFor={`${idPrefix}-description`}
      >
        <UiKitTextarea
          id={`${idPrefix}-description`}
          value={form.description}
          rows={3}
          maxLength={4000}
          placeholder={copy.general.descriptionPlaceholder}
          onChange={(event) => patch({ description: event.target.value })}
        />
      </UiKitField>
    </div>
  );
}

function CalendarStep({ form, patch, patchConfig, copy, errors }) {
  const idPrefix = useId();
  const objectives = form.config.objectives;
  const length =
    form.start_date && form.end_date ? daysBetween(form.start_date, form.end_date) : null;
  return (
    <div className={styles.stepBody}>
      <div className={styles.row2}>
        <UiKitField label={copy.calendar.start} required htmlFor={`${idPrefix}-start`}>
          <UiKitInput
            id={`${idPrefix}-start`}
            type="date"
            value={form.start_date}
            onChange={(event) => patch({ start_date: event.target.value })}
          />
        </UiKitField>
        <UiKitField
          label={copy.calendar.end}
          required
          htmlFor={`${idPrefix}-end`}
          error={errors.end && errors.end !== copy.calendar.end ? errors.end : null}
        >
          <UiKitInput
            id={`${idPrefix}-end`}
            type="date"
            min={form.start_date || undefined}
            value={form.end_date}
            onChange={(event) => patch({ end_date: event.target.value })}
          />
        </UiKitField>
      </div>
      {length != null && length >= 0 ? (
        <p className={cx(styles.inlineNote, length < 14 && styles.inlineNoteWarn)}>
          <Icon icon={length < 14 ? "mdi:alert-outline" : "mdi:calendar-clock"} aria-hidden />
          {interpolate(copy.calendar.duration, { weeks: Math.max(1, Math.round(length / 7)) })}
          {length < 14 ? ` — ${copy.calendar.durationShort}` : null}
        </p>
      ) : null}

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{copy.calendar.objectivesTitle}</legend>
        <p className={styles.fieldsetHint}>{copy.calendar.objectivesHint}</p>
        <div className={styles.row2}>
          <RateField
            id={`${idPrefix}-users`}
            label={copy.calendar.usersRate}
            hint={copy.calendar.usersRateHint}
            value={objectives.usersRate}
            error={errors.usersRate}
            onChange={(value) => patchConfig("objectives", { usersRate: value })}
          />
          <RateField
            id={`${idPrefix}-admins`}
            label={copy.calendar.adminsRate}
            hint={copy.calendar.adminsRateHint}
            value={objectives.adminsRate}
            error={errors.adminsRate}
            onChange={(value) => patchConfig("objectives", { adminsRate: value })}
          />
        </div>
        <Toggle
          id={`${idPrefix}-pr-admins`}
          checked={objectives.phishingResistantAdmins}
          label={copy.calendar.phishingResistantAdmins}
          hint={copy.calendar.phishingResistantAdminsHint}
          onChange={(checked) => patchConfig("objectives", { phishingResistantAdmins: checked })}
        />
      </fieldset>
    </div>
  );
}

function StrategyStep({ form, patchConfig, copy, campaignCopy, errors }) {
  const idPrefix = useId();
  const { enforcement, methods } = form.config;
  const toggleMethod = (method) => {
    const allowed = methods.allowed.includes(method)
      ? methods.allowed.filter((m) => m !== method)
      : ALLOWED_METHOD_CHOICES.filter((m) => m === method || methods.allowed.includes(m));
    const preferred = allowed.includes(methods.preferred) ? methods.preferred : allowed[0] || "";
    patchConfig("methods", { allowed, preferred });
  };
  return (
    <div className={styles.stepBody}>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{copy.strategy.modeTitle}</legend>
        <p className={styles.fieldsetHint}>{copy.strategy.modeHint}</p>
        <div className={styles.modeGrid} role="radiogroup" aria-label={copy.strategy.modeTitle}>
          {ENFORCEMENT_MODES.map((mode) => {
            const selected = enforcement.mode === mode;
            const meta = campaignCopy.enforcementModes[mode];
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={selected}
                className={cx(styles.modeCard, selected && styles.modeCardSelected)}
                onClick={() => patchConfig("enforcement", { mode })}
              >
                <span className={styles.modeHead}>
                  <span className={styles.modeIcon} aria-hidden>
                    <Icon icon={ENFORCEMENT_ICONS[mode]} />
                  </span>
                  <strong>{meta.label}</strong>
                  {mode === "conditionalAccess" ? (
                    <span className={styles.tag}>{copy.strategy.recommended}</span>
                  ) : null}
                </span>
                <span className={styles.modeText}>{meta.text}</span>
              </button>
            );
          })}
        </div>
        {enforcement.mode === "securityDefaults" ? (
          <UiKitAlert tone="warn">{copy.strategy.securityDefaultsWarning}</UiKitAlert>
        ) : null}
        {enforcement.mode === "perUser" ? (
          <UiKitAlert tone="warn">{copy.strategy.perUserWarning}</UiKitAlert>
        ) : null}
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{copy.strategy.strengthTitle}</legend>
        <div
          className={styles.segmented}
          role="radiogroup"
          aria-label={copy.strategy.strengthTitle}
        >
          {STRENGTHS.map((strength) => (
            <button
              key={strength}
              type="button"
              role="radio"
              aria-checked={enforcement.strength === strength}
              className={cx(
                styles.segment,
                enforcement.strength === strength && styles.segmentSelected,
              )}
              onClick={() => patchConfig("enforcement", { strength })}
            >
              {campaignCopy.strengths[strength]}
            </button>
          ))}
        </div>
        <p className={styles.fieldsetHint}>{copy.strategy.strengthHints[enforcement.strength]}</p>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{copy.strategy.methodsTitle}</legend>
        <p className={styles.fieldsetHint}>{copy.strategy.methodsHint}</p>
        <div className={styles.methodGrid}>
          {ALLOWED_METHOD_CHOICES.map((method) => {
            const checked = methods.allowed.includes(method);
            const level = METHOD_META[method]?.level;
            return (
              <label
                key={method}
                className={cx(styles.methodCard, checked && styles.methodCardChecked)}
              >
                <input
                  type="checkbox"
                  className={styles.methodCheckbox}
                  checked={checked}
                  onChange={() => toggleMethod(method)}
                />
                <span className={styles.methodIcon} aria-hidden>
                  <Icon icon={METHOD_META[method]?.icon || "mdi:shield-outline"} />
                </span>
                <span className={styles.methodLabel}>{campaignCopy.methods[method]}</span>
                {level ? (
                  <span className={cx(styles.levelTag, styles[`levelTag_${level}`])}>
                    {copy.strategy.levelTags[level]}
                  </span>
                ) : null}
              </label>
            );
          })}
        </div>
        {errors.methods ? <p className={formStyles.fieldError}>{errors.methods}</p> : null}
        {methods.allowed.includes("phone") ? (
          <p className={cx(styles.inlineNote, styles.inlineNoteWarn)}>
            <Icon icon="mdi:alert-outline" aria-hidden />
            {copy.strategy.phoneWarning}
          </p>
        ) : null}
        {methods.allowed.length ? (
          <UiKitField
            label={copy.strategy.preferred}
            hint={copy.strategy.preferredHint}
            htmlFor={`${idPrefix}-preferred`}
          >
            <select
              id={`${idPrefix}-preferred`}
              className={cx(formStyles.input, styles.select)}
              value={methods.preferred}
              onChange={(event) => patchConfig("methods", { preferred: event.target.value })}
            >
              {methods.allowed.map((method) => (
                <option key={method} value={method}>
                  {campaignCopy.methods[method]}
                </option>
              ))}
            </select>
          </UiKitField>
        ) : null}
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{copy.strategy.optionsTitle}</legend>
        <Toggle
          id={`${idPrefix}-legacy`}
          checked={enforcement.blockLegacyAuth}
          label={copy.strategy.blockLegacyAuth}
          hint={copy.strategy.blockLegacyAuthHint}
          onChange={(checked) => patchConfig("enforcement", { blockLegacyAuth: checked })}
        />
        <Toggle
          id={`${idPrefix}-nudge`}
          checked={enforcement.registrationCampaign}
          label={copy.strategy.registrationCampaign}
          hint={copy.strategy.registrationCampaignHint}
          onChange={(checked) => patchConfig("enforcement", { registrationCampaign: checked })}
        />
        <UiKitField
          label={copy.strategy.gracePeriod}
          hint={copy.strategy.gracePeriodHint}
          error={errors.grace}
          htmlFor={`${idPrefix}-grace`}
        >
          <span className={styles.unitField}>
            <UiKitInput
              id={`${idPrefix}-grace`}
              type="number"
              size="m"
              min={0}
              max={90}
              className={styles.graceInput}
              value={enforcement.gracePeriodDays}
              onChange={(event) =>
                patchConfig("enforcement", { gracePeriodDays: event.target.value })
              }
            />
            <span>{copy.strategy.gracePeriodUnit}</span>
          </span>
        </UiKitField>
        <UiKitField label={copy.strategy.notes} htmlFor={`${idPrefix}-notes`}>
          <UiKitTextarea
            id={`${idPrefix}-notes`}
            rows={3}
            maxLength={2000}
            value={enforcement.notes}
            placeholder={copy.strategy.notesPlaceholder}
            onChange={(event) => patchConfig("enforcement", { notes: event.target.value })}
          />
        </UiKitField>
      </fieldset>
    </div>
  );
}

function ScopeStep({ form, patchConfig, copy, errors, exclusionsCount }) {
  const idPrefix = useId();
  const { scope, communication } = form.config;
  return (
    <div className={styles.stepBody}>
      <p className={styles.lead}>{copy.scope.intro}</p>
      <div className={styles.toggleList}>
        <Toggle
          id={`${idPrefix}-guests`}
          checked={scope.includeGuests}
          label={copy.scope.includeGuests}
          hint={copy.scope.includeGuestsHint}
          onChange={(checked) => patchConfig("scope", { includeGuests: checked })}
        />
        <Toggle
          id={`${idPrefix}-unlicensed`}
          checked={scope.includeUnlicensed}
          label={copy.scope.includeUnlicensed}
          hint={copy.scope.includeUnlicensedHint}
          onChange={(checked) => patchConfig("scope", { includeUnlicensed: checked })}
        />
        <Toggle
          id={`${idPrefix}-service`}
          checked={scope.excludeServiceAccounts}
          label={copy.scope.excludeServiceAccounts}
          hint={copy.scope.excludeServiceAccountsHint}
          onChange={(checked) => patchConfig("scope", { excludeServiceAccounts: checked })}
        />
      </div>

      <div className={styles.calloutInfo}>
        <Icon icon="mdi:key-alert-outline" aria-hidden />
        <div>
          <strong>{copy.scope.exclusionsTitle}</strong>
          <p>{copy.scope.exclusionsText}</p>
          {exclusionsCount ? (
            <p className={styles.calloutMeta}>
              {interpolate(copy.scope.exclusionsCount, { count: exclusionsCount })}
            </p>
          ) : null}
        </div>
      </div>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{copy.scope.contactTitle}</legend>
        <p className={styles.fieldsetHint}>{copy.scope.contactHint}</p>
        <div className={styles.row2}>
          <UiKitField label={copy.scope.contactName} htmlFor={`${idPrefix}-contact`}>
            <UiKitInput
              id={`${idPrefix}-contact`}
              value={communication.contactName}
              maxLength={200}
              placeholder={copy.scope.contactNamePlaceholder}
              onChange={(event) =>
                patchConfig("communication", { contactName: event.target.value })
              }
            />
          </UiKitField>
          <UiKitField
            label={copy.scope.contactEmail}
            error={errors.contactEmail}
            htmlFor={`${idPrefix}-email`}
          >
            <UiKitInput
              id={`${idPrefix}-email`}
              type="email"
              value={communication.contactEmail}
              maxLength={320}
              onChange={(event) =>
                patchConfig("communication", { contactEmail: event.target.value })
              }
            />
          </UiKitField>
        </div>
        <UiKitField label={copy.scope.supportInfo} htmlFor={`${idPrefix}-support`}>
          <UiKitInput
            id={`${idPrefix}-support`}
            value={communication.supportInfo}
            maxLength={500}
            placeholder={copy.scope.supportInfoPlaceholder}
            onChange={(event) => patchConfig("communication", { supportInfo: event.target.value })}
          />
        </UiKitField>
      </fieldset>
    </div>
  );
}

function SummaryBlock({ title, icon, onEdit, editLabel, items }) {
  return (
    <section className={styles.summaryBlock}>
      <header className={styles.summaryHead}>
        <span className={styles.summaryTitle}>
          <Icon icon={icon} aria-hidden />
          {title}
        </span>
        {onEdit ? (
          <button type="button" className={styles.linkButton} onClick={onEdit}>
            {editLabel}
          </button>
        ) : null}
      </header>
      <dl className={styles.summaryList}>
        {items.filter(Boolean).map((item) => (
          <div key={item.label} className={styles.summaryItem}>
            <dt>{item.label}</dt>
            <dd>{item.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function SummaryStep({ form, copy, campaignCopy, tenantLabel, formatDate, goTo }) {
  const { objectives, enforcement, methods, scope, communication } = form.config;
  const s = copy.summary;
  const yesNo = (value) => (value ? s.on : s.off);
  const inOut = (value) => (value ? s.included : s.excluded);
  return (
    <div className={styles.stepBody}>
      <p className={styles.lead}>{s.intro}</p>
      <div className={styles.summaryGrid}>
        <SummaryBlock
          title={s.general}
          icon={STEP_ICONS.general}
          editLabel={copy.actions.edit}
          onEdit={() => goTo("general")}
          items={[
            { label: copy.general.client, value: form.clientName || s.none },
            { label: copy.general.tenant, value: tenantLabel || s.none },
            { label: copy.general.name, value: form.name },
          ]}
        />
        <SummaryBlock
          title={s.calendar}
          icon={STEP_ICONS.calendar}
          editLabel={copy.actions.edit}
          onEdit={() => goTo("calendar")}
          items={[
            {
              label: `${copy.calendar.start} → ${copy.calendar.end}`,
              value: `${formatDate(form.start_date)} → ${formatDate(form.end_date)}`,
            },
            {
              label: campaignCopy.common.target,
              value: `${interpolate(s.usersTarget, { rate: objectives.usersRate })} · ${interpolate(
                s.adminsTarget,
                { rate: objectives.adminsRate },
              )}`,
            },
            objectives.phishingResistantAdmins
              ? { label: s.phishingResistantAdmins, value: s.on }
              : null,
          ]}
        />
        <SummaryBlock
          title={s.strategy}
          icon={STEP_ICONS.strategy}
          editLabel={copy.actions.edit}
          onEdit={() => goTo("strategy")}
          items={[
            { label: s.mode, value: campaignCopy.enforcementModes[enforcement.mode]?.label },
            { label: s.strength, value: campaignCopy.strengths[enforcement.strength] },
            {
              label: s.methods,
              value: methods.allowed.map((m) => campaignCopy.methods[m]).join(", "),
            },
            { label: s.preferred, value: campaignCopy.methods[methods.preferred] || s.none },
            {
              label: s.legacy,
              value: enforcement.blockLegacyAuth ? s.legacyBlocked : s.legacyKept,
            },
            { label: s.nudge, value: yesNo(enforcement.registrationCampaign) },
            {
              label: s.grace,
              value: interpolate(s.graceDays, { count: Number(enforcement.gracePeriodDays) || 0 }),
            },
          ]}
        />
        <SummaryBlock
          title={s.scope}
          icon={STEP_ICONS.scope}
          editLabel={copy.actions.edit}
          onEdit={() => goTo("scope")}
          items={[
            { label: s.guests, value: inOut(scope.includeGuests) },
            { label: s.unlicensed, value: inOut(scope.includeUnlicensed) },
            { label: s.service, value: inOut(!scope.excludeServiceAccounts) },
            communication.contactName || communication.contactEmail
              ? {
                  label: s.contact,
                  value: [communication.contactName, communication.contactEmail]
                    .filter(Boolean)
                    .join(" · "),
                }
              : null,
          ]}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Assistant
// ---------------------------------------------------------------------------

/**
 * Création (clients / lockedClient / onCreated) ou cadrage d'une campagne existante
 * (campaign / onSaved / initialStep).
 */
export default function CampaignWizard({
  open,
  onClose,
  clients = null,
  lockedClient = null,
  initialClientId = null,
  onCreated,
  campaign = null,
  onSaved,
  initialStep = 0,
}) {
  const locale = useAppLocale();
  const { formatDate: formatAppDate } = useAppFormatters();
  const copy = useMemo(() => getCampaignWizardCopy(locale), [locale]);
  const campaignCopy = useMemo(() => getCampaignCopy(locale), [locale]);
  const isEdit = Boolean(campaign?.id);
  const tenantLocked = Boolean(isEdit && campaign?.launched_at);
  const titleId = useId();

  const [form, setForm] = useState(() =>
    buildInitialForm({ campaign, lockedClient, initialClientId, clients }),
  );
  const [stepIndex, setStepIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [clientsState, setClientsState] = useState({ list: clients || [], loading: false });
  const [tenantsState, setTenantsState] = useState({ status: "idle", list: [] });

  const dialogRef = useRef(null);
  const headingRef = useRef(null);
  const bodyRef = useRef(null);
  const restoreFocusRef = useRef(null);

  const resolveStepIndex = useCallback((step) => {
    if (typeof step === "string") return Math.max(0, WIZARD_STEPS.indexOf(step));
    const n = Number(step);
    return Number.isFinite(n) ? Math.min(WIZARD_STEPS.length - 1, Math.max(0, n)) : 0;
  }, []);

  // Réinitialise le formulaire à chaque ouverture.
  useEffect(() => {
    if (!open) return;
    setForm(buildInitialForm({ campaign, lockedClient, initialClientId, clients }));
    setStepIndex(isEdit ? resolveStepIndex(initialStep) : 0);
    setSubmitError(null);
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seulement à l'ouverture
  }, [open]);

  // Liste des clients (création sans client imposé).
  useEffect(() => {
    if (!open || isEdit || lockedClient) return undefined;
    if (clients) {
      setClientsState({ list: clients, loading: false });
      return undefined;
    }
    const controller = new AbortController();
    setClientsState((prev) => ({ ...prev, loading: true }));
    fetchClientsList({ signal: controller.signal })
      .then((data) => setClientsState({ list: Array.isArray(data) ? data : [], loading: false }))
      .catch((error) => {
        if (error?.name === "AbortError") return;
        setClientsState({ list: [], loading: false });
      });
    return () => controller.abort();
  }, [open, isEdit, lockedClient, clients]);

  // Libellé du client imposé une fois la liste chargée.
  useEffect(() => {
    if (!form.clientId || form.clientName || !clientsState.list.length) return;
    const match = clientsState.list.find((c) => String(c.id) === String(form.clientId));
    if (match) setForm((prev) => ({ ...prev, clientName: clientLabel(match) }));
  }, [clientsState.list, form.clientId, form.clientName]);

  // Tenants Microsoft 365 du client choisi.
  useEffect(() => {
    if (!open || !form.clientId) {
      setTenantsState({ status: "idle", list: [] });
      return undefined;
    }
    let cancelled = false;
    const clientId = form.clientId;
    setTenantsState({ status: "loading", list: [] });
    getClientOffice365Credentials(clientId)
      .then((response) => {
        if (cancelled) return;
        const list = unwrapOffice365CredentialsList(response)
          .map((raw) => {
            const normalized = normalizeMicrosoftTenantCredentials(raw);
            if (!normalized?.tenantId) return null;
            return { ...normalized, id: raw.id ?? normalized.id };
          })
          .filter(Boolean);
        setTenantsState({ status: "ready", list });
        setForm((prev) => {
          if (prev.clientId !== clientId) return prev;
          const current =
            list.find((t) => prev.credentialId && String(t.id) === String(prev.credentialId)) ||
            list.find((t) => prev.tenantId && t.tenantId === prev.tenantId);
          if (current) {
            return { ...prev, credentialId: String(current.id ?? ""), tenantId: current.tenantId };
          }
          if (tenantLocked) return prev;
          const first = list[0];
          return first
            ? { ...prev, credentialId: String(first.id ?? ""), tenantId: first.tenantId }
            : { ...prev, credentialId: "", tenantId: "" };
        });
      })
      .catch(() => {
        if (!cancelled) setTenantsState({ status: "error", list: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [open, form.clientId, tenantLocked]);

  // Nom proposé tant que l'utilisateur ne l'a pas saisi lui-même.
  useEffect(() => {
    if (form.nameTouched || !form.clientName) return;
    const name = interpolate(copy.general.namePrefill, { client: form.clientName });
    if (name !== form.name) setForm((prev) => ({ ...prev, name }));
  }, [copy.general.namePrefill, form.clientName, form.name, form.nameTouched]);

  // Focus : mémorise l'élément d'origine, le restaure à la fermeture, bloque le défilement.
  useEffect(() => {
    if (!open) return undefined;
    restoreFocusRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      const first = bodyRef.current?.querySelector(FOCUSABLE);
      (first || headingRef.current)?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      const target = restoreFocusRef.current;
      if (target && typeof target.focus === "function") target.focus();
    };
  }, [open]);

  const step = WIZARD_STEPS[stepIndex];
  const errorsByStep = useMemo(
    () =>
      Object.fromEntries(
        WIZARD_STEPS.map((id) => [id, validateWizardStep(id, form, { copy, tenantLocked })]),
      ),
    [copy, form, tenantLocked],
  );
  const stepValid = (id) => Object.keys(errorsByStep[id] || {}).length === 0;
  const firstInvalid = WIZARD_STEPS.findIndex((id) => !stepValid(id));
  const allValid = firstInvalid === -1;
  // Création : on n'avance pas au-delà de la première étape invalide.
  const reachable = isEdit
    ? WIZARD_STEPS.length - 1
    : allValid
      ? WIZARD_STEPS.length - 1
      : firstInvalid;

  const goTo = useCallback((target) => {
    const index = typeof target === "string" ? WIZARD_STEPS.indexOf(target) : target;
    if (index < 0 || index >= WIZARD_STEPS.length) return;
    setStepIndex(index);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    window.requestAnimationFrame(() => headingRef.current?.focus());
  }, []);

  const patch = useCallback((values) => setForm((prev) => ({ ...prev, ...values })), []);
  const patchConfig = useCallback(
    (section, values) =>
      setForm((prev) => ({
        ...prev,
        config: { ...prev.config, [section]: { ...prev.config[section], ...values } },
      })),
    [],
  );

  const close = useCallback(() => {
    if (!saving) onClose?.();
  }, [onClose, saving]);

  const submit = async () => {
    if (!allValid || saving) return;
    setSaving(true);
    setSubmitError(null);
    const base = {
      name: form.name.trim(),
      description: form.description.trim(),
      start_date: form.start_date || null,
      end_date: form.end_date || null,
      config: payloadConfig(form.config),
    };
    try {
      if (isEdit) {
        const changes = { ...base };
        if (
          !tenantLocked &&
          form.credentialId &&
          String(form.credentialId) !== String(campaign.azure_credential_id ?? "")
        ) {
          changes.azure_credential_id = form.credentialId;
        }
        const detail = await updateCampaign(campaign.id, changes);
        showSuccess(copy.toasts.saved);
        onSaved?.(detail);
      } else {
        const created = await createClientCampaign(form.clientId, {
          ...base,
          tenant_id: form.tenantId,
          azure_credential_id: form.credentialId,
          locale,
        });
        showSuccess(copy.toasts.created);
        onCreated?.(created);
      }
    } catch (error) {
      setSubmitError(campaignErrorMessage(error, campaignCopy));
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const nodes = [...dialogRef.current.querySelectorAll(FOCUSABLE)].filter(
      (node) => node.offsetParent !== null || node === document.activeElement,
    );
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const tenantLabel = useMemo(() => {
    const tenant =
      tenantsState.list.find((t) => String(t.id) === String(form.credentialId)) ||
      (form.tenantId ? { tenantId: form.tenantId } : null);
    if (!tenant) return "";
    const summary = formatMicrosoftTenantSummary(tenant);
    return `${summary.label} · ${summary.shortTenantId}`;
  }, [form.credentialId, form.tenantId, tenantsState.list]);

  const formatDate = useCallback(
    (value) => (value ? formatAppDate(`${value}T12:00:00`) : "—"),
    [formatAppDate],
  );

  if (!open) return null;

  const errors = errorsByStep[step] || {};
  const isLast = stepIndex === WIZARD_STEPS.length - 1;
  const exclusionsCount = Object.keys(campaign?.config?.scope?.exclusions || {}).length;
  const stepCopy = copy.steps[step];

  return createPortal(
    <div className={styles.overlay} onMouseDown={close} role="presentation">
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <header className={styles.header}>
          <span className={styles.headerIcon} aria-hidden>
            <Icon icon={isEdit ? "mdi:tune-variant" : "mdi:shield-account-outline"} />
          </span>
          <div className={styles.headerText}>
            <h2 id={titleId} className={styles.title}>
              {isEdit ? copy.editTitle : copy.createTitle}
            </h2>
            <p className={styles.subtitle}>{isEdit ? copy.editSubtitle : copy.createSubtitle}</p>
          </div>
          <button
            type="button"
            className={styles.closeButton}
            onClick={close}
            disabled={saving}
            aria-label={copy.actions.close}
          >
            <Icon icon="mdi:close" aria-hidden />
          </button>
        </header>

        <div className={styles.main}>
          <nav className={styles.stepper} aria-label={copy.stepsLabel}>
            {/* Étape courante : la carte glisse d'une étape à l'autre (défile avec la liste). */}
            <UiKitSlidingIndicator variant="none" className={styles.stepIndicator} />
            <ol>
              {WIZARD_STEPS.map((id, index) => {
                const done = index < stepIndex && stepValid(id);
                const current = index === stepIndex;
                const disabled = index > reachable && !current;
                return (
                  <li key={id}>
                    <button
                      type="button"
                      className={cx(
                        styles.stepButton,
                        current && styles.stepButtonCurrent,
                        done && styles.stepButtonDone,
                      )}
                      aria-current={current ? "step" : undefined}
                      disabled={disabled}
                      onClick={() => goTo(index)}
                    >
                      <span className={styles.stepBullet} aria-hidden>
                        {done ? <Icon icon="mdi:check" /> : <Icon icon={STEP_ICONS[id]} />}
                      </span>
                      <span className={styles.stepText}>
                        <span className={styles.stepLabel}>{copy.steps[id].label}</span>
                        <span className={styles.stepHint}>{copy.steps[id].hint}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          <div ref={bodyRef} className={styles.body}>
            <div className={styles.stepHeading}>
              <span className={styles.stepCounter}>
                {interpolate(copy.stepOf, { current: stepIndex + 1, total: WIZARD_STEPS.length })}
              </span>
              <h3 ref={headingRef} tabIndex={-1} className={styles.stepTitle}>
                {stepCopy.label}
              </h3>
            </div>
            {submitError ? <UiKitAlert tone="danger">{submitError}</UiKitAlert> : null}
            {step === "general" ? (
              <GeneralStep
                form={form}
                patch={patch}
                copy={copy}
                clientsState={clientsState}
                tenantsState={tenantsState}
                locked={isEdit || Boolean(lockedClient)}
                tenantLocked={tenantLocked}
              />
            ) : null}
            {step === "calendar" ? (
              <CalendarStep
                form={form}
                patch={patch}
                patchConfig={patchConfig}
                copy={copy}
                errors={errors}
              />
            ) : null}
            {step === "strategy" ? (
              <StrategyStep
                form={form}
                patchConfig={patchConfig}
                copy={copy}
                campaignCopy={campaignCopy}
                errors={errors}
              />
            ) : null}
            {step === "scope" ? (
              <ScopeStep
                form={form}
                patchConfig={patchConfig}
                copy={copy}
                errors={errors}
                exclusionsCount={exclusionsCount}
              />
            ) : null}
            {step === "summary" ? (
              <SummaryStep
                form={form}
                copy={copy}
                campaignCopy={campaignCopy}
                tenantLabel={tenantLabel}
                formatDate={formatDate}
                goTo={goTo}
              />
            ) : null}
          </div>
        </div>

        <footer className={styles.footer}>
          <UiKitButton variant="ghost" onClick={close} disabled={saving}>
            {copy.actions.cancel}
          </UiKitButton>
          <span className={styles.footerSpacer} />
          {stepIndex > 0 ? (
            <UiKitButton
              variant="secondary"
              icon="mdi:arrow-left"
              onClick={() => goTo(stepIndex - 1)}
              disabled={saving}
            >
              {copy.actions.previous}
            </UiKitButton>
          ) : null}
          {isEdit && !isLast ? (
            <UiKitButton
              variant="secondary"
              onClick={() => goTo(stepIndex + 1)}
              disabled={saving || !stepValid(step)}
            >
              {copy.actions.next}
              <Icon icon="mdi:arrow-right" aria-hidden />
            </UiKitButton>
          ) : null}
          {isEdit || isLast ? (
            <UiKitButton
              variant="primary"
              onClick={submit}
              disabled={saving || !allValid}
              aria-busy={saving || undefined}
            >
              <Icon
                icon={saving ? "mdi:loading" : isEdit ? "mdi:content-save-outline" : "mdi:check"}
                className={saving ? styles.spin : undefined}
                aria-hidden
              />
              {saving
                ? isEdit
                  ? copy.actions.saving
                  : copy.actions.creating
                : isEdit
                  ? copy.actions.save
                  : copy.actions.create}
            </UiKitButton>
          ) : (
            <UiKitButton
              variant="primary"
              onClick={() => goTo(stepIndex + 1)}
              disabled={!stepValid(step)}
            >
              {copy.actions.next}
              <Icon icon="mdi:arrow-right" aria-hidden />
            </UiKitButton>
          )}
        </footer>
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
