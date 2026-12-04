import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  createReportTemplate,
  deleteReportTemplate,
  fetchReportTemplates,
  updateReportTemplate,
} from "../../api/reportTemplates";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { interpolate } from "../../i18n/translate";
import {
  FIELD_GROUPS,
  FIELD_TYPE_DEFS,
  createField,
  createSection,
  getFieldTypeDef,
  makeId,
  normalizeTemplate,
  templateFields,
} from "../RapportPage/custom/customReportModel";
import { getCustomReportCopy } from "../RapportPage/custom/customReportI18n";
import {
  Btn,
  BtnIcon,
  ConfirmModal,
  Field,
  Input,
  Switch,
  Textarea,
  SegmentField,
} from "./AdminUi";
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
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeSectionId, setActiveSectionId] = useState(null);
  const [selectedFieldId, setSelectedFieldId] = useState(null);
  const [pendingSelect, setPendingSelect] = useState(undefined);
  const [deleteOpen, setDeleteOpen] = useState(false);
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

  const openTemplate = useCallback((template) => {
    const next = template ? normalizeTemplate(template) : null;
    setSelectedId(next?.id || null);
    setDraft(next);
    setDirty(false);
    setActiveSectionId(next?.sections?.[0]?.id || null);
    setSelectedFieldId(null);
  }, []);

  useEffect(() => {
    load().then((list) => {
      if (list.length) openTemplate(list[0]);
    });
  }, [load, openTemplate]);

  // Changer de modèle avec des modifications en cours : confirmation.
  const requestSelect = (template) => {
    if (template?.id === selectedId) return;
    if (dirty) {
      setPendingSelect(template || null);
      return;
    }
    openTemplate(template);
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

  const handleNew = async () => {
    if (dirty) {
      setPendingSelect({ __new: true });
      return;
    }
    await createAndOpen({
      label: t.untitled,
      description: "",
      icon: TEMPLATE_ICONS[0],
      enabled: true,
      sections: [createSection(t.sectionUntitled)],
    });
  };

  const createAndOpen = async (payload) => {
    setSaving(true);
    try {
      const created = normalizeTemplate(await createReportTemplate(payload));
      setTemplates((prev) => [...prev, created]);
      openTemplate(created);
      return created;
    } catch (err) {
      toast.error(err.message || t.saveError);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async () => {
    if (!draft) return;
    const clone = normalizeTemplate(JSON.parse(JSON.stringify(draft)));
    clone.sections = clone.sections.map((section) => ({
      ...section,
      id: makeId("sec"),
      fields: section.fields.map((field) => ({ ...field, id: makeId("fld") })),
    }));
    await createAndOpen({ ...toPayload(clone), label: `${draft.label} ${t.duplicateSuffix}` });
  };

  const handleSave = async () => {
    if (!draft) return;
    if (!draft.label.trim()) {
      toast.error(t.name);
      return;
    }
    setSaving(true);
    try {
      const saved = normalizeTemplate(await updateReportTemplate(draft.id, toPayload(draft)));
      setTemplates((prev) => prev.map((tpl) => (tpl.id === saved.id ? saved : tpl)));
      setDraft(saved);
      setDirty(false);
      toast.success(t.saved);
    } catch (err) {
      toast.error(err.message || t.saveError);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await deleteReportTemplate(draft.id);
      const rest = templates.filter((tpl) => tpl.id !== draft.id);
      setTemplates(rest);
      openTemplate(rest[0] || null);
      toast.success(t.deleted);
    } catch (err) {
      toast.error(err.message || t.saveError);
    } finally {
      setSaving(false);
      setDeleteOpen(false);
    }
  };

  const confirmDiscard = async () => {
    const target = pendingSelect;
    setPendingSelect(undefined);
    setDirty(false);
    if (target?.__new) {
      await createAndOpen({
        label: t.untitled,
        description: "",
        icon: TEMPLATE_ICONS[0],
        enabled: true,
        sections: [createSection(t.sectionUntitled)],
      });
      return;
    }
    openTemplate(target);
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
                        }}
                      >
                        <Icon icon="mdi:drag-vertical" className={s.fieldGrip} aria-hidden />
                        <Icon icon={def.icon} className={s.fieldIcon} aria-hidden />
                        <span className={s.fieldText}>
                          <span className={s.fieldLabel}>
                            {field.label}
                            {field.required ? <span className={s.requiredMark}>*</span> : null}
                          </span>
                          <span className={s.fieldType}>{copy.fieldTypes[field.type]}</span>
                        </span>
                        <span className={s.fieldRowActions}>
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
              <Field label={t.defaultItems} hint={t.defaultItemsHint}>
                <Textarea
                  rows={5}
                  defaultValue={(config.items || []).join("\n")}
                  onChange={(e) =>
                    updateFieldConfig(field.id, { items: linesToList(e.target.value) })
                  }
                />
              </Field>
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

  return (
    <div className={s.root}>
      <div className={s.layout}>
        <aside className={s.list} aria-label={t.title}>
          <div className={s.listHead}>
            <div>
              <h2 className={s.listTitle}>{t.title}</h2>
              <p className={s.listIntro}>{t.intro}</p>
            </div>
            <Btn icon="mdi:plus" onClick={handleNew} disabled={saving}>
              {t.newTemplate}
            </Btn>
          </div>
          <div className={s.listScroll}>
            {loading ? (
              <p className={s.listEmpty}>…</p>
            ) : templates.length === 0 ? (
              <p className={s.listEmpty}>{t.emptyList}</p>
            ) : (
              templates.map((tpl) => {
                const current = tpl.id === selectedId;
                const fieldsCount = templateFields(current && draft ? draft : tpl).length;
                const shown = current && draft ? draft : tpl;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    className={`${s.listItem} ${current ? s.listItemActive : ""}`.trim()}
                    onClick={() => requestSelect(tpl)}
                  >
                    <span className={s.listItemIcon}>
                      <Icon icon={shown.icon} aria-hidden />
                    </span>
                    <span className={s.listItemText}>
                      <span className={s.listItemLabel}>{shown.label || t.untitled}</span>
                      <span className={s.listItemMeta}>
                        {interpolate(t.stepsSummary, { count: shown.sections.length })} ·{" "}
                        {interpolate(t.fieldCount, { count: fieldsCount })}
                      </span>
                    </span>
                    <span
                      className={`${s.statusDot} ${shown.enabled ? s.statusDotOn : ""}`.trim()}
                      title={shown.enabled ? t.active : t.inactive}
                    />
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {draft ? (
          <div className={s.editor}>
            <header className={s.editorHead}>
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
                      onChange={(e) => updateDraft((prev) => ({ ...prev, label: e.target.value }))}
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
                <div className={s.editorButtons}>
                  {dirty ? <span className={s.unsaved}>{t.unsaved}</span> : null}
                  <BtnIcon
                    icon="mdi:content-copy"
                    title={t.duplicate}
                    onClick={handleDuplicate}
                    disabled={saving}
                  />
                  <BtnIcon
                    icon="mdi:trash-can-outline"
                    variant="danger"
                    title={t.delete}
                    onClick={() => setDeleteOpen(true)}
                    disabled={saving}
                  />
                  <Btn
                    icon="mdi:content-save-outline"
                    onClick={handleSave}
                    disabled={saving || !dirty}
                  >
                    {saving ? t.saving : t.save}
                  </Btn>
                </div>
              </div>
            </header>
            <div className={s.workspace}>
              {renderPalette()}
              {renderCanvas()}
              {renderProperties()}
            </div>
          </div>
        ) : (
          <div className={s.editorEmpty}>
            <Icon icon="mdi:file-document-edit-outline" aria-hidden />
            <p>{t.emptyEditor}</p>
            <Btn icon="mdi:plus" onClick={handleNew} disabled={saving}>
              {t.newTemplate}
            </Btn>
          </div>
        )}
      </div>

      <ConfirmModal
        open={deleteOpen}
        onClose={() => !saving && setDeleteOpen(false)}
        onConfirm={handleDelete}
        title={t.deleteTitle}
        message={interpolate(t.deleteMessage, { name: draft?.label || "" })}
        icon="mdi:trash-can-outline"
        confirmLabel={t.delete}
        confirmVariant="danger"
        confirmLoading={saving}
      />
      <ConfirmModal
        open={pendingSelect !== undefined}
        onClose={() => setPendingSelect(undefined)}
        onConfirm={confirmDiscard}
        title={t.discardTitle}
        message={t.discardMessage}
        icon="mdi:alert-outline"
        confirmLabel={t.discardConfirm}
        confirmVariant="danger"
      />
    </div>
  );
}
