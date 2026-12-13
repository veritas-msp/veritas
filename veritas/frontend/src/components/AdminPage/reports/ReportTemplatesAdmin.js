import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  createReportTemplate,
  deleteReportTemplate,
  fetchReportTemplates,
  updateReportTemplate,
} from "../../../api/reporting/reportTemplates";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { interpolate } from "../../../i18n/translate";
import {
  FIELD_GROUPS,
  FIELD_TYPE_DEFS,
  createField,
  createSection,
  getFieldTypeDef,
  makeId,
  normalizeTemplate,
  templateFields,
  templateHasClient,
  conditionSourceFields,
  listModeOf,
} from "../../ReportsPage/custom/customReportModel";
import ReportConditionEditor from "./ReportConditionEditor";
import { getCustomReportCopy } from "../../ReportsPage/custom/customReportI18n";
import {
  Btn,
  BtnIcon,
  ConfirmModal,
  Field,
  Input,
  Switch,
  Textarea,
  SegmentField,
} from "../AdminUi";
import SettingsSection from "../platform/AdminGeneralSettingsSection";
import { UiKitButton } from "../../UiKit";
import layout from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import tableStyles from "../tickets/AdminTickets.module.css";
import builderStyles from "../tickets/SalesFormBuilder.module.css";
import s from "./ReportTemplatesAdmin.module.css";

const TEMPLATE_ICONS = [
  "mdi:file-document-edit-outline",
  "mdi:toolbox-outline",
  "mdi:clipboard-check-outline",
  "mdi:clipboard-search-outline",
  "mdi:wrench-outline",
  "mdi:account-hard-hat-outline",
  "mdi:server-network",
  "mdi:shield-check-outline",
  "mdi:truck-outline",
  "mdi:calendar-check-outline",
  "mdi:school-outline",
  "mdi:lan",
];

const DRAG_MIME = "application/x-veritas-report-field";

function toPayload(template) {
  return {
    label: template.label,
    description: template.description,
    icon: template.icon,
    enabled: template.enabled,
    sections: template.sections,
  };
}

