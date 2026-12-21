import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { createProject, getProjectCategories, updateProject } from "../../api/projects";
import { fetchClientsList } from "../../api/clients/clients";
import { fetchUsers } from "../../api/platform/users";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { toDateInputValue } from "../../utils/dateInputValue";
import { CloseIcon } from "../Misc/Icons/AppIcons";
import {
  UiKitModalNavSectionButton,
  uiKitLayoutsStyles as kit,
  useFinderNavIndicator,
} from "../UiKit";
import formStyles from "../EnterprisesPage/EnterpriseFormModal.module.css";
import styles from "./Projects.module.css";
import { formatProjects, getProjectsCopy, PROJECT_STATUS_ORDER } from "./projectsI18n";
import { userDisplayName } from "./projectUtils";
import {
  DEFAULT_PROJECT_ICON,
  PROJECT_COLOR_KEYS,
  PROJECT_ICONS,
  projectToneClass,
} from "./projectAppearance";

const FORM_SECTIONS = [
  { id: "general", icon: "mdi:briefcase-variant-outline" },
  { id: "appearance", icon: "mdi:palette-outline" },
  { id: "planning", icon: "mdi:calendar-range" },
  { id: "budget", icon: "mdi:cash-clock" },
  { id: "portal", icon: "mdi:account-eye-outline" },
];

function clientLabel(client) {
  if (!client) return "";
  return client.name || client.nom || `Client #${client.id}`;
}

function buildForm(project, initialValues) {
  const source = project || initialValues || {};
  return {
    client_id: source.client_id != null ? String(source.client_id) : "",
    name: source.name || "",
    description: source.description || "",
    status: source.status || "en_preparation",
    referent_id: source.referent_id || "",
    start_date: toDateInputValue(source.start_date) || "",
    end_date: toDateInputValue(source.end_date) || "",
    budget_hours: source.budget_hours != null ? String(source.budget_hours) : "",
    budget_amount: source.budget_amount != null ? String(source.budget_amount) : "",
    visible_to_client: source.visible_to_client !== false,
    icon: source.icon || "",
    color: source.color || "",
    category: source.category || "",
    default_steps: true,
  };
}

/**
 * Create or edit a project. Saves itself and hands the saved project to `onSaved`.
 * From a ticket, pass `sourceTicket` ({ id, ticket_number }) and prefill `initialValues`.
 */
