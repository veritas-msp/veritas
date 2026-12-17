import { Icon } from "@iconify/react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";

import {
  fetchSupervisionDisplaySettings,
  updateSupervisionAlertRules,
  updateSupervisionDisplaySettings,
} from "../../../api/supervision/supervisionAlertRules";
import { fetchSupportForms } from "../../../api/tickets/tickets";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import {
  DEFAULT_PRIORITY_BANNER_SPEED,
  publishSupervisionDisplaySettings,
} from "../../../hooks/useSupervisionDisplaySettings";
import {
  invalidateSupervisionAlertRulesCache,
  useSupervisionAlertRules,
} from "../../../hooks/useSupervisionAlertRules";
import {
  SUPERVISION_FAMILIES,
  getSourceRule,
  isFamilyMonitored,
  normalizeRulesTree,
  setFamilyMonitored,
  setSourceRule,
} from "../../EquipmentPage/supervision/supervisionAlertRulesConfig";
import { getSupervisionAlertRulesCopy } from "../../EquipmentPage/supervision/supervisionAlertRulesPanelI18n";
import { AlertSourceLogo } from "../../EquipmentPage/supervision/SupervisionAlertSource";
import {
  ALERT_SOURCE_RULES,
  ALERT_SOURCE_TOOLS,
} from "../../EquipmentPage/supervision/supervisionAlertProvenance";
import { getSupervisionAlertSourceRulesCopy } from "../../EquipmentPage/supervision/supervisionAlertSourceRulesI18n";
import {
  BLOCK_CRITERIA,
  CHECKMK_COLUMNS,
  CHECKMK_FAMILIES,
  DEADLINE_ROWS,
  RMM_ROWS,
  isAnyEnabled,
  paramBounds,
  readForm,
  readParam,
  setEnabled,
  setForm,
  setParam,
} from "../../EquipmentPage/supervision/supervisionAlertRulesSimple";
import AdminPlatformShell from "../AdminPlatformShell";
import SettingsSection from "../platform/AdminGeneralSettingsSection";
import { Btn, Switch } from "../AdminUi";
import s from "./AdminSupervisionAlertRules.module.css";

