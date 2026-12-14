import { Icon } from "@iconify/react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";

import { updateSupervisionAlertRules } from "../../api/supervisionAlertRules";
import { fetchSupportForms } from "../../api/tickets";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import {
  invalidateSupervisionAlertRulesCache,
  useSupervisionAlertRules,
} from "../../hooks/useSupervisionAlertRules";
import {
  SUPERVISION_FAMILIES,
  normalizeRulesTree,
} from "../EquipementPage/supervisionAlertRulesConfig";
import { getSupervisionAlertRulesCopy } from "../EquipementPage/supervisionAlertRulesPanelI18n";
import {
  BLOCK_CRITERIA,
  CHECKMK_COLUMNS,
  CHECKMK_FAMILIES,
  DEADLINE_ROWS,
  INTEGRATION_SOURCES,
  RMM_ROWS,
  isAnyEnabled,
  readForm,
  readParam,
  setEnabled,
  setForm,
  setParam,
} from "../EquipementPage/supervisionAlertRulesSimple";
import AdminPlatformShell from "./AdminPlatformShell";
import SettingsSection from "./AdminGeneralSettingsSection";
import { Btn, Switch } from "./AdminUi";
import s from "./AdminSupervisionAlertRules.module.css";

const COPY = {
  fr: {
    loading: "Chargement des règles…",
    save: "Enregistrer",
    saving: "Enregistrement…",
    saved: "Règles enregistrées",
    unsaved: "Modifications non enregistrées",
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
    rmmTitle: "Agents RMM (postes)",
    rmmHint: "Pour les ordinateurs suivis par l'agent Veritas, sans Checkmk.",
    rmm: {
      agent_offline: {
        label: "Agent hors ligne",
        unit: "h",
        hint: "Après combien d'heures sans nouvelles",
      },
      disk_critical: { label: "Disque critique", unit: "%", hint: "Espace utilisé" },
      disk_warn: { label: "Disque presque plein", unit: "%", hint: "Espace utilisé" },
      updates_pending: { label: "Mises à jour en attente", unit: "", hint: "À partir de combien" },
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
    integrationsTitle: "Intégrations",
    integrationsHint:
      "Antivirus, antispam, sauvegardes, Microsoft 365 et UniFi. Les alertes se calculent sur les dernières données synchronisées de chaque entreprise ; au-delà du délai « données pas à jour », la source n'est plus évaluée (ses données mentiraient).",
    sources: {
      antivirus: "Antivirus (Bitdefender)",
      antispam: "Antispam (Mailinblack)",
      sauvegardes: "Sauvegardes (HYCU, Checkmk)",
      microsoft365: "Microsoft 365",
      unifi: "Réseau UniFi",
    },
    sourceNotes: {
      sauvegardes: "Synchro des jobs relancée toutes les heures",
      unifi: "Relevé toutes les 30 min",
    },
    integration: {
      av_threat: { label: "Menace détectée", hint: "Poste infecté ou malware détecté" },
      av_outdated: {
        label: "Agent ou signatures pas à jour",
        hint: "À partir de combien de postes",
        unit: "postes",
      },
      av_unprotected: {
        label: "Postes non protégés",
        hint: "Vus par la console mais sans agent · à partir de combien",
        unit: "postes",
      },
      av_policy: { label: "Politique non appliquée", hint: "Sur au moins un poste" },
      antispam_inactive: { label: "Protection inactive", hint: "Service antispam pas actif" },
      licences_over: {
        label: "Plus de licences utilisées qu'achetées",
        hint: "Licences dépassées",
      },
      m365_admin_mfa: {
        label: "Administrateurs sans MFA",
        hint: "Comptes admin sans double authentification",
      },
      m365_secure_score: { label: "Secure Score bas", hint: "En dessous de", unit: "%" },
      backup_late: {
        label: "Sauvegarde en retard",
        hint: "Pas de sauvegarde depuis",
        unit: "h",
      },
      unifi_offline: {
        label: "Équipement hors ligne",
        hint: "Console, passerelle, switch ou borne",
      },
      integration_stale: {
        label: "Données pas à jour",
        hint: "Plus de synchro depuis · au-delà, les autres alertes de la source sont ignorées",
        unit: "j",
      },
    },
  },
  en: {
    loading: "Loading rules…",
    save: "Save",
    saving: "Saving…",
    saved: "Rules saved",
    unsaved: "Unsaved changes",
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
    rmmTitle: "RMM agents (endpoints)",
    rmmHint: "For computers followed by the Veritas agent, without Checkmk.",
    rmm: {
      agent_offline: {
        label: "Agent offline",
        unit: "h",
        hint: "After how many hours without news",
      },
      disk_critical: { label: "Critical disk", unit: "%", hint: "Used space" },
      disk_warn: { label: "Disk almost full", unit: "%", hint: "Used space" },
      updates_pending: { label: "Pending updates", unit: "", hint: "From how many" },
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
    integrationsTitle: "Integrations",
    integrationsHint:
      "Antivirus, antispam, backups, Microsoft 365 and UniFi. Alerts are computed from each client's last synchronised data; beyond the “data not up to date” delay, the source is not evaluated any more (its data would lie).",
    sources: {
      antivirus: "Antivirus (Bitdefender)",
      antispam: "Antispam (Mailinblack)",
      sauvegardes: "Backups (HYCU, Checkmk)",
      microsoft365: "Microsoft 365",
      unifi: "UniFi network",
    },
    sourceNotes: {
      sauvegardes: "Job sync rerun every hour",
      unifi: "Checked every 30 min",
    },
    integration: {
      av_threat: { label: "Threat detected", hint: "Infected endpoint or malware detected" },
      av_outdated: {
        label: "Agent or signatures out of date",
        hint: "From how many endpoints",
        unit: "endpoints",
      },
      av_unprotected: {
        label: "Unprotected endpoints",
        hint: "Seen by the console but without agent · from how many",
        unit: "endpoints",
      },
      av_policy: { label: "Policy not applied", hint: "On at least one endpoint" },
      antispam_inactive: { label: "Protection inactive", hint: "Antispam service not active" },
      licences_over: {
        label: "More licences used than purchased",
        hint: "Licences exceeded",
      },
      m365_admin_mfa: {
        label: "Administrators without MFA",
        hint: "Admin accounts without two-factor authentication",
      },
      m365_secure_score: { label: "Low Secure Score", hint: "Below", unit: "%" },
      backup_late: { label: "Backup late", hint: "No backup for", unit: "h" },
      unifi_offline: { label: "Device offline", hint: "Console, gateway, switch or access point" },
      integration_stale: {
        label: "Data not up to date",
        hint: "No sync for · beyond that, the other alerts of the source are ignored",
        unit: "d",
      },
    },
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
 * Administration › Règles d'alerte, en 4 blocs simples (Checkmk, agents RMM, échéances,
 * intégrations).
 * Même stockage qu'avant : chaque réglage écrit les critères correspondants.
 */
export default function AdminSupervisionAlertRules() {
  const locale = useAppLocale();
  const t = COPY[locale] || (String(locale).startsWith("fr") ? COPY.fr : COPY.en);
  const familyCopy = useMemo(() => getSupervisionAlertRulesCopy(locale), [locale]);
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

  useEffect(() => setDraft(baseline), [baseline]);
  useEffect(() => {
    fetchSupportForms({ includeDisabled: false })
      .then((rows) => setForms(Array.isArray(rows) ? rows.filter((f) => f?.enabled !== false) : []))
      .catch(() => setForms([]));
  }, []);

  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const familyLabel = (key) =>
    familyCopy.getFamilyLabel(key, SUPERVISION_FAMILIES.find((f) => f.key === key)?.label || key);

  const save = async () => {
    setSaving(true);
    try {
      const data = await updateSupervisionAlertRules(normalizeRulesTree(draft, criteria, families));
      const saved = normalizeRulesTree(data.rules, criteria, families);
      invalidateSupervisionAlertRulesCache();
      applyRules?.(saved);
      setDraft(saved);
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
    <AdminPlatformShell loading={loading && !rules} loadingMessage={t.loading}>
      {dirty ? (
        <div className={s.unsavedBar} role="status">
          <Icon icon="mdi:circle-edit-outline" aria-hidden />
          <span>{t.unsaved}</span>
          {saveButton}
        </div>
      ) : null}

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
                const alertsOn = isAnyEnabled(draft, ["monitor_critical"], [family]);
                return (
                  <tr key={family} className={alertsOn ? "" : s.rowOff}>
                    <td className={s.familyCell}>
                      <Icon icon={famIcon || "mdi:devices"} aria-hidden />
                      {familyLabel(family)}
                    </td>
                    {CHECKMK_COLUMNS.map((col) => (
                      <td key={col} className={s.center}>
                        <Switch
                          checked={isAnyEnabled(draft, [col], [family])}
                          disabled={saving || (col !== "monitor_critical" && !alertsOn)}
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
          {RMM_ROWS.map(({ criterion, param }) => {
            const on = isAnyEnabled(draft, [criterion]);
            const copy = t.rmm[criterion];
            const raw = readParam(draft, criterion, param);
            const isHours = criterion === "agent_offline";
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
                <NumberField
                  value={isHours && raw != null ? Math.round(raw / 60) : raw}
                  unit={copy.unit}
                  min={isHours ? 1 : 1}
                  max={isHours ? 720 : criterion === "updates_pending" ? 500 : 100}
                  disabled={saving || !on}
                  onChange={(value) =>
                    setDraft((prev) =>
                      setParam(prev, criterion, param, isHours ? Number(value) * 60 : value),
                    )
                  }
                />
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
      <SettingsSection
        icon="mdi:puzzle-outline"
        title={t.integrationsTitle}
        description={t.integrationsHint}
      >
        <div className={s.rows}>
          {INTEGRATION_SOURCES.map(({ family, rows }) => {
            const famIcon = SUPERVISION_FAMILIES.find((f) => f.key === family)?.icon;
            const fams = [family];
            return (
              <div key={family} className={s.rows}>
                <div className={s.sourceTitle}>
                  <Icon icon={famIcon || "mdi:puzzle-outline"} aria-hidden />
                  <span>{t.sources[family]}</span>
                  {t.sourceNotes[family] ? (
                    <span className={s.sourceNote}>· {t.sourceNotes[family]}</span>
                  ) : null}
                </div>
                {rows.map(({ criterion, param, staleWindow }) => {
                  const on = isAnyEnabled(draft, [criterion], fams);
                  const copy = t.integration[criterion] || { label: criterion, hint: "" };
                  return (
                    <div key={criterion} className={`${s.row} ${on ? "" : s.rowOff}`}>
                      <Switch
                        checked={on}
                        disabled={saving}
                        onChange={(value) =>
                          setDraft((prev) => setEnabled(prev, [criterion], value, fams))
                        }
                      />
                      <span className={s.rowText}>
                        <span className={s.rowLabel}>{copy.label}</span>
                        <span className={s.rowHint}>{copy.hint}</span>
                      </span>
                      {param ? (
                        <NumberField
                          value={readParam(draft, criterion, param, fams)}
                          unit={copy.unit}
                          min={1}
                          max={
                            criterion === "m365_secure_score"
                              ? 100
                              : criterion === "backup_late"
                                ? 720
                                : criterion === "integration_stale"
                                  ? 90
                                  : 1000
                          }
                          disabled={saving || (!on && !staleWindow)}
                          onChange={(value) =>
                            setDraft((prev) => setParam(prev, criterion, param, value, fams))
                          }
                        />
                      ) : (
                        <span />
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
          <label className={s.blockForm}>
            <span>{t.blockForm}</span>
            <FormSelect
              value={readForm(draft, BLOCK_CRITERIA.integrations)}
              forms={forms}
              t={t}
              disabled={saving}
              onChange={(id) =>
                id !== undefined &&
                setDraft((prev) => setForm(prev, BLOCK_CRITERIA.integrations, id))
              }
            />
          </label>
        </div>
      </SettingsSection>
    </AdminPlatformShell>
  );
}
