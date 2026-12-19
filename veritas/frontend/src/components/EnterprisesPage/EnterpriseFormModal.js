import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import ActivitySectorSelect from "../Misc/ActivitySectorSelect";
import { fetchActiveUsers, createUser } from "../../api/platform/users";
import { normalizeLegalIdentifier } from "../../utils/clients/siret";
import {
  fetchContactsList,
  addContact,
  updateContact,
  addContactMembership,
  setContactPrimaryForClient,
} from "../../api/clients/clients";
import API_BASE_URL from "../../config";
import AgentFormModal from "../AdminPage/users/AgentFormModal";
import SmartTooltip from "../SmartTooltip";
import {
  buildDefaultAgentDraft,
  resolveAgentProfileName,
} from "../AdminPage/clients/adminOrgFormConstants";
import { getEnterpriseFormModalCopy } from "./enterpriseFormModalI18n";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { localizeContractModules } from "../../i18n/contractModuleLabels";
import SitesModal from "./sites/SitesModal";
import SiteMapPreview from "./sites/SiteMapPreview";
import {
  buildSiteAddress,
  getSiteDisplayName,
  getSiteId,
  normalizeClientSites,
} from "../../utils/clients/clientSites";
import { createDefaultClientSla } from "../../utils/tickets/ticketSlaUtils";
import ContactFormModal from "../ContactsPage/ContactFormModal";
import ProFeaturePromoModal from "../Misc/ProFeature/ProFeaturePromoModal";
import MultiSuggestPicker from "../AdminPage/tickets/MultiSuggestPicker";
import IconPicker from "../AdminPage/IconPicker";
import {
  getPrimaryCommunicationValue,
  normalizeContactCommunications,
  primaryContactToFormInitial,
  buildContactApiPayload,
} from "../../utils/clients/contactCommunications";
import {
  emptyPrimaryContact,
  formatPrimaryContactLabel,
  getContactSearchText,
  mapContactToPrimary,
  buildAdditiveMembershipsForEnterprise,
} from "./enterpriseFormUtils";
import {
  DEFAULT_ENTERPRISE_ICON,
  ENTERPRISE_ICON_CHOICES,
  ENTERPRISE_ICON_COLOR_PRESETS,
  resolveEnterpriseIconColor,
} from "./enterpriseIconChoices";
import {
  UiKitButton,
  UiKitField,
  UiKitInput,
  uiKitFormsStyles as forms,
  uiKitLayoutsStyles as kit,
  useFinderNavIndicator,
} from "../UiKit";
import styles from "./EnterpriseFormModal.module.css";
function getCommercialUserLabel(user) {
  if (!user) return "";
  return user.username || user.email || "";
}
function getCommercialId(form) {
  return form?.commercialId || form?.commercial || "";
}
export default function EnterpriseFormModal({
  open,
  mode = "edit",
  form: formProp,
  formData,
  setForm,
  updateFormData,
  updateContratField,
  handleModuleToggle,
  onOpenSitesModal,
  users: usersProp,
  loadingUsers: loadingUsersProp = false,
  enabledModules = [],
  isCommunity = false,
  saving = false,
  hasChanges = true,
  onClose,
  onSubmit,
  onSave,
  onUserCreated,
  onDeleteEnterprise,
  deleteBlockedTooltip = "",
  deleteDisabled = false,
  deleteLoading = false,
  deletionBlocked = false,
  loadingDeletionCheck = false,
  title,
  subtitle,
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => getEnterpriseFormModalCopy(locale), [locale]);
  const localizedEnabledModules = useMemo(
    () => localizeContractModules(enabledModules, locale),
    [enabledModules, locale],
  );
  const isCreate = mode === "create";
  const form = formProp ?? formData;
  const [activeSection, setActiveSection] = useState("identity");
  const { trackRef: navTrackRef, indicator: navIndicator } = useFinderNavIndicator([
    activeSection,
    open,
  ]);
  const [usersLocal, setUsersLocal] = useState([]);
  const [loadingUsersLocal, setLoadingUsersLocal] = useState(false);
  const [internalSitesModalOpen, setInternalSitesModalOpen] = useState(false);
  const [usersExtra, setUsersExtra] = useState([]);
  const [agentModalOpen, setAgentModalOpen] = useState(false);
  const [agentDraft, setAgentDraft] = useState(() => buildDefaultAgentDraft());
  const [agentProfiles, setAgentProfiles] = useState([]);
  const [creatingAgent, setCreatingAgent] = useState(false);
  const [loadingAgentProfiles, setLoadingAgentProfiles] = useState(false);
  const [primaryContactModalOpen, setPrimaryContactModalOpen] = useState(false);
  const [proPromoFeature, setProPromoFeature] = useState(null);
  const [contactsCatalog, setContactsCatalog] = useState([]);
  const [loadingContactsCatalog, setLoadingContactsCatalog] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [contactDropdownOpen, setContactDropdownOpen] = useState(false);
  const [contactHighlight, setContactHighlight] = useState(0);
  const contactAutocompleteRef = useRef(null);
  const users = useMemo(() => {
    const base = usersProp ?? usersLocal;
    const byId = new Map(base.map((user) => [user.id, user]));
    usersExtra.forEach((user) => byId.set(user.id, user));
    return Array.from(byId.values());
  }, [usersProp, usersLocal, usersExtra]);
  const loadingUsers = usersProp ? loadingUsersProp : loadingUsersLocal;
  const visibleSections = useMemo(() => copy.sections, [copy.sections]);
  // SLAs are Veritas Pro: locked in Community, when creating and when editing a company.
  const isSlaCommunityLocked = isCommunity;
  useEffect(() => {
    if (!visibleSections.some((section) => section.id === activeSection)) {
      setActiveSection(visibleSections[0]?.id || "identity");
    }
  }, [activeSection, visibleSections]);
  useEffect(() => {
    if (!open) return;
    setActiveSection("identity");
    setInternalSitesModalOpen(false);
    setAgentModalOpen(false);
    setUsersExtra([]);
    setPrimaryContactModalOpen(false);
    setProPromoFeature(null);
    setContactDropdownOpen(false);
    setContactSearch("");
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    const loadContacts = async () => {
      setLoadingContactsCatalog(true);
      try {
        const data = await fetchContactsList();
        if (!cancelled) {
          setContactsCatalog(Array.isArray(data) ? data : []);
        }
      } catch (error) {
        console.error("Error chargement contacts:", error);
        if (!cancelled) setContactsCatalog([]);
      } finally {
        if (!cancelled) setLoadingContactsCatalog(false);
      }
    };
    loadContacts();
    return () => {
      cancelled = true;
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const primary = form?.primaryContact;
    if (primary?.nom?.trim()) {
      setContactSearch(formatPrimaryContactLabel(primary));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-sync the label only when primary contact fields change
  }, [
    open,
    form?.primaryContact?.id,
    form?.primaryContact?.nom,
    form?.primaryContact?.prenom,
    form?.primaryContact?.email,
    form?.primaryContact?.telephone,
  ]);
  useEffect(() => {
    if (!open || !isCreate || usersProp) return;
    let cancelled = false;
    const loadUsers = async () => {
      setLoadingUsersLocal(true);
      try {
        const data = await fetchActiveUsers();
        if (!cancelled) setUsersLocal(data);
      } catch (error) {
        console.error("Error chargement utilisateurs:", error);
      } finally {
        if (!cancelled) setLoadingUsersLocal(false);
      }
    };
    loadUsers();
    return () => {
      cancelled = true;
    };
  }, [open, isCreate, usersProp]);
  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e) => {
      if (contactAutocompleteRef.current && !contactAutocompleteRef.current.contains(e.target)) {
        setContactDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);
  const patchForm = useCallback(
    (patch) => {
      if (setForm) {
        setForm((prev) => ({
          ...prev,
          ...patch,
        }));
      } else if (updateFormData) {
        updateFormData({
          ...form,
          ...patch,
        });
      }
    },
    [setForm, updateFormData, form],
  );
  const patchContrat = useCallback(
    (field, value) => {
      if (updateContratField) {
        updateContratField(field, value);
      } else if (setForm) {
        setForm((prev) => ({
          ...prev,
          contrat: {
            ...prev.contrat,
            [field]: value,
          },
        }));
      } else if (updateFormData) {
        updateFormData({
          ...form,
          contrat: {
            ...form.contrat,
            [field]: value,
          },
        });
      }
    },
    [updateContratField, setForm, updateFormData, form],
  );
  const toggleModule = useCallback(
    (moduleKey) => {
      if (handleModuleToggle) {
        handleModuleToggle(moduleKey);
      } else if (setForm) {
        setForm((prev) => ({
          ...prev,
          modules: {
            ...prev.modules,
            [moduleKey]: !prev.modules?.[moduleKey],
          },
        }));
      } else if (updateFormData) {
        updateFormData({
          ...form,
          modules: {
            ...form.modules,
            [moduleKey]: !form.modules?.[moduleKey],
          },
        });
      }
    },
    [handleModuleToggle, setForm, updateFormData, form],
  );
  const clientSites = useMemo(() => normalizeClientSites(form?.sites), [form?.sites]);
  const openSitesManager = useCallback(() => {
    if (onOpenSitesModal) {
      onOpenSitesModal();
      return;
    }
    setInternalSitesModalOpen(true);
  }, [onOpenSitesModal]);
  const handleInternalSitesSave = useCallback(
    (sites) => {
      const normalized = normalizeClientSites(sites);
      if (setForm) {
        setForm((prev) => ({
          ...prev,
          sites: normalized,
        }));
      } else if (updateFormData) {
        updateFormData({
          ...form,
          sites: normalized,
        });
      }
    },
    [setForm, updateFormData, form],
  );
  const handlePrimaryContactDraftSave = useCallback(
    async (draft) => {
      const contactId = form?.primaryContact?.id ?? null;
      const enterpriseId = !isCreate && form?.id ? form.id : null;
      const posteValue = draft.poste?.trim() || null;
      const contactPayload = buildContactApiPayload({
        nom: draft.nom.trim(),
        prenom: draft.prenom?.trim() || null,
        sexe: draft.sexe?.trim() || null,
        email: draft.email?.trim() || null,
        telephone: draft.telephone?.trim() || null,
        communications: draft.communications,
        poste: posteValue,
        statut: draft.statut || "actif",
        client_id: enterpriseId || form?.primaryContact?.client_id || null,
      });
      let saved;
      if (contactId && enterpriseId) {
        const existingClients = Array.isArray(form?.primaryContact?.clients)
          ? form.primaryContact.clients
          : Array.isArray(draft?.clients)
            ? draft.clients
            : [];
        if (existingClients.length > 0) {
          const memberships = buildAdditiveMembershipsForEnterprise(
            {
              clients: existingClients,
            },
            enterpriseId,
            {
              poste: posteValue || "CONTACT PRINCIPAL",
              isPrimary: true,
            },
          );
          saved = await updateContact(contactId, {
            ...contactPayload,
            memberships,
          });
        } else {
          saved = await updateContact(contactId, contactPayload);
          saved =
            (await addContactMembership(contactId, {
              client_id: enterpriseId,
              poste: posteValue || "CONTACT PRINCIPAL",
              is_primary: true,
            })) || saved;
        }
        await setContactPrimaryForClient(contactId, enterpriseId);
      } else if (contactId) {
        saved = await updateContact(contactId, contactPayload);
      } else {
        saved = await addContact(
          enterpriseId
            ? {
                ...contactPayload,
                memberships: [
                  {
                    client_id: enterpriseId,
                    poste: posteValue || "CONTACT PRINCIPAL",
                    is_primary: true,
                  },
                ],
              }
            : contactPayload,
        );
      }
      const primary = mapContactToPrimary(saved);
      if (setForm) {
        setForm((prev) => ({
          ...prev,
          primaryContact: primary,
        }));
      } else if (updateFormData) {
        updateFormData({
          ...form,
          primaryContact: primary,
        });
      }
      setContactsCatalog((prev) => {
        const next = prev.filter((row) => String(row.id) !== String(saved.id));
        return [saved, ...next];
      });
      setContactSearch(formatPrimaryContactLabel(primary));
      setPrimaryContactModalOpen(false);
      setContactDropdownOpen(false);
      window.dispatchEvent(new Event("refreshContacts"));
    },
    [setForm, updateFormData, form, isCreate],
  );
  const setPrimaryContact = useCallback(
    (primary) => {
      if (setForm) {
        setForm((prev) => ({
          ...prev,
          primaryContact: primary,
        }));
      } else if (updateFormData) {
        updateFormData({
          ...form,
          primaryContact: primary,
        });
      }
    },
    [setForm, updateFormData, form],
  );
  const openPrimaryContactCreateModal = useCallback(() => {
    setPrimaryContactModalOpen(true);
    setContactDropdownOpen(false);
  }, []);
  const selectExistingContact = useCallback(
    async (row) => {
      const enterpriseId = !isCreate && form?.id ? form.id : null;
      let linked = row;
      if (enterpriseId && row?.id) {
        try {
          linked = await addContactMembership(row.id, {
            client_id: enterpriseId,
            poste: row.poste || "CONTACT PRINCIPAL",
            is_primary: true,
          });
          await setContactPrimaryForClient(row.id, enterpriseId);
        } catch (error) {
          toast.error(error.message || "Impossible de rattacher le contact");
          return;
        }
      }
      const primary = mapContactToPrimary(linked);
      setPrimaryContact(primary);
      setContactSearch(formatPrimaryContactLabel(primary));
      setContactDropdownOpen(false);
      if (enterpriseId) window.dispatchEvent(new Event("refreshContacts"));
    },
    [setPrimaryContact, isCreate, form?.id],
  );
  const filteredContacts = useMemo(() => {
    const query = contactSearch.trim().toLowerCase();
    if (!query) return contactsCatalog.slice(0, 50);
    return contactsCatalog.filter((row) => getContactSearchText(row).includes(query)).slice(0, 50);
  }, [contactsCatalog, contactSearch]);
  const setCommercialId = useCallback(
    (userId) => {
      if (setForm) {
        setForm((prev) => ({
          ...prev,
          commercial: userId,
          commercialId: userId,
        }));
      } else {
        patchForm({
          commercialId: userId,
          commercial: userId,
        });
      }
    },
    [setForm, patchForm],
  );
  const loadAgentProfiles = useCallback(async () => {
    if (agentProfiles.length > 0) return agentProfiles;
    setLoadingAgentProfiles(true);
    try {
      const res = await fetch(`${API_BASE_URL}/profiles`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("profiles");
      const data = await res.json();
      const list = Array.isArray(data) ? data : data.profiles || [];
      setAgentProfiles(list);
      return list;
    } catch {
      toast.error(copy.toasts.agentProfilesLoadError);
      return [];
    } finally {
      setLoadingAgentProfiles(false);
    }
  }, [agentProfiles, copy.toasts.agentProfilesLoadError]);
  const openCreateAgentModal = useCallback(async () => {
    const profiles = await loadAgentProfiles();
    const defaultProfile = resolveAgentProfileName(profiles);
    setAgentDraft(buildDefaultAgentDraft(defaultProfile));
    setAgentModalOpen(true);
  }, [loadAgentProfiles]);
  const closeCreateAgentModal = useCallback(() => {
    if (creatingAgent) return;
    setAgentModalOpen(false);
    setAgentDraft(buildDefaultAgentDraft(resolveAgentProfileName(agentProfiles)));
  }, [creatingAgent, agentProfiles]);
  const handleCreateAgent = useCallback(async () => {
    if (!agentDraft.email || !agentDraft.email.includes("@")) {
      toast.error(copy.toasts.invalidEmail);
      return;
    }
    if (agentDraft.password.length < 6) {
      toast.error(copy.toasts.passwordTooShort);
      return;
    }
    if (agentDraft.password !== agentDraft.password2) {
      toast.error(copy.toasts.passwordMismatch);
      return;
    }
    setCreatingAgent(true);
    try {
      const profiles = agentProfiles.length ? agentProfiles : await loadAgentProfiles();
      const profile = agentDraft.profile || resolveAgentProfileName(profiles);
      const created = await createUser({
        email: agentDraft.email.trim(),
        username: agentDraft.username?.trim() || undefined,
        password: agentDraft.password,
        profile,
        is_active: true,
      });
      const newUser = {
        id: created.id,
        email: agentDraft.email.trim(),
        username: agentDraft.username?.trim() || "",
        profile,
        is_active: true,
      };
      setUsersExtra((prev) => [...prev.filter((user) => user.id !== newUser.id), newUser]);
      setCommercialId(newUser.id);
      onUserCreated?.(newUser);
      toast.success(copy.toasts.agentCreated);
      setAgentModalOpen(false);
      setAgentDraft(buildDefaultAgentDraft(resolveAgentProfileName(profiles)));
    } catch (error) {
      toast.error(error.message || copy.toasts.agentCreateFailed);
    } finally {
      setCreatingAgent(false);
    }
  }, [agentDraft, agentProfiles, loadAgentProfiles, onUserCreated, setCommercialId, copy]);
  const commercialUserOptions = useMemo(
    () =>
      users.map((user) => ({
        id: user.id,
        label: getCommercialUserLabel(user) || String(user.id),
        hint:
          user.username && user.email
            ? `${user.email}${user.profile ? ` · ${user.profile}` : ""}`
            : user.profile || user.email || "",
      })),
    [users],
  );
  const activeModulesCount = useMemo(
    () => Object.values(form?.modules || {}).filter(Boolean).length,
    [form?.modules],
  );
  const sectionMeta = useMemo(() => {
    const contact = form?.primaryContact || {};
    const hasContractDates = Boolean(form?.contrat?.debut || form?.contrat?.expiration);
    const hasCommercial = Boolean(getCommercialId(form));
    const slaEnabled = Boolean(form?.contrat?.sla?.enabled);
    return {
      identity: Boolean(form?.name?.trim()),
      location: clientSites.length > 0,
      contact: Boolean(contact.nom?.trim()),
      contract: hasContractDates || hasCommercial || slaEnabled || activeModulesCount > 0,
    };
  }, [form, activeModulesCount, clientSites.length]);
  // Contact principal obligatoire uniquement à la création : en édition, on peut
  // enregistrer contrat / commercial / identité même si aucun contact n'est lié.
  const isRequiredSectionIncomplete = (sectionId) => {
    if (sectionId === "identity") return !sectionMeta.identity;
    if (sectionId === "contact") return isCreate && !sectionMeta.contact;
    return false;
  };
  const patchSlaField = useCallback(
    (updater) => {
      const apply = (prev) => {
        const baseSla = prev.contrat?.sla || createDefaultClientSla();
        const nextSla =
          typeof updater === "function"
            ? updater(baseSla)
            : {
                ...baseSla,
                ...updater,
              };
        return {
          ...prev,
          contrat: {
            ...prev.contrat,
            sla: nextSla,
          },
        };
      };
      if (setForm) {
        setForm(apply);
      } else if (updateFormData) {
        updateFormData(apply(form));
      }
    },
    [setForm, updateFormData, form],
  );
  if (!open || !form) return null;
  const contact = form.primaryContact || {};
  const commercialId = getCommercialId(form);
  const handlePrimaryAction = onSubmit || onSave;
  const requiredFieldsValid =
    Boolean(form.name?.trim()) && (!isCreate || Boolean(form.primaryContact?.nom?.trim()));
  const submitDisabled = saving || !requiredFieldsValid || (!isCreate && !hasChanges);
  const deleteButtonDisabled =
    deleteDisabled || deleteLoading || loadingDeletionCheck || deletionBlocked;
  const deleteTooltip = loadingDeletionCheck
    ? copy.checkingLinked
    : deletionBlocked && deleteBlockedTooltip
      ? deleteBlockedTooltip
      : null;
  const deleteButton = (
    <UiKitButton
      type="button"
      variant="ghost"
      className={`${styles.footerDeleteBtn} ${deleteButtonDisabled ? styles.footerDeleteBtnDisabled : ""}`}
      onClick={onDeleteEnterprise}
      disabled={deleteButtonDisabled}
      icon="mdi:delete-outline"
    >
      {deleteLoading ? copy.deleting : loadingDeletionCheck ? copy.checking : copy.delete}
    </UiKitButton>
  );
  const requiredHint = isCreate ? copy.footer.requiredHint : copy.footer.requiredHintEdit;
  const footerHint = !requiredFieldsValid
    ? requiredHint
    : activeSection === "contact" && isCreate
      ? copy.footer.contactAttachHint
      : activeSection === "contract" && isSlaCommunityLocked && (isCreate || !hasChanges)
        ? copy.footer.proSlaHint
        : !isCreate
          ? hasChanges
            ? copy.footer.unsavedChanges
            : copy.footer.noChanges
          : "";
  const modalTitle = title || copy.formatTitle(isCreate, form.name);
  const modalSubtitle = subtitle || "";
  const f = copy.fields;
  const renderSectionContent = () => {
    const section = visibleSections.find((s) => s.id === activeSection);
    switch (activeSection) {
      case "identity": {
        return (
          <div className={styles.sectionFill}>
            <div className={`${styles.sectionHead} ${styles.sectionPinned}`}>
              <h3 className={styles.sectionTitle}>{section?.label}</h3>
            </div>
            <div className={styles.sectionScroll}>
              <div className={styles.fieldGrid2}>
                <UiKitField label={f.name} htmlFor="enterprise-form-name" required>
                  <UiKitInput
                    id="enterprise-form-name"
                    type="text"
                    value={form.name || ""}
                    onChange={(e) => patchForm({ name: e.target.value })}
                    placeholder={f.namePlaceholder}
                    autoFocus={isCreate}
                  />
                </UiKitField>
                <UiKitField label={f.clientNumber} htmlFor="enterprise-form-client-number">
                  <UiKitInput
                    id="enterprise-form-client-number"
                    type="text"
                    value={form.clientNumber || ""}
                    onChange={(e) => patchForm({ clientNumber: e.target.value.trim() })}
                    placeholder={f.clientNumberPlaceholder}
                    inputMode="numeric"
                  />
                </UiKitField>
                <UiKitField label={copy.legalIdentifier} htmlFor="enterprise-form-siret">
                  <UiKitInput
                    id="enterprise-form-siret"
                    type="text"
                    autoComplete="off"
                    value={form.siret || ""}
                    onChange={(e) => patchForm({ siret: normalizeLegalIdentifier(e.target.value) })}
                    placeholder={f.legalIdentifierPlaceholder}
                  />
                </UiKitField>
                <UiKitField label={f.sector} htmlFor="enterprise-form-secteur">
                  <ActivitySectorSelect
                    id="enterprise-form-secteur"
                    className={forms.input}
                    value={form.secteur || ""}
                    onChange={(e) => patchForm({ secteur: e.target.value })}
                  />
                </UiKitField>
                <UiKitField label={f.icon} full className={styles.fieldFull}>
                  <div className={styles.iconAppearanceRow}>
                    <div className={styles.iconPickerRow}>
                      <IconPicker
                        value={form.icon || DEFAULT_ENTERPRISE_ICON}
                        onChange={(icon) => patchForm({ icon })}
                        choices={ENTERPRISE_ICON_CHOICES}
                        searchable
                        popover
                        bare
                        color={resolveEnterpriseIconColor(form.iconColor)}
                        searchPlaceholder={f.iconSearchPlaceholder}
                        searchAria={f.iconSearchAria}
                        clearSearchLabel={f.iconClearSearch}
                        changeLabel={f.iconChangeLabel}
                        pickerAria={f.iconPickerAria}
                      />
                      {form.icon ? (
                        <button
                          type="button"
                          className={styles.iconClearBtn}
                          onClick={() => patchForm({ icon: "", iconColor: "" })}
                        >
                          {f.iconClear}
                        </button>
                      ) : null}
                    </div>
                    <div className={styles.iconColorField}>
                      <span className={forms.fieldLabel}>{f.iconColor}</span>
                      <div
                        className={styles.iconColorPicker}
                        role="group"
                        aria-label={f.iconColorAria}
                      >
                        {ENTERPRISE_ICON_COLOR_PRESETS.map((color) => {
                          const selected =
                            resolveEnterpriseIconColor(form.iconColor).toLowerCase() ===
                            color.toLowerCase();
                          return (
                            <button
                              key={color}
                              type="button"
                              className={`${styles.iconColorSwatch} ${selected ? styles.iconColorSwatchActive : ""}`}
                              style={{ "--swatch-color": color }}
                              onClick={() => patchForm({ iconColor: color })}
                              aria-label={`${f.iconColor} ${color}`}
                              aria-pressed={selected}
                            />
                          );
                        })}
                        <label className={styles.iconColorCustom} title={f.iconColorCustom}>
                          <input
                            type="color"
                            className={styles.iconColorInput}
                            value={resolveEnterpriseIconColor(form.iconColor)}
                            onChange={(e) => patchForm({ iconColor: e.target.value })}
                            aria-label={f.iconColorCustom}
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                </UiKitField>
              </div>
            </div>
          </div>
        );
      }
      case "location":
        return (
          <div className={styles.sectionFill}>
            <div className={`${styles.sectionHead} ${styles.sectionHeadWithAction}`.trim()}>
              <div className={styles.sectionHeadText}>
                <h3 className={styles.sectionTitle}>{section?.label}</h3>
              </div>
              <button type="button" className={styles.manageSitesBtn} onClick={openSitesManager}>
                <Icon icon="mdi:map-marker-radius" aria-hidden />
                {copy.formatManageSites(clientSites.length)}
              </button>
            </div>
            <div className={`${styles.sitesBlock} ${styles.sectionScroll}`}>
              {clientSites.length === 0 ? (
                <span className={styles.sectionDesc}>{f.noSites}</span>
              ) : (
                <div className={styles.siteSummaryList}>
                  {clientSites.map((site) => {
                    const address = buildSiteAddress(site);
                    return (
                      <div key={getSiteId(site)} className={styles.siteSummaryCard}>
                        <div className={styles.siteSummaryText}>
                          <div className={styles.siteSummaryHead}>
                            <strong>{getSiteDisplayName(site)}</strong>
                            {site.isPrimary ? (
                              <span className={styles.sitePrimaryBadge}>{f.sitePrimary}</span>
                            ) : null}
                          </div>
                          {address ? <span>{address}</span> : null}
                        </div>
                        <div className={styles.siteSummaryMap}>
                          <SiteMapPreview
                            latitude={site.latitude}
                            longitude={site.longitude}
                            label={getSiteDisplayName(site)}
                            address={address}
                            compact
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      case "contact": {
        const contactComms = normalizeContactCommunications(contact);
        const primaryEmail =
          getPrimaryCommunicationValue(contactComms, "email") || contact.email || "";
        const primaryPhone =
          getPrimaryCommunicationValue(contactComms, "telephone") || contact.telephone || "";
        const contactDisplayName = [contact.prenom, contact.nom].filter(Boolean).join(" ");
        return (
          <div className={styles.sectionFill}>
            <div className={`${styles.sectionHead} ${styles.sectionPinned}`}>
              <h3 className={styles.sectionTitle}>{section?.label}</h3>
            </div>
            <div className={styles.sectionPinned}>
              <div className={styles.autocomplete} ref={contactAutocompleteRef}>
                <UiKitField label={f.primaryContact} htmlFor="enterprise-form-contact-search">
                  <UiKitInput
                    id="enterprise-form-contact-search"
                    type="text"
                    placeholder={f.contactSearchPlaceholder}
                    value={contactSearch}
                    disabled={loadingContactsCatalog}
                    autoComplete="off"
                    aria-expanded={contactDropdownOpen}
                    aria-haspopup="listbox"
                    onChange={(e) => {
                      setContactSearch(e.target.value);
                      setContactDropdownOpen(true);
                      setContactHighlight(0);
                      setPrimaryContact(emptyPrimaryContact());
                    }}
                    onFocus={() => setContactDropdownOpen(true)}
                    onKeyDown={(e) => {
                      if (!contactDropdownOpen || filteredContacts.length === 0) return;
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setContactHighlight((index) =>
                          Math.min(index + 1, filteredContacts.length - 1),
                        );
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setContactHighlight((index) => Math.max(index - 1, 0));
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        const picked = filteredContacts[contactHighlight];
                        if (picked) selectExistingContact(picked);
                      } else if (e.key === "Escape") {
                        setContactDropdownOpen(false);
                      }
                    }}
                  />
                </UiKitField>
                {contactDropdownOpen && (
                  <div className={styles.dropdown} role="listbox">
                    <button
                      type="button"
                      className={`${styles.dropdownCreate} ${styles.dropdownCreateTop}`}
                      onClick={openPrimaryContactCreateModal}
                    >
                      <Icon icon="mdi:account-plus-outline" aria-hidden />
                      {f.createContact}
                    </button>
                    {filteredContacts.length === 0 ? (
                      <div className={styles.dropdownEmpty}>
                        {loadingContactsCatalog ? f.loadingContacts : f.noContactFound}
                      </div>
                    ) : (
                      filteredContacts.map((row, index) => {
                        const name = [row.prenom, row.nom].filter(Boolean).join(" ") || row.nom;
                        const company = row.client_name || "";
                        return (
                          <button
                            key={row.id}
                            type="button"
                            role="option"
                            aria-selected={index === contactHighlight}
                            className={`${styles.dropdownOption} ${index === contactHighlight ? styles.dropdownOptionSelected : ""}`}
                            onMouseDown={(event) => event.preventDefault()}
                            onMouseEnter={() => setContactHighlight(index)}
                            onClick={() => selectExistingContact(row)}
                          >
                            <span>{name}</span>
                            {company ? (
                              <span className={styles.contactOptionMeta}> · {company}</span>
                            ) : null}
                            {row.email ? (
                              <span className={styles.contactOptionMeta}> · {row.email}</span>
                            ) : null}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className={styles.sectionScroll}>
              {contact.nom?.trim() ? (
                <div className={styles.contactSummaryCard}>
                  <strong>{contactDisplayName || contact.nom}</strong>
                  {contact.poste ? (
                    <span className={styles.contactSummaryMeta}>{contact.poste}</span>
                  ) : null}
                  {primaryEmail ? (
                    <span className={styles.contactSummaryMeta}>{primaryEmail}</span>
                  ) : null}
                  {primaryPhone ? (
                    <span className={styles.contactSummaryMeta}>{primaryPhone}</span>
                  ) : null}
                  <button
                    type="button"
                    className={styles.contactSummaryEditBtn}
                    onClick={openPrimaryContactCreateModal}
                  >
                    <Icon icon="mdi:account-edit-outline" aria-hidden />
                    {f.editContact}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        );
      }
      case "contract": {
        const sla = form.contrat?.sla || createDefaultClientSla();
        const previewSla = createDefaultClientSla();
        return (
          <div className={styles.sectionFill}>
            <div className={`${styles.sectionHead} ${styles.sectionPinned}`}>
              <h3 className={styles.sectionTitle}>{section?.label}</h3>
            </div>
            <div className={styles.sectionScroll}>
              <div className={styles.fieldGrid2}>
                <UiKitField label={f.contractStart} htmlFor="enterprise-form-debut">
                  <UiKitInput
                    id="enterprise-form-debut"
                    type="date"
                    value={form.contrat?.debut || ""}
                    onChange={(e) => patchContrat("debut", e.target.value)}
                  />
                </UiKitField>
                <UiKitField label={f.contractEnd} htmlFor="enterprise-form-expiration">
                  <UiKitInput
                    id="enterprise-form-expiration"
                    type="date"
                    value={form.contrat?.expiration || ""}
                    onChange={(e) => patchContrat("expiration", e.target.value)}
                  />
                </UiKitField>
              </div>
              <UiKitField
                htmlFor="enterprise-form-commercial"
                className={styles.commercialFieldWrap}
              >
                <div className={styles.commercialFieldHead}>
                  <label className={forms.fieldLabel} htmlFor="enterprise-form-commercial">
                    {f.commercial}
                  </label>
                  <button
                    type="button"
                    className={styles.createAgentBtn}
                    onClick={openCreateAgentModal}
                    disabled={loadingAgentProfiles || creatingAgent || loadingUsers}
                  >
                    <Icon icon="mdi:account-plus-outline" aria-hidden />
                    {f.createAgent}
                  </button>
                </div>
                <MultiSuggestPicker
                  singleSelect
                  maxResults={8}
                  inputId="enterprise-form-commercial"
                  hideSearchIcon
                  inputClassName={forms.input}
                  className={styles.commercialPicker}
                  placeholder={loadingUsers ? f.loadingAgents : f.commercialSearchPlaceholder}
                  options={commercialUserOptions}
                  selectedIds={commercialId ? [commercialId] : []}
                  emptyHint={f.noAgentSelected}
                  emptyResultsHint={f.noAgentFound}
                  onChange={(ids) => setCommercialId(ids[0] ? String(ids[0]) : "")}
                />
              </UiKitField>

              <div className={styles.contractSubBlock}>
                <div className={styles.sectionHeadRow}>
                  <h4 className={styles.subsectionTitle}>{copy.modules.subsectionTitle}</h4>
                  {activeModulesCount > 0 ? (
                    <span className={styles.navBadge}>{activeModulesCount}</span>
                  ) : null}
                </div>
                <div className={styles.modulesGrid}>
                  {localizedEnabledModules.map((mod) => {
                    const key = mod.moduleKey;
                    const active = !!form.modules?.[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        className={`${styles.moduleTile} ${active ? styles.moduleTileActive : ""}`}
                        onClick={() => toggleModule(key)}
                        aria-pressed={active}
                      >
                        {active && (
                          <Icon
                            icon="mdi:check-circle"
                            className={styles.moduleCheck}
                            aria-hidden
                          />
                        )}
                        <Icon
                          icon={mod.icon || "mdi:puzzle-outline"}
                          className={styles.moduleTileIcon}
                          aria-hidden
                        />
                        <span className={styles.moduleTileLabel}>{mod.label}</span>
                      </button>
                    );
                  })}
                  {isCommunity ? (
                    <button
                      type="button"
                      className={`${styles.moduleTile} ${styles.moduleTileProAdd}`}
                      onClick={() => setProPromoFeature("customContractModules")}
                      aria-label={copy.modules.proAria}
                    >
                      <span className={styles.moduleTileProBadge}>Pro</span>
                      <Icon icon="mdi:plus" className={styles.moduleTileProAddIcon} aria-hidden />
                      <span className={styles.moduleTileLabel}>{copy.modules.proNewService}</span>
                      <span className={styles.moduleTileProHint}>
                        {copy.modules.proCustomServices}
                      </span>
                    </button>
                  ) : null}
                </div>
              </div>

              <div className={styles.contractSubBlock}>
                <div className={styles.sectionHeadRow}>
                  <h4 className={styles.subsectionTitle}>{copy.sla.subsectionTitle}</h4>
                  {isSlaCommunityLocked ? <span className={styles.navProBadge}>Pro</span> : null}
                </div>

                {isSlaCommunityLocked ? (
                  <>
                    <div className={styles.slaToggleLocked} aria-disabled="true">
                      <span className={styles.slaToggleLabel}>{copy.sla.enable}</span>
                      <span
                        className={`${styles.switchWrap} ${styles.switchWrapLocked}`}
                        aria-hidden="true"
                      >
                        <span className={styles.switchTrack}>
                          <span className={styles.switchThumb} />
                        </span>
                      </span>
                    </div>
                    <div className={styles.slaTableWrap}>
                      <table className={`${styles.slaTable} ${styles.slaTablePreview}`}>
                        <thead>
                          <tr>
                            <th>{copy.sla.priority}</th>
                            <th>{copy.sla.firstResponse}</th>
                            <th>{copy.sla.resolution}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {copy.slaPriorityEntries.map(([priorityKey, priorityLabel]) => (
                            <tr key={priorityKey}>
                              <td>{priorityLabel}</td>
                              <td>{previewSla.byPriority[priorityKey]?.firstResponseHours}</td>
                              <td>{previewSla.byPriority[priorityKey]?.resolutionHours}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <>
                    <label className={styles.slaToggle}>
                      <span className={styles.slaToggleLabel}>{copy.sla.enable}</span>
                      <span className={styles.switchWrap}>
                        <input
                          type="checkbox"
                          className={styles.switchInput}
                          checked={Boolean(sla.enabled)}
                          onChange={(e) =>
                            patchSlaField({
                              enabled: e.target.checked,
                            })
                          }
                          role="switch"
                          aria-checked={Boolean(sla.enabled)}
                        />
                        <span className={styles.switchTrack} aria-hidden="true">
                          <span className={styles.switchThumb} />
                        </span>
                      </span>
                    </label>
                    {sla.enabled ? (
                      <div className={styles.slaTableWrap}>
                        <table className={styles.slaTable}>
                          <thead>
                            <tr>
                              <th>{copy.sla.priority}</th>
                              <th>{copy.sla.firstResponse}</th>
                              <th>{copy.sla.resolution}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {copy.slaPriorityEntries.map(([priorityKey, priorityLabel]) => (
                              <tr key={priorityKey}>
                                <td>{priorityLabel}</td>
                                <td>
                                  <UiKitInput
                                    type="number"
                                    size="s"
                                    min="0.25"
                                    step="0.25"
                                    value={sla.byPriority?.[priorityKey]?.firstResponseHours ?? ""}
                                    onChange={(e) =>
                                      patchSlaField((current) => ({
                                        ...current,
                                        byPriority: {
                                          ...current.byPriority,
                                          [priorityKey]: {
                                            ...current.byPriority[priorityKey],
                                            firstResponseHours: Number(e.target.value),
                                          },
                                        },
                                      }))
                                    }
                                  />
                                </td>
                                <td>
                                  <UiKitInput
                                    type="number"
                                    size="s"
                                    min="0.25"
                                    step="0.25"
                                    value={sla.byPriority?.[priorityKey]?.resolutionHours ?? ""}
                                    onChange={(e) =>
                                      patchSlaField((current) => ({
                                        ...current,
                                        byPriority: {
                                          ...current.byPriority,
                                          [priorityKey]: {
                                            ...current.byPriority[priorityKey],
                                            resolutionHours: Number(e.target.value),
                                          },
                                        },
                                      }))
                                    }
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          </div>
        );
      }
      default:
        return null;
    }
  };
  return (
    <>
      {createPortal(
        <div className={styles.overlay} onClick={onClose} role="presentation">
          <div
            className={styles.shell}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="enterprise-form-modal-title"
          >
            <div className={styles.accentBar} aria-hidden />
            <header className={styles.header}>
              <div className={styles.headerMain}>
                <div className={styles.headerIconWrap} aria-hidden>
                  <Icon icon={isCreate ? "mdi:office-building-plus-outline" : "mdi:domain"} />
                </div>
                <div className={styles.headerText}>
                  <p className={styles.eyebrow}>{copy.eyebrow}</p>
                  <h2 className={styles.title} id="enterprise-form-modal-title">
                    {modalTitle}
                  </h2>
                  {modalSubtitle ? <p className={styles.subtitle}>{modalSubtitle}</p> : null}
                </div>
              </div>
              <div className={styles.headerTrailing}>
                <label className={styles.headerStatusToggle}>
                  <span className={styles.headerStatusLabel}>
                    {form.statut === "inactive" || form.statut === "inactif"
                      ? copy.statutInactive
                      : copy.statutActive}
                  </span>
                  <span className={styles.switchWrap}>
                    <input
                      type="checkbox"
                      className={styles.switchInput}
                      checked={!(form.statut === "inactive" || form.statut === "inactif")}
                      onChange={(e) =>
                        patchForm({
                          statut: e.target.checked ? "actif" : "inactive",
                        })
                      }
                      role="switch"
                      aria-checked={!(form.statut === "inactive" || form.statut === "inactif")}
                      disabled={saving}
                    />
                    <span className={styles.switchTrack} aria-hidden="true">
                      <span className={styles.switchThumb} />
                    </span>
                  </span>
                </label>
                <UiKitButton
                  type="button"
                  square
                  variant="secondary"
                  className={styles.closeBtn}
                  onClick={onClose}
                  disabled={saving}
                  aria-label={copy.closeAria}
                  icon="mdi:close"
                />
              </div>
            </header>

            <div className={styles.body}>
              <aside
                className={`${kit.finderSidebar} ${styles.modalNav}`}
                aria-label={copy.navAria}
              >
                <nav
                  ref={navTrackRef}
                  className={`${kit.finderPrimary} ${kit.finderPrimaryAnimated} ${styles.modalNavTrack}`}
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
                  {visibleSections.map((section) => {
                    const active = activeSection === section.id;
                    return (
                      <button
                        key={section.id}
                        type="button"
                        className={`${kit.finderItem} ${active ? kit.finderItemActive : ""}`}
                        onClick={() => setActiveSection(section.id)}
                        aria-current={active ? "page" : undefined}
                      >
                        <Icon icon={section.icon} className={kit.finderItemIcon} aria-hidden />
                        <span
                          className={`${kit.finderItemLabel} ${isRequiredSectionIncomplete(section.id) ? styles.navItemLabelRequired : ""}`}
                        >
                          {section.label}
                        </span>
                        {section.id === "location" && clientSites.length > 0 ? (
                          <span className={styles.navBadge}>{clientSites.length}</span>
                        ) : null}
                        {section.id === "contract" && activeModulesCount > 0 ? (
                          <span className={styles.navBadge}>{activeModulesCount}</span>
                        ) : null}
                        {section.id === "contract" && isSlaCommunityLocked ? (
                          <span className={styles.navProBadge}>Pro</span>
                        ) : null}
                        {section.id !== "location" &&
                        !(
                          section.id === "contract" &&
                          (activeModulesCount > 0 || isSlaCommunityLocked)
                        ) &&
                        sectionMeta[section.id] ? (
                          <span className={styles.navBadge}>✓</span>
                        ) : null}
                      </button>
                    );
                  })}
                </nav>
              </aside>

              <div className={styles.content} key={activeSection}>
                <div className={kit.contentFadeUp}>{renderSectionContent()}</div>
              </div>
            </div>

            <footer className={styles.footer}>
              <span className={styles.footerHint}>{footerHint}</span>
              <div className={styles.footerActions}>
                {!isCreate && onDeleteEnterprise ? (
                  deleteTooltip ? (
                    <SmartTooltip
                      as="span"
                      content={deleteTooltip}
                      className={styles.footerDeleteWrap}
                    >
                      {deleteButton}
                    </SmartTooltip>
                  ) : (
                    deleteButton
                  )
                ) : null}
                <UiKitButton
                  type="button"
                  variant="secondary"
                  onClick={onClose}
                  disabled={saving || deleteLoading}
                >
                  {copy.cancel}
                </UiKitButton>
                <UiKitButton
                  type="button"
                  variant="primary"
                  onClick={handlePrimaryAction}
                  disabled={submitDisabled || deleteLoading}
                  icon={saving ? undefined : isCreate ? "mdi:check" : "mdi:content-save-outline"}
                >
                  {saving ? (
                    <>
                      <Icon icon="mdi:loading" className={styles.spinning} aria-hidden />
                      {copy.saving}
                    </>
                  ) : isCreate ? (
                    copy.create
                  ) : (
                    copy.save
                  )}
                </UiKitButton>
              </div>
            </footer>
          </div>
        </div>,
        document.getElementById("modal-root") || document.body,
      )}
      {internalSitesModalOpen && !onOpenSitesModal ? (
        <SitesModal
          sites={clientSites}
          onSave={handleInternalSitesSave}
          onClose={() => setInternalSitesModalOpen(false)}
        />
      ) : null}
      <AgentFormModal
        open={agentModalOpen}
        draft={agentDraft}
        setDraft={setAgentDraft}
        saving={creatingAgent}
        profiles={agentProfiles}
        stacked
        onClose={closeCreateAgentModal}
        onSave={handleCreateAgent}
      />
      <ProFeaturePromoModal
        open={Boolean(proPromoFeature)}
        featureKey={proPromoFeature}
        stacked
        onClose={() => setProPromoFeature(null)}
      />
      <ContactFormModal
        open={primaryContactModalOpen}
        draftMode
        hideEnterpriseSection
        lockedEnterpriseLabel={form?.name?.trim() || ""}
        fixedClientId={!isCreate && form?.id ? form.id : null}
        clients={
          !isCreate && form?.id
            ? [
                {
                  id: form.id,
                  name: form.name || copy.formatTitle(false, form.name),
                },
              ]
            : []
        }
        stacked
        initialContact={primaryContactToFormInitial(contact)}
        onClose={() => setPrimaryContactModalOpen(false)}
        onDraftSave={handlePrimaryContactDraftSave}
      />
    </>
  );
}