const COPY = {
  fr: {
    loading: "Chargement des règles…",
    save: "Enregistrer",
    saving: "Enregistrement…",
    saved: "Règles enregistrées",
    unsaved: "Modifications non enregistrées",
    familiesTitle: "Types de matériel surveillés",
    familiesHint:
      "Coupez un type pour ne plus recevoir aucune de ses alertes, quelle que soit la source (Checkmk, intégrations, échéances). Ses alertes ouvertes se ferment à l'enregistrement ; ses réglages ci-dessous sont gardés pour quand vous le rallumez.",
    monitored: "Surveillé",
    notMonitored: "Non surveillé",
    checkmkTitle: "Supervision Checkmk",
    checkmkHint:
      "Quels équipements créent des alertes. Les seuils (disque, CPU…) et les états se règlent dans Checkmk : Veritas suit Checkmk. Critique donne un ticket de priorité haute, warning un ticket normal.",
    family: "Famille",
    columns: {
      monitor_critical: "Alertes critiques",
      monitor_warning: "Warnings",
      no_data: "Synchro cassée",
    },
    columnHints: {
      monitor_critical: "Service ou hôte en CRIT / DOWN dans Checkmk",
      monitor_warning: "Service en WARN dans Checkmk",
      no_data: "Plus de données Checkmk depuis trop longtemps",
    },
    ticketForm: "Formulaire de ticket",
    formNone: "Ticket générique",
    formMixed: "Différent selon les alertes",
    rmmTitle: "Agents RMM (postes et serveurs)",
    rmmHint:
      "Pour les ordinateurs et serveurs suivis par l'agent Veritas. Un serveur déjà suivi par Checkmk n'est pas signalé hors ligne ici.",
    rmm: {
      agent_offline: {
        label: "Agent hors ligne",
        unit: "h",
        hint: "Après combien d'heures sans nouvelles",
      },
      disk_critical: { label: "Disque critique", unit: "%", hint: "Espace utilisé" },
      disk_warn: { label: "Disque presque plein", unit: "%", hint: "Espace utilisé" },
      updates_pending: { label: "Mises à jour en attente", unit: "", hint: "À partir de combien" },
      updates_security_overdue: {
        label: "Correctif de sécurité en retard",
        unit: "j",
        hint: "Pas installé ce nombre de jours après sa publication par Microsoft",
      },
      updates_scan_stale: {
        label: "Scan Windows Update en échec",
        unit: "h",
        hint: "Aucun scan réussi depuis (agent en ligne) : la liste n'est plus fiable",
      },
      updates_reboot_pending: {
        label: "Redémarrage en attente",
        unit: "j",
        hint: "Mises à jour installées, redémarrage attendu depuis",
      },
      updates_install_failed: {
        label: "Installation échouée",
        unit: "",
        hint: "Une mise à jour a échoué ces 30 derniers jours sans réussir depuis",
      },
    },
    deadlinesTitle: "Échéances",
    deadlinesHint:
      "Prévenir avant la fin d'une garantie, d'un contrat ou d'une licence. Ces alertes vont dans la vue « Échéances » du centre, sans popup ni son.",
    deadlines: {
      warranty: "Garantie matériel",
      maintenance: "Licence de maintenance (firewall, serveur, stockage)",
      battery: "Batterie d'onduleur",
      contract: "Contrat MSP",
      license: "Licences et modules (antivirus, domaine, SSL…)",
    },
    daysBefore: "jours avant",
    blockForm: "Formulaire de ticket du bloc",
    displayTitle: "Affichage",
    displayHint:
      "Le bandeau « Clients prioritaires » du centre de supervision et de l'écran mural défile en continu quand il y a plusieurs clients ou que le texte est trop long.",
    bannerSpeed: "Vitesse de défilement du bandeau",
    bannerSpeedHint: "Fixe : le bandeau ne bouge pas (il passe à la ligne si besoin).",
    speeds: {
      0: "Fixe (pas de défilement)",
      20: "Très lente",
      30: "Lente",
      40: "Normale",
      60: "Rapide",
      90: "Très rapide",
    },
    speedCustom: "{value} px/s",
  },
  en: {
    loading: "Loading rules…",
    save: "Save",
    saving: "Saving…",
    saved: "Rules saved",
    unsaved: "Unsaved changes",
    familiesTitle: "Monitored device types",
    familiesHint:
      "Turn a type off to stop all of its alerts, whatever the source (Checkmk, integrations, deadlines). Its open alerts close when you save; its settings below are kept for when you turn it back on.",
    monitored: "Monitored",
    notMonitored: "Not monitored",
    checkmkTitle: "Checkmk monitoring",
    checkmkHint:
      "Which devices raise alerts. Thresholds (disk, CPU…) and states are set in Checkmk: Veritas follows Checkmk. Critical gives a high priority ticket, warning a normal one.",
    family: "Family",
    columns: {
      monitor_critical: "Critical alerts",
      monitor_warning: "Warnings",
      no_data: "Broken sync",
    },
    columnHints: {
      monitor_critical: "Service or host CRIT / DOWN in Checkmk",
      monitor_warning: "Service WARN in Checkmk",
      no_data: "No Checkmk data for too long",
    },
    ticketForm: "Ticket form",
    formNone: "Generic ticket",
    formMixed: "Differs between alerts",
    rmmTitle: "RMM agents (workstations and servers)",
    rmmHint:
      "For computers and servers followed by the Veritas agent. A server already watched by Checkmk is not reported offline here.",
    rmm: {
      agent_offline: {
        label: "Agent offline",
        unit: "h",
        hint: "After how many hours without news",
      },
      disk_critical: { label: "Critical disk", unit: "%", hint: "Used space" },
      disk_warn: { label: "Disk almost full", unit: "%", hint: "Used space" },
      updates_pending: { label: "Pending updates", unit: "", hint: "From how many" },
      updates_security_overdue: {
        label: "Overdue security update",
        unit: "d",
        hint: "Not installed this many days after Microsoft released it",
      },
      updates_scan_stale: {
        label: "Windows Update scan failing",
        unit: "h",
        hint: "No successful scan for (agent online): the list can no longer be trusted",
      },
      updates_reboot_pending: {
        label: "Reboot pending",
        unit: "d",
        hint: "Updates installed, waiting for a reboot for",
      },
      updates_install_failed: {
        label: "Installation failed",
        unit: "",
        hint: "An update failed in the last 30 days and has not succeeded since",
      },
    },
    deadlinesTitle: "Deadlines",
    deadlinesHint:
      "Warn before a warranty, contract or licence ends. These alerts go to the centre's “Deadlines” view, without popup or sound.",
    deadlines: {
      warranty: "Hardware warranty",
      maintenance: "Maintenance licence (firewall, server, storage)",
      battery: "UPS battery",
      contract: "MSP contract",
      license: "Licences and modules (antivirus, domain, SSL…)",
    },
    daysBefore: "days before",
    blockForm: "Ticket form for this block",
    displayTitle: "Display",
    displayHint:
      "The “Priority clients” banner of the supervision centre and the wall screen scrolls continuously when there are several clients or the text is too long.",
    bannerSpeed: "Banner scroll speed",
    bannerSpeedHint: "Static: the banner does not move (it wraps if needed).",
    speeds: {
      0: "Static (no scrolling)",
      20: "Very slow",
      30: "Slow",
      40: "Normal",
      60: "Fast",
      90: "Very fast",
    },
    speedCustom: "{value} px/s",
  },
};