function moveItem(list, from, to) {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function linesToList(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export default function ReportTemplatesAdmin() {
  const locale = useAppLocale();
  const copy = useMemo(() => getCustomReportCopy(locale), [locale]);
  const t = copy.admin;
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeSectionId, setActiveSectionId] = useState(null);
  const [selectedFieldId, setSelectedFieldId] = useState(null);
  // Étape dont on édite la condition d'affichage (panneau de droite).
  const [conditionSectionId, setConditionSectionId] = useState(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = (await fetchReportTemplates({ all: true })).map(normalizeTemplate);
      setTemplates(list);
      return list;
    } catch (err) {
      toast.error(err.message || t.loadError);
      return [];
    } finally {
      setLoading(false);
    }
  }, [t.loadError]);

  // Ouvre l'éditeur (modal) sur un modèle existant ou un brouillon non encore créé (id vide).
  const openTemplate = useCallback((template) => {
    const next = template ? normalizeTemplate(template) : null;
    setDraft(next);
    setDirty(false);
    setActiveSectionId(next?.sections?.[0]?.id || null);
    setSelectedFieldId(null);
    setConditionSectionId(null);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const closeEditor = () => {
    setDraft(null);
    setDirty(false);
    setSelectedFieldId(null);
    setConditionSectionId(null);
  };

  // Fermeture avec des modifications en cours : confirmation.
  const requestClose = () => {
    if (saving) return;
    if (dirty) {
      setDiscardOpen(true);
      return;
    }
    closeEditor();
  };

  const updateDraft = (updater) => {
    setDraft((prev) => (prev ? updater(prev) : prev));
    setDirty(true);
  };

  const updateSection = (sectionId, patch) =>
    updateDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((section) =>
        section.id === sectionId ? { ...section, ...patch } : section,
      ),
    }));

  const updateField = (fieldId, patch) =>
    updateDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((section) => ({
        ...section,
        fields: section.fields.map((field) =>
          field.id === fieldId ? { ...field, ...patch } : field,
        ),
      })),
    }));

  const updateFieldConfig = (fieldId, patch) =>
    updateDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((section) => ({
        ...section,
        fields: section.fields.map((field) =>
          field.id === fieldId
            ? { ...field, config: { ...(field.config || {}), ...patch } }
            : field,
        ),
      })),
    }));

  const fieldsInDraft = useMemo(() => templateFields(draft), [draft]);
  const usedTypes = useMemo(() => new Set(fieldsInDraft.map((f) => f.type)), [fieldsInDraft]);
  const hasClientField = usedTypes.has("client");

  const paletteState = (def) => {
    if (def.singleton && usedTypes.has(def.type)) return t.singletonUsed;
    if (def.requiresClient && !hasClientField) return t.needsClient;
    return "";
  };

  const addSection = () => {
    const section = createSection(t.sectionUntitled);
    updateDraft((prev) => ({ ...prev, sections: [...prev.sections, section] }));
    setActiveSectionId(section.id);
    setSelectedFieldId(null);
  };

  const insertField = (type, sectionId, index = null) => {
    if (!draft) return;
    const def = getFieldTypeDef(type);
    const blocked = paletteState(def);
    if (blocked) {
      toast.info(blocked);
      return;
    }
    const field = createField(type, copy.fieldTypes);
    const candidate = sectionId || activeSectionId;
    const existing = draft.sections.find((section) => section.id === candidate);
    const fallback = draft.sections[draft.sections.length - 1];
    const newSection = existing || fallback ? null : createSection(t.sectionUntitled);
    const targetId = (existing || fallback || newSection).id;
    updateDraft((prev) => ({
      ...prev,
      sections: (newSection ? [...prev.sections, newSection] : prev.sections).map((section) => {
        if (section.id !== targetId) return section;
        const fields = [...section.fields];
        fields.splice(index == null ? fields.length : index, 0, field);
        return { ...section, fields };
      }),
    }));
    setActiveSectionId(targetId);
    setSelectedFieldId(field.id);
  };

  const moveField = (fieldId, targetSectionId, targetIndex) =>
    updateDraft((prev) => {
      let moving = null;
      const stripped = prev.sections.map((section) => {
        const idx = section.fields.findIndex((f) => f.id === fieldId);
        if (idx === -1) return section;
        moving = section.fields[idx];
        return { ...section, fields: section.fields.filter((f) => f.id !== fieldId) };
      });
      if (!moving) return prev;
      return {
        ...prev,
        sections: stripped.map((section) => {
          if (section.id !== targetSectionId) return section;
          const fields = [...section.fields];
          const at = targetIndex == null ? fields.length : Math.min(targetIndex, fields.length);
          fields.splice(at, 0, moving);
          return { ...section, fields };
        }),
      };
    });

  const removeField = (fieldId) => {
    updateDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((section) => ({
        ...section,
        fields: section.fields.filter((field) => field.id !== fieldId),
      })),
    }));
    if (selectedFieldId === fieldId) setSelectedFieldId(null);
  };

  const shiftField = (sectionId, index, delta) =>
    updateDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((section) =>
        section.id === sectionId
          ? { ...section, fields: moveItem(section.fields, index, index + delta) }
          : section,
      ),
    }));

  const shiftSection = (index, delta) =>
    updateDraft((prev) => ({ ...prev, sections: moveItem(prev.sections, index, index + delta) }));

  const removeSection = (sectionId) => {
    updateDraft((prev) => ({
      ...prev,
      sections: prev.sections.filter((section) => section.id !== sectionId),
    }));
    if (activeSectionId === sectionId) setActiveSectionId(null);
  };

  // Glisser-déposer : depuis la palette (nouveau champ) ou un champ existant (déplacement).
  const handleDragStart = (event, payload) => {
    event.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
    event.dataTransfer.setData("text/plain", payload.type || payload.fieldId || "");
    event.dataTransfer.effectAllowed = payload.fieldId ? "move" : "copy";
  };

  const handleDrop = (event, sectionId, index = null) => {
    event.preventDefault();
    event.stopPropagation();
    setDropTarget(null);
    let payload = null;
    try {
      payload = JSON.parse(event.dataTransfer.getData(DRAG_MIME) || "null");
    } catch {
      payload = null;
    }
    if (!payload) return;
    if (payload.fieldId) moveField(payload.fieldId, sectionId, index);
    else if (payload.type) insertField(payload.type, sectionId, index);
  };

  const allowDrop = (event, key) => {
    if (!Array.from(event.dataTransfer.types || []).includes(DRAG_MIME)) return;
    event.preventDefault();
    if (dropTarget !== key) setDropTarget(key);
  };

  const handleNew = () => {
    openTemplate({
      id: "",
      label: t.untitled,
      description: "",
      icon: TEMPLATE_ICONS[0],
      enabled: true,
      sections: [createSection(t.sectionUntitled)],
    });
    setDirty(true);
  };

  const handleDuplicate = async (template) => {
    const source = normalizeTemplate(JSON.parse(JSON.stringify(template)));
    source.sections = source.sections.map((section) => ({
      ...section,
      id: makeId("sec"),
      fields: section.fields.map((field) => ({ ...field, id: makeId("fld") })),
    }));
    setSaving(true);
    try {
      const created = normalizeTemplate(
        await createReportTemplate({
          ...toPayload(source),
          label: `${template.label} ${t.duplicateSuffix}`,
        }),
      );
      setTemplates((prev) => [...prev, created]);
      toast.success(t.saved);
    } catch (err) {
      toast.error(err.message || t.saveError);
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (!draft) return;
    if (!draft.label.trim()) {
      toast.error(t.name);
      return;
    }
    setSaving(true);
    try {
      const isNew = !draft.id;
      const saved = normalizeTemplate(
        isNew
          ? await createReportTemplate(toPayload(draft))
          : await updateReportTemplate(draft.id, toPayload(draft)),
      );
      setTemplates((prev) =>
        isNew ? [...prev, saved] : prev.map((tpl) => (tpl.id === saved.id ? saved : tpl)),
      );
      toast.success(t.saved);
      closeEditor();
    } catch (err) {
      toast.error(err.message || t.saveError);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await deleteReportTemplate(deleteTarget.id);
      setTemplates((prev) => prev.filter((tpl) => tpl.id !== deleteTarget.id));
      if (draft?.id === deleteTarget.id) closeEditor();
      toast.success(t.deleted);
    } catch (err) {
      toast.error(err.message || t.saveError);
    } finally {
      setSaving(false);
      setDeleteTarget(null);
    }
  };

  const selectedField = fieldsInDraft.find((field) => field.id === selectedFieldId) || null;

  const renderPalette = () => (
    <aside className={s.palette} aria-label={t.palette}>
      <div className={s.columnHead}>
        <h3 className={s.columnTitle}>{t.palette}</h3>
        <p className={s.columnHint}>{t.paletteHint}</p>
      </div>
      <div className={s.paletteScroll}>
        {FIELD_GROUPS.map((group) => (
          <div key={group} className={s.paletteGroup}>
            <span className={s.paletteGroupTitle}>{copy.groups[group]}</span>
            {FIELD_TYPE_DEFS.filter((def) => def.group === group).map((def) => {
              const blocked = paletteState(def);
              return (
                <button
                  key={def.type}
                  type="button"
                  className={`${s.paletteItem} ${blocked ? s.paletteItemBlocked : ""}`.trim()}
                  draggable={!blocked}
                  onDragStart={(event) => handleDragStart(event, { type: def.type })}
                  onClick={() => insertField(def.type)}
                  title={blocked || copy.fieldTypeHints[def.type] || copy.fieldTypes[def.type]}
                  aria-disabled={Boolean(blocked) || undefined}
                >
                  <Icon icon={def.icon} className={s.paletteItemIcon} aria-hidden />
                  <span className={s.paletteItemLabel}>{copy.fieldTypes[def.type]}</span>
                  <Icon icon="mdi:plus" className={s.paletteItemAdd} aria-hidden />
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </aside>
  );

  const renderCanvas = () => (
    <section className={s.canvas} aria-label={t.steps}>
      <div className={s.columnHead}>
        <h3 className={s.columnTitle}>{t.steps}</h3>
        <p className={s.columnHint}>
          {interpolate(t.stepsSummary, { count: draft.sections.length })}
        </p>
      </div>
      <div className={s.canvasScroll}>
        {draft.sections.map((section, sectionIndex) => {
          const active = section.id === activeSectionId;
          return (
            <div
              key={section.id}
              className={`${s.sectionCard} ${active ? s.sectionCardActive : ""} ${
                dropTarget === `sec-${section.id}` ? s.sectionCardDrop : ""
              }`.trim()}
              onClick={() => setActiveSectionId(section.id)}
              onDragOver={(event) => allowDrop(event, `sec-${section.id}`)}
              onDragLeave={() => setDropTarget(null)}
              onDrop={(event) => handleDrop(event, section.id)}
            >
              <header className={s.sectionHead}>
                <span className={s.sectionIndex}>{sectionIndex + 1}</span>
                <div className={s.sectionHeadInputs}>
                  <input
                    className={s.sectionTitleInput}
                    value={section.title}
                    onChange={(e) => updateSection(section.id, { title: e.target.value })}
                    placeholder={t.sectionTitle}
                    aria-label={t.sectionTitle}
                  />
                  <input
                    className={s.sectionDescInput}
                    value={section.description}
                    onChange={(e) => updateSection(section.id, { description: e.target.value })}
                    placeholder={t.sectionDescription}
                    aria-label={t.sectionDescription}
                  />
                </div>
                <div className={s.sectionActions}>
                  <span
                    className={section.visibleWhen ? s.sectionConditionOn : undefined}
                    onClick={(e) => e.stopPropagation()}
                    role="presentation"
                  >
                    <BtnIcon
                      icon="mdi:source-branch"
                      title={t.conditions.sectionButton}
                      onClick={() => {
                        setActiveSectionId(section.id);
                        setSelectedFieldId(null);
                        setConditionSectionId(section.id);
                      }}
                    />
                  </span>
                  <BtnIcon
                    icon="mdi:arrow-up"
                    title={t.moveUp}
                    disabled={sectionIndex === 0}
                    onClick={() => shiftSection(sectionIndex, -1)}
                  />
                  <BtnIcon
                    icon="mdi:arrow-down"
                    title={t.moveDown}
                    disabled={sectionIndex === draft.sections.length - 1}
                    onClick={() => shiftSection(sectionIndex, 1)}
                  />
                  <BtnIcon
                    icon="mdi:trash-can-outline"
                    variant="danger"
                    title={t.removeSection}
                    onClick={() => removeSection(section.id)}
                  />
                </div>
              </header>
              {section.fields.length === 0 ? (
                <p className={s.sectionEmpty}>{t.sectionEmpty}</p>
              ) : (
                <ul className={s.fieldList}>
                  {section.fields.map((field, fieldIndex) => {
                    const def = getFieldTypeDef(field.type);
                    const selected = field.id === selectedFieldId;
                    return (
                      <li
                        key={field.id}
                        className={`${s.fieldRow} ${selected ? s.fieldRowSelected : ""} ${
                          dropTarget === `fld-${field.id}` ? s.fieldRowDrop : ""
                        } ${field.width === "half" ? s.fieldRowHalf : ""}`.trim()}
                        draggable
                        onDragStart={(event) => handleDragStart(event, { fieldId: field.id })}
                        onDragOver={(event) => allowDrop(event, `fld-${field.id}`)}
                        onDrop={(event) => handleDrop(event, section.id, fieldIndex)}
                        onClick={(event) => {
                          event.stopPropagation();
                          setActiveSectionId(section.id);
                          setSelectedFieldId(field.id);
                          setConditionSectionId(null);
                        }}
                      >
                        <Icon icon="mdi:drag-vertical" className={s.fieldGrip} aria-hidden />
                        <Icon icon={def.icon} className={s.fieldIcon} aria-hidden />
                        <span className={s.fieldText}>
                          <span className={s.fieldLabel}>
                            {field.label}
                            {field.required ? <span className={s.requiredMark}>*</span> : null}
                          </span>
                          <span className={s.fieldType}>
                            {copy.fieldTypes[field.type]}
                            {field.visibleWhen ? (
                              <span className={s.conditionBadge} title={t.conditions.badge}>
                                <Icon icon="mdi:source-branch" aria-hidden />
                              </span>
                            ) : null}
                          </span>
                        </span>
                        <span className={s.fieldRowActions}>
                          {field.type !== "info" ? (
                            <span
                              className={field.required ? s.requiredToggleOn : s.requiredToggle}
                              onClick={(e) => e.stopPropagation()}
                              role="presentation"
                            >
                              <BtnIcon
                                icon="mdi:asterisk"
                                title={t.toggleRequired}
                                onClick={() => updateField(field.id, { required: !field.required })}
                              />
                            </span>
                          ) : null}
                          <BtnIcon
                            icon="mdi:arrow-up"
                            title={t.moveUp}
                            disabled={fieldIndex === 0}
                            onClick={() => shiftField(section.id, fieldIndex, -1)}
                          />
                          <BtnIcon
                            icon="mdi:arrow-down"
                            title={t.moveDown}
                            disabled={fieldIndex === section.fields.length - 1}
                            onClick={() => shiftField(section.id, fieldIndex, 1)}
                          />
                          <BtnIcon
                            icon="mdi:close"
                            variant="danger"
                            title={t.removeField}
                            onClick={() => removeField(field.id)}
                          />
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
        <button type="button" className={s.addSectionBtn} onClick={addSection}>
          <Icon icon="mdi:plus" aria-hidden />
          {t.addSection}
        </button>
      </div>
    </section>
  );

  const renderProperties = () => {
    const field = selectedField;
    const config = field?.config || {};
    const def = field ? getFieldTypeDef(field.type) : null;
    const conditionSection =
      !field && conditionSectionId
        ? draft.sections.find((section) => section.id === conditionSectionId) || null
        : null;
    if (conditionSection) {
      return (
        <aside className={s.properties} aria-label={t.properties}>
          <div className={s.columnHead}>
            <h3 className={s.columnTitle}>{t.properties}</h3>
            <p className={s.columnHint}>
              <Icon icon="mdi:source-branch" aria-hidden />{" "}
              {interpolate(t.conditions.sectionTitle, { title: conditionSection.title })}
            </p>
          </div>
          <div className={s.propertiesScroll} key={conditionSection.id}>
            <ReportConditionEditor
              visibleWhen={conditionSection.visibleWhen}
              sources={conditionSourceFields(draft, { sectionId: conditionSection.id })}
              onChange={(visibleWhen) => updateSection(conditionSection.id, { visibleWhen })}
              copy={copy}
              hint={t.conditions.sectionHint}
            />
          </div>
        </aside>
      );
    }
    return (
      <aside className={s.properties} aria-label={t.properties}>
        <div className={s.columnHead}>
          <h3 className={s.columnTitle}>{t.properties}</h3>
          {field ? (
            <p className={s.columnHint}>
              <Icon icon={def.icon} aria-hidden /> {copy.fieldTypes[field.type]}
            </p>
          ) : null}
        </div>
        {!field ? (
          <div className={s.propertiesEmpty}>
            <Icon icon="mdi:cursor-default-click-outline" aria-hidden />
            <p>{t.noSelection}</p>
          </div>
        ) : (
          <div className={s.propertiesScroll} key={field.id}>
            <Field label={t.label}>
              <Input
                value={field.label}
                onChange={(e) => updateField(field.id, { label: e.target.value })}
                maxLength={200}
              />
            </Field>
            {field.type !== "info" ? (
              <Switch
                checked={field.required}
                onChange={(checked) => updateField(field.id, { required: checked })}
                label={t.required}
              />
            ) : null}
            <SegmentField
              label={t.width}
              value={field.width}
              onChange={(value) => updateField(field.id, { width: value })}
              options={[
                { value: "half", label: t.widthHalf },
                { value: "full", label: t.widthFull },
              ]}
            />
            {["text", "textarea", "number", "email", "phone"].includes(field.type) ? (
              <Field label={t.placeholder}>
                <Input
                  value={field.placeholder}
                  onChange={(e) => updateField(field.id, { placeholder: e.target.value })}
                  maxLength={200}
                />
              </Field>
            ) : null}
            {def.options ? (
              <Field label={t.options} hint={t.optionsHint}>
                <Textarea
                  rows={5}
                  defaultValue={field.options.join("\n")}
                  onChange={(e) => updateField(field.id, { options: linesToList(e.target.value) })}
                />
              </Field>
            ) : null}
            {field.type === "rating" ? (
              <SegmentField
                label={t.ratingMax}
                value={String(config.max || 5)}
                onChange={(value) => updateFieldConfig(field.id, { max: Number(value) })}
                options={[3, 4, 5, 10].map((n) => ({ value: String(n), label: String(n) }))}
              />
            ) : null}
            {field.type === "photos" ? (
              <Field label={t.maxPhotos}>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={config.maxPhotos || 8}
                  onChange={(e) =>
                    updateFieldConfig(field.id, {
                      maxPhotos: Math.min(20, Math.max(1, Number(e.target.value) || 1)),
                    })
                  }
                />
              </Field>
            ) : null}
            {field.type === "operations" || field.type === "checklist" ? (
              <>
                <SegmentField
                  label={t.listMode}
                  hint={t.listModeHint[listModeOf(field)]}
                  value={listModeOf(field)}
                  onChange={(value) => updateFieldConfig(field.id, { listMode: value })}
                  options={[
                    { value: "free", label: t.listFree },
                    { value: "fixed", label: t.listFixed },
                    { value: "mixed", label: t.listMixed },
                  ]}
                />
                {listModeOf(field) !== "free" ? (
                  <Field label={t.presetItems} hint={t.defaultItemsHint}>
                    <Textarea
                      rows={6}
                      defaultValue={(config.items || []).join("\n")}
                      onChange={(e) =>
                        updateFieldConfig(field.id, { items: linesToList(e.target.value) })
                      }
                    />
                  </Field>
                ) : null}
              </>
            ) : null}
            {field.type === "checklist" && field.required ? (
              <SegmentField
                label={t.requireMode}
                value={config.requireMode === "all" ? "all" : "any"}
                onChange={(value) => updateFieldConfig(field.id, { requireMode: value })}
                options={[
                  { value: "any", label: t.requireAny },
                  { value: "all", label: t.requireAll },
                ]}
              />
            ) : null}
            {field.type === "info" ? (
              <Field label={t.infoText}>
                <Textarea
                  rows={6}
                  value={config.text || ""}
                  onChange={(e) => updateFieldConfig(field.id, { text: e.target.value })}
                />
              </Field>
            ) : null}
            {field.type === "date" || field.type === "datetime" ? (
              <Switch
                checked={config.defaultToday !== false}
                onChange={(checked) => updateFieldConfig(field.id, { defaultToday: checked })}
                label={t.defaultToday}
              />
            ) : null}
            {field.type === "technician" ? (
              <Switch
                checked={config.defaultCurrentUser !== false}
                onChange={(checked) => updateFieldConfig(field.id, { defaultCurrentUser: checked })}
                label={t.defaultCurrentUser}
              />
            ) : null}
            {field.type === "signature" ? (
              <>
                <Field label={t.signerLabel}>
                  <Input
                    value={config.signerLabel || ""}
                    placeholder={t.signerLabelPlaceholder}
                    onChange={(e) => updateFieldConfig(field.id, { signerLabel: e.target.value })}
                    maxLength={120}
                  />
                </Field>
                <Switch
                  checked={config.showName !== false}
                  onChange={(checked) => updateFieldConfig(field.id, { showName: checked })}
                  label={t.showName}
                />
              </>
            ) : null}
            {field.type === "ticket" ? (
              <Switch
                checked={config.followUp !== false}
                onChange={(checked) => updateFieldConfig(field.id, { followUp: checked })}
                label={t.followUp}
              />
            ) : null}
            {field.type !== "info" ? (
              <Field label={t.help}>
                <Input
                  value={field.help}
                  placeholder={t.helpPlaceholder}
                  onChange={(e) => updateField(field.id, { help: e.target.value })}
                  maxLength={500}
                />
              </Field>
            ) : null}
            <ReportConditionEditor
              visibleWhen={field.visibleWhen}
              sources={conditionSourceFields(draft, { fieldId: field.id })}
              onChange={(visibleWhen) => updateField(field.id, { visibleWhen })}
              copy={copy}
            />
            <Btn
              variant="danger"
              icon="mdi:trash-can-outline"
              onClick={() => removeField(field.id)}
            >
              {t.removeField}
            </Btn>
          </div>
        )}
      </aside>
    );
  };

  const fieldTotal = draft ? templateFields(draft).length : 0;

  const renderEditorModal = () =>
    createPortal(
      <div className={layout.overlay} onClick={requestClose} role="presentation">
        <div
          className={`${layout.shell} ${builderStyles.builderShellWide}`}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-template-modal-title"
        >
          <div className={layout.accentBar} aria-hidden />
          <header className={layout.header}>
            <div className={layout.headerMain}>
              <div className={layout.headerIconWrap} aria-hidden>
                <Icon icon={draft.icon || "mdi:file-document-edit-outline"} />
              </div>
              <div className={layout.headerText}>
                <p className={layout.eyebrow}>{t.eyebrow}</p>
                <h2 className={layout.title} id="report-template-modal-title">
                  {draft.id ? draft.label || t.untitled : t.newTitle}
                </h2>
                <p className={layout.subtitle}>{draft.id ? t.editSubtitle : t.newSubtitle}</p>
              </div>
            </div>
            <UiKitButton
              type="button"
              square
              variant="secondary"
              className={layout.closeBtn}
              onClick={requestClose}
              disabled={saving}
              aria-label={t.close}
              icon="mdi:close"
            />
          </header>

          <div className={s.modalBody}>
            <div className={s.editor}>
              <div className={s.editorHead}>
                <div className={s.editorMeta}>
                  <div className={s.iconPicker} role="radiogroup" aria-label={t.icon}>
                    {TEMPLATE_ICONS.map((icon) => (
                      <button
                        key={icon}
                        type="button"
                        role="radio"
                        aria-checked={draft.icon === icon}
                        className={`${s.iconChoice} ${draft.icon === icon ? s.iconChoiceActive : ""}`.trim()}
                        onClick={() => updateDraft((prev) => ({ ...prev, icon }))}
                      >
                        <Icon icon={icon} aria-hidden />
                      </button>
                    ))}
                  </div>
                  <div className={s.editorFields}>
                    <Field label={t.name}>
                      <Input
                        value={draft.label}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, label: e.target.value }))
                        }
                        maxLength={160}
                      />
                    </Field>
                    <Field label={t.description}>
                      <Input
                        value={draft.description}
                        placeholder={t.descriptionPlaceholder}
                        onChange={(e) =>
                          updateDraft((prev) => ({ ...prev, description: e.target.value }))
                        }
                        maxLength={300}
                      />
                    </Field>
                  </div>
                </div>
                <div className={s.editorActions}>
                  <Switch
                    checked={draft.enabled}
                    onChange={(checked) => updateDraft((prev) => ({ ...prev, enabled: checked }))}
                    label={t.enabled}
                  />
                </div>
              </div>
              <div className={s.workspace}>
                {renderPalette()}
                {renderCanvas()}
                {renderProperties()}
              </div>
            </div>
          </div>

          <footer className={layout.footer}>
            <span className={layout.footerHint}>
              {interpolate(t.stepsSummary, { count: draft.sections.length })} ·{" "}
              {interpolate(t.fieldCount, { count: fieldTotal })} ·{" "}
              {draft.enabled ? t.active : t.inactive}
              {dirty && draft.id ? (
                <>
                  {" "}
                  <span className={s.unsaved}>{t.unsaved}</span>
                </>
              ) : null}
            </span>
            <div className={layout.footerActions}>
              <UiKitButton
                type="button"
                variant="secondary"
                onClick={requestClose}
                disabled={saving}
              >
                {t.close}
              </UiKitButton>
              <UiKitButton
                type="button"
                variant="primary"
                onClick={handleSave}
                disabled={saving || (!dirty && Boolean(draft.id))}
                icon={saving ? undefined : draft.id ? "mdi:content-save-outline" : "mdi:check"}
              >
                {saving ? t.saving : draft.id ? t.save : t.createTemplate}
              </UiKitButton>
            </div>
          </footer>
        </div>
      </div>,
      document.getElementById("modal-root") || document.body,
    );

  return (
    <>
      <SettingsSection
        title={t.title}
        description={t.intro}
        icon="mdi:file-document-edit-outline"
        action={
          <Btn icon="mdi:plus" onClick={handleNew} disabled={saving}>
            {t.newTemplate}
          </Btn>
        }
      >
        <div className={tableStyles.userTableWrapper}>
          <table className={`${tableStyles.userTable} ${tableStyles.clientTable}`}>
            <thead>
              <tr>
                <th>{t.colTemplate}</th>
                <th>{t.colSteps}</th>
                <th>{t.colFields}</th>
                <th>{t.colClient}</th>
                <th>{t.colActive}</th>
                <th style={{ textAlign: "right" }}>{t.colActions}</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className={s.tableEmpty}>
                    …
                  </td>
                </tr>
              ) : null}
              {!loading && templates.length === 0 ? (
                <tr>
                  <td colSpan={6} className={s.tableEmpty}>
                    {t.emptyList}
                  </td>
                </tr>
              ) : null}
              {!loading &&
                templates.map((tpl) => (
                  <tr
                    key={tpl.id}
                    className={`${tableStyles.userRow} ${s.tableRow}`}
                    onClick={() => openTemplate(tpl)}
                  >
                    <td>
                      <span className={s.tableName}>
                        <Icon icon={tpl.icon} aria-hidden />
                        <span className={s.tableNameText}>
                          <strong>{tpl.label || t.untitled}</strong>
                          {tpl.description ? <small>{tpl.description}</small> : null}
                        </span>
                      </span>
                    </td>
                    <td>{tpl.sections.length}</td>
                    <td>{templateFields(tpl).length}</td>
                    <td>{templateHasClient(tpl) ? t.yes : t.no}</td>
                    <td>
                      <span
                        className={`${s.statusDot} ${tpl.enabled ? s.statusDotOn : ""}`.trim()}
                        aria-hidden
                      />{" "}
                      {tpl.enabled ? t.yes : t.no}
                    </td>
                    <td style={{ textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: "inline-flex", gap: "0.25rem" }}>
                        <button
                          type="button"
                          className={tableStyles.actionButton}
                          title={t.edit}
                          onClick={() => openTemplate(tpl)}
                        >
                          <Icon icon="mdi:pencil-outline" />
                        </button>
                        <button
                          type="button"
                          className={tableStyles.actionButton}
                          title={t.duplicate}
                          onClick={() => handleDuplicate(tpl)}
                          disabled={saving}
                        >
                          <Icon icon="mdi:content-copy" />
                        </button>
                        <button
                          type="button"
                          className={`${tableStyles.actionButton} ${tableStyles.danger}`}
                          title={t.delete}
                          onClick={() => setDeleteTarget(tpl)}
                          disabled={saving}
                        >
                          <Icon icon="mdi:delete-outline" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </SettingsSection>

      {draft ? renderEditorModal() : null}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => !saving && setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={t.deleteTitle}
        message={interpolate(t.deleteMessage, { name: deleteTarget?.label || "" })}
        icon="mdi:trash-can-outline"
        confirmLabel={t.delete}
        confirmVariant="danger"
        confirmLoading={saving}
      />
      <ConfirmModal
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        onConfirm={() => {
          setDiscardOpen(false);
          closeEditor();
        }}
        title={t.discardTitle}
        message={t.discardMessage}
        icon="mdi:alert-outline"
        confirmLabel={t.discardConfirm}
        confirmVariant="danger"
      />
    </>
  );
}