export default function ProjectFormModal({
  open,
  onClose,
  project = null,
  initialValues = null,
  sourceTicket = null,
  lockClient = false,
  clients: clientsProp = null,
  onSaved,
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => getProjectsCopy(locale), [locale]);
  const t = copy.form;
  const isEditing = Boolean(project?.id);
  const [form, setForm] = useState(() => buildForm(project, initialValues));
  const [clients, setClients] = useState(() => (Array.isArray(clientsProp) ? clientsProp : []));
  const [users, setUsers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [clientSearch, setClientSearch] = useState("");
  const [clientDropdownOpen, setClientDropdownOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeSection, setActiveSection] = useState("general");
  const { trackRef: navTrackRef, indicator: navIndicator } = useFinderNavIndicator([
    activeSection,
    open,
  ]);
  const clientBoxRef = useRef(null);
  const clientLocked = lockClient || isEditing || Boolean(sourceTicket?.id);

  useEffect(() => {
    if (!open) return;
    setForm(buildForm(project, initialValues));
    setClientDropdownOpen(false);
    setSaving(false);
    setActiveSection("general");
    // Only reset when the modal opens or the edited project changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project?.id]);

  useEffect(() => {
    if (Array.isArray(clientsProp)) setClients(clientsProp);
  }, [clientsProp]);

  useEffect(() => {
    if (!open || clientLocked || Array.isArray(clientsProp)) return undefined;
    const controller = new AbortController();
    fetchClientsList({ signal: controller.signal })
      .then((data) => setClients(Array.isArray(data) ? data : []))
      .catch(() => {});
    return () => controller.abort();
  }, [open, clientLocked, clientsProp]);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    fetchUsers({ signal: controller.signal })
      .then((data) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.users) ? data.users : [];
        setUsers(list.filter((user) => user?.id));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    getProjectCategories({ signal: controller.signal })
      .then(setCategories)
      .catch(() => {});
    return () => controller.abort();
  }, [open]);

  const selectedClient = useMemo(
    () => clients.find((client) => String(client.id) === String(form.client_id)) || null,
    [clients, form.client_id],
  );

  useEffect(() => {
    if (!open) return;
    const fallback = initialValues?.client_name || project?.client_name || "";
    setClientSearch(selectedClient ? clientLabel(selectedClient) : fallback);
  }, [open, selectedClient, initialValues?.client_name, project?.client_name]);

  useEffect(() => {
    if (!clientDropdownOpen) return undefined;
    const onDown = (event) => {
      if (clientBoxRef.current && !clientBoxRef.current.contains(event.target)) {
        setClientDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [clientDropdownOpen]);

  const filteredClients = useMemo(() => {
    const query = clientSearch.trim().toLowerCase();
    const list = query
      ? clients.filter((client) => clientLabel(client).toLowerCase().includes(query))
      : clients;
    return list.slice(0, 50);
  }, [clients, clientSearch]);

  const sortedUsers = useMemo(
    () =>
      [...users].sort((a, b) =>
        userDisplayName(a).localeCompare(userDisplayName(b), locale, { sensitivity: "base" }),
      ),
    [users, locale],
  );

  if (!open) return null;

  const patch = (next) => setForm((prev) => ({ ...prev, ...next }));

  const handleSubmit = async (event) => {
    event?.preventDefault?.();
    if (saving) return;
    if (!form.client_id || !form.name.trim()) {
      setActiveSection("general");
      toast.error(t.requiredFields);
      return;
    }
    if (form.start_date && form.end_date && form.end_date < form.start_date) {
      setActiveSection("planning");
      toast.error(t.dateOrder);
      return;
    }
    const payload = {
      name: form.name.trim(),
      description: form.description,
      referent_id: form.referent_id || null,
      start_date: form.start_date || null,
      end_date: form.end_date || null,
      budget_hours: form.budget_hours.trim() === "" ? null : form.budget_hours.trim(),
      budget_amount: form.budget_amount.trim() === "" ? null : form.budget_amount.trim(),
      visible_to_client: form.visible_to_client,
      icon: form.icon || null,
      color: form.color || null,
      category: form.category.trim() || null,
    };
    setSaving(true);
    try {
      let saved;
      if (isEditing) {
        saved = await updateProject(project.id, { ...payload, status: form.status });
        toast.success(t.updated);
      } else {
        saved = await createProject({
          ...payload,
          client_id: form.client_id,
          default_steps: form.default_steps,
          source_ticket_id: sourceTicket?.id || undefined,
          locale,
        });
        toast.success(t.created);
      }
      onSaved?.(saved);
      onClose?.();
    } catch (error) {
      if (error?.code === "TICKET_ALREADY_LINKED") toast.error(t.ticketAlreadyLinked);
      else toast.error(error?.message || t.saveError);
    } finally {
      setSaving(false);
    }
  };

  const fieldId = (key) => `project-form-${key}`;

  const sectionDone = {
    general: Boolean(form.client_id && form.name.trim()),
    appearance: Boolean(form.icon || form.color || form.category.trim()),
    planning: Boolean(form.referent_id || form.start_date || form.end_date),
    budget: Boolean(form.budget_hours.trim() || form.budget_amount.trim()),
    portal: false,
  };

  const toggleRow = (key, label, hint, checked, onChange) => (
    <div className={styles.toggleRow}>
      <div className={styles.toggleCopy}>
        <span className={styles.toggleLabel}>{label}</span>
        <span className={styles.toggleHint}>{hint}</span>
      </div>
      <label className={formStyles.switchWrap}>
        <input
          id={fieldId(key)}
          type="checkbox"
          className={formStyles.switchInput}
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-label={label}
        />
        <span className={formStyles.switchTrack} aria-hidden>
          <span className={formStyles.switchThumb} />
        </span>
      </label>
    </div>
  );

  let sectionContent = null;
  if (activeSection === "general") {
    sectionContent = (
      <div className={formStyles.fieldStack}>
        <div className={formStyles.field}>
          <label
            className={`${formStyles.label} ${formStyles.labelRequired}`}
            htmlFor={fieldId("client")}
          >
            {t.client}
          </label>
          {clientLocked ? (
            <input
              id={fieldId("client")}
              className={formStyles.input}
              value={clientSearch || "—"}
              readOnly
              disabled
            />
          ) : (
            <div className={formStyles.autocomplete} ref={clientBoxRef}>
              <input
                id={fieldId("client")}
                className={formStyles.input}
                value={clientSearch}
                placeholder={t.clientPlaceholder}
                autoComplete="off"
                onFocus={() => setClientDropdownOpen(true)}
                onChange={(event) => {
                  setClientSearch(event.target.value);
                  setClientDropdownOpen(true);
                  if (form.client_id) patch({ client_id: "" });
                }}
              />
              {clientDropdownOpen ? (
                <div className={formStyles.dropdown} role="listbox">
                  {filteredClients.length === 0 ? (
                    <div className={formStyles.dropdownEmpty}>{t.noClientFound}</div>
                  ) : (
                    filteredClients.map((client) => (
                      <button
                        key={client.id}
                        type="button"
                        role="option"
                        aria-selected={String(client.id) === String(form.client_id)}
                        className={`${formStyles.dropdownOption} ${String(client.id) === String(form.client_id) ? formStyles.dropdownOptionSelected : ""}`.trim()}
                        onClick={() => {
                          patch({ client_id: String(client.id) });
                          setClientSearch(clientLabel(client));
                          setClientDropdownOpen(false);
                        }}
                      >
                        {clientLabel(client)}
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className={formStyles.field}>
          <label
            className={`${formStyles.label} ${formStyles.labelRequired}`}
            htmlFor={fieldId("name")}
          >
            {t.name}
          </label>
          <input
            id={fieldId("name")}
            className={formStyles.input}
            value={form.name}
            maxLength={255}
            placeholder={t.namePlaceholder}
            onChange={(event) => patch({ name: event.target.value })}
            autoFocus={!isEditing}
          />
        </div>

        {isEditing ? (
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor={fieldId("status")}>
              {t.status}
            </label>
            <select
              id={fieldId("status")}
              className={formStyles.input}
              value={form.status}
              onChange={(event) => patch({ status: event.target.value })}
            >
              {PROJECT_STATUS_ORDER.map((status) => (
                <option key={status} value={status}>
                  {copy.statuses[status]}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor={fieldId("description")}>
            {t.description}
          </label>
          <textarea
            id={fieldId("description")}
            className={`${formStyles.input} ${styles.textarea}`.trim()}
            value={form.description}
            rows={6}
            placeholder={t.descriptionPlaceholder}
            onChange={(event) => patch({ description: event.target.value })}
          />
        </div>
      </div>
    );
  } else if (activeSection === "appearance") {
    const previewProject = { icon: form.icon, color: form.color };
    const categoryQuery = form.category.trim().toLowerCase();
    const suggestions = categories
      .filter((entry) => entry?.name && entry.name.toLowerCase() !== categoryQuery)
      .slice(0, 12);
    sectionContent = (
      <div className={formStyles.fieldStack}>
        <div className={styles.appearancePreview}>
          <span className={styles.blockLabel}>{t.preview}</span>
          <span className={styles.appearancePreviewRow}>
            <span
              className={`${styles.projectIconTile} ${projectToneClass(styles, previewProject)}`.trim()}
              aria-hidden
            >
              <Icon icon={form.icon || DEFAULT_PROJECT_ICON} />
            </span>
            <strong className={styles.appearancePreviewName}>
              {form.name.trim() || t.namePlaceholder}
            </strong>
            {form.category.trim() ? (
              <span
                className={`${styles.categoryChip} ${projectToneClass(styles, previewProject)}`.trim()}
              >
                {form.category.trim()}
              </span>
            ) : null}
          </span>
        </div>

        <div className={formStyles.field}>
          <span className={formStyles.label} id={fieldId("icon-label")}>
            {t.icon}
          </span>
          <div
            className={styles.iconPicker}
            role="radiogroup"
            aria-labelledby={fieldId("icon-label")}
          >
            {PROJECT_ICONS.map((icon) => {
              const selected = (form.icon || DEFAULT_PROJECT_ICON) === icon;
              return (
                <button
                  key={icon}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={icon.replace("mdi:", "")}
                  title={icon.replace("mdi:", "")}
                  className={`${styles.iconOption} ${selected ? styles.iconOptionOn : ""} ${
                    selected ? projectToneClass(styles, previewProject) : ""
                  }`.trim()}
                  onClick={() => patch({ icon: icon === DEFAULT_PROJECT_ICON ? "" : icon })}
                >
                  <Icon icon={icon} />
                </button>
              );
            })}
          </div>
        </div>

        <div className={formStyles.field}>
          <span className={formStyles.label} id={fieldId("color-label")}>
            {t.color}
          </span>
          <div
            className={styles.colorPicker}
            role="radiogroup"
            aria-labelledby={fieldId("color-label")}
          >
            <button
              type="button"
              role="radio"
              aria-checked={!form.color}
              className={`${styles.colorOption} ${styles.colorOptionNone} ${!form.color ? styles.colorOptionOn : ""}`.trim()}
              onClick={() => patch({ color: "" })}
              title={t.colorNone}
              aria-label={t.colorNone}
            >
              <Icon icon="mdi:cancel" aria-hidden />
            </button>
            {PROJECT_COLOR_KEYS.map((color) => {
              const selected = form.color === color;
              return (
                <button
                  key={color}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`${styles.colorOption} ${styles[`projectTone_${color}`]} ${selected ? styles.colorOptionOn : ""}`.trim()}
                  onClick={() => patch({ color })}
                  title={copy.colors[color]}
                  aria-label={copy.colors[color]}
                >
                  {selected ? <Icon icon="mdi:check" aria-hidden /> : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor={fieldId("category")}>
            {t.category}
          </label>
          <input
            id={fieldId("category")}
            className={formStyles.input}
            value={form.category}
            maxLength={80}
            list={fieldId("category-list")}
            placeholder={t.categoryPlaceholder}
            onChange={(event) => patch({ category: event.target.value })}
          />
          <datalist id={fieldId("category-list")}>
            {categories.map((entry) => (
              <option key={entry.name} value={entry.name} />
            ))}
          </datalist>
          <span className={styles.fieldHint}>{t.categoryHint}</span>
          {suggestions.length ? (
            <div className={styles.contactChips} aria-label={t.categorySuggestions}>
              {suggestions.map((entry) => (
                <button
                  key={entry.name}
                  type="button"
                  className={styles.contactChip}
                  onClick={() => patch({ category: entry.name })}
                >
                  <Icon icon="mdi:tag-outline" aria-hidden />
                  {entry.name}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    );
  } else if (activeSection === "planning") {
    sectionContent = (
      <div className={formStyles.fieldGrid2}>
        <div className={`${formStyles.field} ${formStyles.fieldFull}`}>
          <label className={formStyles.label} htmlFor={fieldId("referent")}>
            {t.referent}
          </label>
          <select
            id={fieldId("referent")}
            className={formStyles.input}
            value={form.referent_id}
            onChange={(event) => patch({ referent_id: event.target.value })}
          >
            <option value="">{t.referentNone}</option>
            {sortedUsers.map((user) => (
              <option key={user.id} value={user.id}>
                {userDisplayName(user)}
              </option>
            ))}
          </select>
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor={fieldId("start")}>
            {t.startDate}
          </label>
          <input
            id={fieldId("start")}
            type="date"
            className={formStyles.input}
            value={form.start_date}
            onChange={(event) => patch({ start_date: event.target.value })}
          />
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor={fieldId("end")}>
            {t.endDate}
          </label>
          <input
            id={fieldId("end")}
            type="date"
            className={formStyles.input}
            value={form.end_date}
            min={form.start_date || undefined}
            onChange={(event) => patch({ end_date: event.target.value })}
          />
        </div>
      </div>
    );
  } else if (activeSection === "budget") {
    sectionContent = (
      <div className={formStyles.fieldGrid2}>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor={fieldId("budget-hours")}>
            {t.budgetHours}
          </label>
          <input
            id={fieldId("budget-hours")}
            type="number"
            min="0"
            step="0.5"
            inputMode="decimal"
            className={formStyles.input}
            value={form.budget_hours}
            onChange={(event) => patch({ budget_hours: event.target.value })}
          />
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor={fieldId("budget-amount")}>
            {t.budgetAmount}
          </label>
          <input
            id={fieldId("budget-amount")}
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            className={formStyles.input}
            value={form.budget_amount}
            onChange={(event) => patch({ budget_amount: event.target.value })}
          />
        </div>
      </div>
    );
  } else {
    sectionContent = (
      <div className={formStyles.fieldStack}>
        {toggleRow(
          "visible",
          t.visibleToClient,
          t.visibleToClientHint,
          form.visible_to_client,
          (checked) => patch({ visible_to_client: checked }),
        )}
        {!isEditing
          ? toggleRow(
              "default-steps",
              t.defaultSteps,
              t.defaultStepsHint,
              form.default_steps,
              (checked) => patch({ default_steps: checked }),
            )
          : null}
      </div>
    );
  }

  return createPortal(
    <div
      className={formStyles.overlay}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onClose?.();
      }}
    >
      <form
        className={`${formStyles.shell} ${formStyles.shellMedium}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-form-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:briefcase-variant-outline" />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{t.eyebrow}</p>
              <h2 className={formStyles.title} id="project-form-title">
                {isEditing ? t.editTitle : t.createTitle}
              </h2>
              <p className={formStyles.subtitle}>
                {sourceTicket?.id
                  ? formatProjects(t.fromTicket, {
                      number: sourceTicket.ticket_number || String(sourceTicket.id).slice(0, 8),
                    })
                  : isEditing
                    ? t.editSubtitle
                    : t.createSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            className={formStyles.closeBtn}
            onClick={onClose}
            disabled={saving}
            aria-label={t.close}
          >
            <CloseIcon />
          </button>
        </header>

        <div className={formStyles.body}>
          <aside
            className={`${kit.finderSidebar} ${formStyles.modalNav}`}
            aria-label={t.sectionsAria}
          >
            <nav
              ref={navTrackRef}
              className={`${kit.finderPrimary} ${kit.finderPrimaryAnimated} ${formStyles.modalNavTrack}`}
            >
              {navIndicator.ready ? (
                <div
                  className={kit.finderNavIndicator}
                  style={{
                    transform: `translate3d(0, ${navIndicator.top}px, 0)`,
                    height: navIndicator.height,
                  }}
                  aria-hidden
                />
              ) : null}
              {FORM_SECTIONS.map((section) => (
                <UiKitModalNavSectionButton
                  key={section.id}
                  section={{ ...section, label: t.sections[section.id].label }}
                  active={activeSection === section.id}
                  badge={sectionDone[section.id] ? "✓" : null}
                  onSelect={() => setActiveSection(section.id)}
                  finderItemClass={kit.finderItem}
                  finderItemActiveClass={kit.finderItemActive}
                  finderItemIconClass={kit.finderItemIcon}
                  finderItemLabelClass={kit.finderItemLabel}
                  navBadgeClass={formStyles.navBadge}
                  navBadgeSlotClass={formStyles.navBadgeSlot}
                />
              ))}
            </nav>
          </aside>
          <div className={formStyles.content} key={activeSection}>
            <div className={kit.contentFadeUp}>
              <div className={`${formStyles.sectionHead} ${formStyles.sectionPinned}`}>
                <h3 className={formStyles.sectionTitle}>{t.sections[activeSection].label}</h3>
                <p className={formStyles.sectionDesc}>{t.sections[activeSection].desc}</p>
              </div>
              {sectionContent}
            </div>
          </div>
        </div>

        <footer className={formStyles.footer}>
          <span className={formStyles.footerHint} />
          <div className={formStyles.footerActions}>
            <button
              type="button"
              className={formStyles.ghostBtn}
              onClick={onClose}
              disabled={saving}
            >
              {t.cancel}
            </button>
            <button type="submit" className={formStyles.primaryBtn} disabled={saving}>
              {saving ? t.saving : isEditing ? t.save : t.create}
            </button>
          </div>
        </footer>
      </form>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