function FormSelect({ value, forms, t, onChange, disabled }) {
  return (
    <select
      className={s.select}
      value={value ?? "__mixed__"}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value === "__mixed__" ? undefined : e.target.value)}
    >
      {value === null ? <option value="__mixed__">{t.formMixed}</option> : null}
      <option value="">{t.formNone}</option>
      {forms.map((form) => (
        <option key={form.id} value={String(form.id)}>
          {form.label || form.key}
        </option>
      ))}
    </select>
  );
}

const SPEED_PRESETS = [0, 20, 30, 40, 60, 90];

function SpeedSelect({ value, t, onChange, disabled }) {
  const current = Number.isFinite(Number(value)) ? Number(value) : DEFAULT_PRIORITY_BANNER_SPEED;
  const options = SPEED_PRESETS.includes(current) ? SPEED_PRESETS : [...SPEED_PRESETS, current];
  return (
    <select
      className={s.select}
      value={String(current)}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {options.map((speed) => (
        <option key={speed} value={String(speed)}>
          {t.speeds[speed] || t.speedCustom.replace("{value}", String(speed))}
        </option>
      ))}
    </select>
  );
}

function NumberField({ value, unit, onChange, disabled, min, max }) {
  return (
    <span className={s.numberField}>
      <input
        type="number"
        className={s.number}
        value={value ?? ""}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      {unit ? <span className={s.unit}>{unit}</span> : null}
    </span>
  );
}

/**
 * Administration › Règles d'alerte : types de matériel, provenance (outil qui lève l'alerte),
 * Checkmk, agents RMM, échéances. Même stockage qu'avant : chaque réglage écrit les critères
 * correspondants, et les réglages par provenance sous la clé réservée `__sources`.
 */
/** Sans la coque de l'administration : pour la fenêtre ouverte depuis le centre de supervision. */
function EmbeddedShell({ loading, loadingMessage, children }) {
  if (loading) return <p className={s.embeddedLoading}>{loadingMessage}</p>;
  return <div className={s.embedded}>{children}</div>;
}

export default function AdminSupervisionAlertRules({ embedded = false, onSaved } = {}) {
  const Shell = embedded ? EmbeddedShell : AdminPlatformShell;
  const locale = useAppLocale();
  const t = COPY[locale] || (String(locale).startsWith("fr") ? COPY.fr : COPY.en);
  const familyCopy = useMemo(() => getSupervisionAlertRulesCopy(locale), [locale]);
  const sourceCopy = useMemo(() => getSupervisionAlertSourceRulesCopy(locale), [locale]);
  const { rules, catalog, applyRules, loading } = useSupervisionAlertRules();
  const families = catalog?.families?.length ? catalog.families : SUPERVISION_FAMILIES;
  const criteria = catalog?.criteria?.length ? catalog.criteria : undefined;
  const baseline = useMemo(
    () => normalizeRulesTree(rules, criteria, families),
    [rules, criteria, families],
  );
  const [draft, setDraft] = useState(baseline);
  const [forms, setForms] = useState([]);
  const [saving, setSaving] = useState(false);
  // Affichage (vitesse du bandeau) : stocké à part des règles, enregistré avec elles.
  const [displayBaseline, setDisplayBaseline] = useState(null);
  const [displayDraft, setDisplayDraft] = useState(null);

  useEffect(() => setDraft(baseline), [baseline]);
  useEffect(() => {
    const controller = new AbortController();
    fetchSupervisionDisplaySettings({ signal: controller.signal })
      .then((data) => {
        setDisplayBaseline(data);
        setDisplayDraft(data);
      })
      .catch(() => {
        const fallback = { priorityBannerSpeed: DEFAULT_PRIORITY_BANNER_SPEED };
        setDisplayBaseline(fallback);
        setDisplayDraft(fallback);
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    fetchSupportForms({ includeDisabled: false })
      .then((rows) => setForms(Array.isArray(rows) ? rows.filter((f) => f?.enabled !== false) : []))
      .catch(() => setForms([]));
  }, []);

  const rulesDirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const displayDirty =
    displayDraft != null &&
    displayDraft.priorityBannerSpeed !== displayBaseline?.priorityBannerSpeed;
  const dirty = rulesDirty || displayDirty;
  const familyLabel = (key) =>
    familyCopy.getFamilyLabel(key, SUPERVISION_FAMILIES.find((f) => f.key === key)?.label || key);

  const save = async () => {
    setSaving(true);
    try {
      if (displayDirty) {
        const savedDisplay = await updateSupervisionDisplaySettings(displayDraft);
        setDisplayBaseline(savedDisplay);
        setDisplayDraft(savedDisplay);
        publishSupervisionDisplaySettings(savedDisplay);
      }
      if (rulesDirty) {
        const data = await updateSupervisionAlertRules(
          normalizeRulesTree(draft, criteria, families),
        );
        const saved = normalizeRulesTree(data.rules, criteria, families);
        invalidateSupervisionAlertRulesCache();
        applyRules?.(saved);
        setDraft(saved);
        onSaved?.(saved);
      }
      toast.success(t.saved);
    } catch (err) {
      toast.error(err?.message || "Error");
    } finally {
      setSaving(false);
    }
  };

  const saveButton = (
    <Btn icon="mdi:content-save-outline" onClick={save} disabled={saving || !dirty}>
      {saving ? t.saving : t.save}
    </Btn>
  );

  return (
    <Shell loading={loading && !rules} loadingMessage={t.loading}>
      {dirty ? (
        <div className={s.unsavedBar} role="status">
          <Icon icon="mdi:circle-edit-outline" aria-hidden />
          <span>{t.unsaved}</span>
          {saveButton}
        </div>
      ) : null}

      <SettingsSection icon="mdi:devices" title={t.familiesTitle} description={t.familiesHint}>
        <div className={s.familyGrid}>
          {SUPERVISION_FAMILIES.map((family) => {
            const on = isFamilyMonitored(draft, family.key);
            return (
              <label
                key={family.key}
                className={`${s.familyToggle} ${on ? "" : s.familyToggleOff}`}
              >
                <Icon
                  icon={family.icon || "mdi:devices"}
                  className={s.familyToggleIcon}
                  aria-hidden
                />
                <span className={s.familyToggleText}>
                  <span className={s.familyToggleLabel}>{familyLabel(family.key)}</span>
                  <span className={s.familyToggleState}>{on ? t.monitored : t.notMonitored}</span>
                </span>
                <Switch
                  checked={on}
                  disabled={saving}
                  onChange={(value) =>
                    setDraft((prev) => setFamilyMonitored(prev, family.key, value))
                  }
                />
              </label>
            );
          })}
        </div>
      </SettingsSection>

      <SettingsSection
        icon="mdi:source-branch"
        title={sourceCopy.title}
        description={sourceCopy.hint}
      >
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>{sourceCopy.columns.tool}</th>
                <th title={sourceCopy.columnHints.enabled} className={s.center}>
                  {sourceCopy.columns.enabled}
                </th>
                <th title={sourceCopy.columnHints.level}>{sourceCopy.columns.level}</th>
                <th title={sourceCopy.columnHints.notify} className={s.center}>
                  {sourceCopy.columns.notify}
                </th>
              </tr>
            </thead>
            <tbody>
              {ALERT_SOURCE_RULES.map((source) => {
                const rule = getSourceRule(draft, source.key);
                const name =
                  sourceCopy.tools[source.key] ||
                  ALERT_SOURCE_TOOLS[source.tools[0]]?.name ||
                  source.key;
                return (
                  <tr
                    key={source.key}
                    className={rule.enabled ? "" : s.rowOff}
                    data-source={source.key}
                  >
                    <td>
                      <span className={s.sourceCell}>
                        <span className={s.sourceLogos}>
                          {source.tools.map((tool) => (
                            <AlertSourceLogo key={tool} meta={ALERT_SOURCE_TOOLS[tool]} />
                          ))}
                        </span>
                        <span className={s.sourceName}>{name}</span>
                        {rule.enabled ? null : <span className={s.offTag}>{sourceCopy.off}</span>}
                      </span>
                    </td>
                    <td className={s.center}>
                      <Switch
                        checked={rule.enabled}
                        disabled={saving}
                        onChange={(on) =>
                          setDraft((prev) => setSourceRule(prev, source.key, { enabled: on }))
                        }
                      />
                    </td>
                    <td>
                      <select
                        className={s.select}
                        value={rule.minSeverity}
                        disabled={saving || !rule.enabled}
                        onChange={(e) =>
                          setDraft((prev) =>
                            setSourceRule(prev, source.key, { minSeverity: e.target.value }),
                          )
                        }
                      >
                        <option value="warning">{sourceCopy.levels.warning}</option>
                        <option value="critical">{sourceCopy.levels.critical}</option>
                      </select>
                    </td>
                    <td className={s.center}>
                      <Switch
                        checked={rule.enabled && rule.notify}
                        disabled={saving || !rule.enabled}
                        onChange={(on) =>
                          setDraft((prev) => setSourceRule(prev, source.key, { notify: on }))
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SettingsSection>

      <SettingsSection icon="mdi:radar" title={t.checkmkTitle} description={t.checkmkHint}>
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>{t.family}</th>
                {CHECKMK_COLUMNS.map((col) => (
                  <th key={col} title={t.columnHints[col]} className={s.center}>
                    {t.columns[col]}
                  </th>
                ))}
                <th>{t.ticketForm}</th>
              </tr>
            </thead>
            <tbody>
              {CHECKMK_FAMILIES.map((family) => {
                const famIcon = SUPERVISION_FAMILIES.find((f) => f.key === family)?.icon;
                const watched = isFamilyMonitored(draft, family);
                const alertsOn = watched && isAnyEnabled(draft, ["monitor_critical"], [family]);
                return (
                  <tr key={family} className={alertsOn ? "" : s.rowOff}>
                    <td>
                      <span className={s.familyCell}>
                        <Icon icon={famIcon || "mdi:devices"} aria-hidden />
                        {familyLabel(family)}
                        {watched ? null : <span className={s.offTag}>{t.notMonitored}</span>}
                      </span>
                    </td>
                    {CHECKMK_COLUMNS.map((col) => (
                      <td key={col} className={s.center}>
                        <Switch
                          checked={watched && isAnyEnabled(draft, [col], [family])}
                          disabled={saving || !watched || (col !== "monitor_critical" && !alertsOn)}
                          onChange={(on) =>
                            setDraft((prev) => setEnabled(prev, [col], on, [family]))
                          }
                        />
                      </td>
                    ))}
                    <td>
                      <FormSelect
                        value={readForm(draft, BLOCK_CRITERIA.checkmk, [family])}
                        forms={forms}
                        t={t}
                        disabled={saving || !alertsOn}
                        onChange={(id) =>
                          id !== undefined &&
                          setDraft((prev) => setForm(prev, BLOCK_CRITERIA.checkmk, id, [family]))
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SettingsSection>

      <SettingsSection icon="mdi:laptop" title={t.rmmTitle} description={t.rmmHint}>
        <div className={s.rows}>
          {RMM_ROWS.map(({ criterion, param, scale = 1 }) => {
            const on = isAnyEnabled(draft, [criterion]);
            const copy = t.rmm[criterion];
            const raw = param ? readParam(draft, criterion, param) : null;
            const bounds = param ? paramBounds(criterion, param, scale) : null;
            return (
              <div key={criterion} className={`${s.row} ${on ? "" : s.rowOff}`}>
                <Switch
                  checked={on}
                  disabled={saving}
                  onChange={(value) => setDraft((prev) => setEnabled(prev, [criterion], value))}
                />
                <span className={s.rowText}>
                  <span className={s.rowLabel}>{copy.label}</span>
                  <span className={s.rowHint}>{copy.hint}</span>
                </span>
                {param ? (
                  <NumberField
                    value={raw != null ? Math.round(raw / scale) : raw}
                    unit={copy.unit}
                    min={bounds.min}
                    max={bounds.max}
                    disabled={saving || !on}
                    onChange={(value) =>
                      setDraft((prev) => setParam(prev, criterion, param, Number(value) * scale))
                    }
                  />
                ) : null}
              </div>
            );
          })}
          <label className={s.blockForm}>
            <span>{t.blockForm}</span>
            <FormSelect
              value={readForm(draft, BLOCK_CRITERIA.rmm)}
              forms={forms}
              t={t}
              disabled={saving}
              onChange={(id) =>
                id !== undefined && setDraft((prev) => setForm(prev, BLOCK_CRITERIA.rmm, id))
              }
            />
          </label>
        </div>
      </SettingsSection>

      <SettingsSection
        icon="mdi:calendar-clock-outline"
        title={t.deadlinesTitle}
        description={t.deadlinesHint}
      >
        <div className={s.rows}>
          {DEADLINE_ROWS.map((row) => {
            const on = isAnyEnabled(draft, row.criteria);
            return (
              <div key={row.id} className={`${s.row} ${on ? "" : s.rowOff}`}>
                <Switch
                  checked={on}
                  disabled={saving}
                  onChange={(value) => setDraft((prev) => setEnabled(prev, row.criteria, value))}
                />
                <span className={s.rowText}>
                  <span className={s.rowLabel}>{t.deadlines[row.id]}</span>
                </span>
                <NumberField
                  value={readParam(draft, row.soon, "days")}
                  unit={t.daysBefore}
                  min={1}
                  max={365}
                  disabled={saving || !on}
                  onChange={(value) => setDraft((prev) => setParam(prev, row.soon, "days", value))}
                />
              </div>
            );
          })}
          <label className={s.blockForm}>
            <span>{t.blockForm}</span>
            <FormSelect
              value={readForm(draft, BLOCK_CRITERIA.deadlines)}
              forms={forms}
              t={t}
              disabled={saving}
              onChange={(id) =>
                id !== undefined && setDraft((prev) => setForm(prev, BLOCK_CRITERIA.deadlines, id))
              }
            />
          </label>
        </div>
      </SettingsSection>

      <SettingsSection icon="mdi:television" title={t.displayTitle} description={t.displayHint}>
        <div className={s.rows}>
          <div className={`${s.row} ${s.rowNoSwitch}`}>
            <span className={s.rowText}>
              <span className={s.rowLabel}>{t.bannerSpeed}</span>
              <span className={s.rowHint}>{t.bannerSpeedHint}</span>
            </span>
            <SpeedSelect
              value={displayDraft?.priorityBannerSpeed}
              t={t}
              disabled={saving || !displayDraft}
              onChange={(value) =>
                setDisplayDraft((prev) => ({ ...prev, priorityBannerSpeed: value }))
              }
            />
          </div>
        </div>
      </SettingsSection>
    </Shell>
  );
}
