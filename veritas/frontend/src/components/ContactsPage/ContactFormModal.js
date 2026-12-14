import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { addContact, updateContact } from "../../api/clients/clients";
import { showError, showSuccess } from "../../utils/toast";
import {
  buildContactFormFromInitial,
  cloneContactFormSnapshot,
  contactFormsEqual,
} from "./contactFormConfig";
import {
  getContactFormSections,
  getContactFormModalCopy,
  getContactCivilityCards,
  validateContactCommunicationsLocalized,
  interpolate,
} from "./contactFormModalI18n";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { useCommonCopy } from "../../hooks/useCommonCopy";
import {
  UiKitButton,
  UiKitField,
  UiKitInput,
  uiKitLayoutsStyles as kit,
  useFinderNavIndicator,
} from "../UiKit";
import styles from "../EnterprisesPage/EnterpriseFormModal.module.css";
import { getModalDropdownZIndex } from "../../utils/dropdownPortal";
import {
  enforcePrimaryCommunications,
  syncLegacyContactFields,
  hasIncompleteCommunications,
  normalizeContactCommunications,
  getPrimaryCommunicationValue,
  createCommunicationEntry,
} from "../../utils/clients/contactCommunications";
import { getPortalStatusFromContact } from "../../api/portal/contactPortal";
import ContactCommunicationsEditor from "./ContactCommunicationsEditor";
import ContactPortalEmailChangeModal from "./ContactPortalEmailChangeModal";
import {
  getSiteDisplayName,
  getSiteId,
  normalizeClientSites,
} from "../../utils/clients/clientSites";

const ENTERPRISE_DROPDOWN_MAX_HEIGHT = 220;
function resolvePrimaryEmail(source) {
  const list = normalizeContactCommunications(source || {});
  return getPrimaryCommunicationValue(list, "email") || String(source?.email || "").trim();
}
function getClientLabel(client, copy) {
  if (!client) return "";
  return client.name || copy.getClientLabel(client.id);
}
function membershipClientId(row) {
  return row?.client_id ?? row?.id ?? null;
}
function normalizeMembershipSites(row) {
  if (Array.isArray(row?.sites) && row.sites.length > 0) {
    return row.sites
      .map((site) => {
        const id = String(site?.site_id ?? site?.id ?? "").trim();
        if (!id) return null;
        return {
          id,
          site_id: id,
          is_primary: Boolean(site?.is_primary),
        };
      })
      .filter(Boolean);
  }
  if (Array.isArray(row?.site_ids)) {
    return row.site_ids
      .map((id) => {
        const siteId = String(id || "").trim();
        if (!siteId) return null;
        return {
          id: siteId,
          site_id: siteId,
          is_primary: false,
        };
      })
      .filter(Boolean);
  }
  return [];
}
function buildMembershipsFromInitial(
  initialContact,
  fixedClientId,
  defaultClientId,
  clientList,
  { forcePrimary = false } = {},
) {
  const fromClients = Array.isArray(initialContact?.clients) ? initialContact.clients : [];
  let memberships = fromClients
    .map((row) => {
      const clientId = membershipClientId(row);
      if (!clientId) return null;
      const listed = clientList.find((c) => String(c.id) === String(clientId));
      return {
        client_id: clientId,
        name: row.name || listed?.name || "",
        poste: row.poste || "",
        is_primary: Boolean(row.is_primary),
        sites: normalizeMembershipSites(row),
      };
    })
    .filter(Boolean);
  if (memberships.length === 0) {
    const fallbackId = initialContact?.client_id ?? fixedClientId ?? defaultClientId ?? null;
    if (fallbackId) {
      const listed = clientList.find((c) => String(c.id) === String(fallbackId));
      const fromFlatSites = Array.isArray(initialContact?.sites)
        ? initialContact.sites.filter(
            (site) => String(site.client_id || fallbackId) === String(fallbackId),
          )
        : [];
      memberships = [
        {
          client_id: fallbackId,
          name: listed?.name || initialContact?.client_name || "",
          poste: initialContact?.poste || "",
          is_primary: forcePrimary,
          sites: normalizeMembershipSites({
            sites: fromFlatSites,
          }),
        },
      ];
    }
  }
  if (fixedClientId && !memberships.some((m) => String(m.client_id) === String(fixedClientId))) {
    const listed = clientList.find((c) => String(c.id) === String(fixedClientId));
    memberships = [
      ...memberships,
      {
        client_id: fixedClientId,
        name: listed?.name || "",
        poste: "",
        is_primary: forcePrimary,
        sites: [],
      },
    ];
  }
  if (forcePrimary && fixedClientId) {
    memberships = memberships.map((m) =>
      String(m.client_id) === String(fixedClientId)
        ? {
            ...m,
            is_primary: true,
          }
        : m,
    );
  }
  return memberships;
}
function serializeMemberships(list) {
  return (Array.isArray(list) ? list : [])
    .map((m) => {
      const sitesKey = normalizeMembershipSites(m)
        .map((site) => `${site.site_id}:${site.is_primary ? 1 : 0}`)
        .sort()
        .join(",");
      return `${m.client_id}:${m.is_primary ? 1 : 0}:${m.poste || ""}:${sitesKey}`;
    })
    .sort()
    .join("|");
}
function MembershipSitesPicker({
  clientId,
  clientList,
  selectedSites,
  copy,
  expanded = false,
  onToggleExpand,
  onToggleSite,
  onToggleSitePrimary,
}) {
  const availableSites = useMemo(() => {
    const listed = clientList.find((c) => String(c.id) === String(clientId));
    return normalizeClientSites(listed?.sites);
  }, [clientList, clientId]);
  if (availableSites.length === 0) return null;
  const normalizedSelected = normalizeMembershipSites({
    sites: selectedSites,
  });
  const selectedMap = new Map(normalizedSelected.map((site) => [site.site_id, site]));
  const selectedCount = normalizedSelected.length;
  const toggleLabel =
    selectedCount > 0
      ? interpolate(copy.sitesCount || "{count}", {
          count: selectedCount,
        })
      : copy.sitesCountNone || copy.sitesLabel;
  return (
    <>
      <button
        type="button"
        className={styles.membershipSitesToggle}
        onClick={onToggleExpand}
        aria-expanded={expanded}
        aria-label={copy.toggleSitesAria || toggleLabel}
      >
        <Icon icon="mdi:map-marker-outline" aria-hidden />
        <span>{toggleLabel}</span>
        <Icon icon={expanded ? "mdi:chevron-up" : "mdi:chevron-down"} aria-hidden />
      </button>
      {expanded ? (
        <div className={styles.membershipSitesBody}>
          {availableSites.map((site) => {
            const siteId = getSiteId(site) || site.id;
            const selected = selectedMap.get(String(siteId));
            const checked = Boolean(selected);
            const label = getSiteDisplayName(site);
            return (
              <div key={siteId} className={styles.membershipSiteRow}>
                <label className={styles.primaryContactToggle}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleSite(clientId, siteId)}
                  />
                  <span>{label}</span>
                </label>
                {checked ? (
                  <label className={styles.primaryContactToggle}>
                    <input
                      type="checkbox"
                      checked={Boolean(selected?.is_primary)}
                      onChange={() => onToggleSitePrimary(clientId, siteId)}
                    />
                    {copy.primaryForSite}
                  </label>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </>
  );
}
export default function ContactFormModal({
  open = true,
  initialContact = null,
  clients = [],
  defaultClientId = null,
  fixedClientId = null,
  lockedEnterpriseLabel = "",
  draftMode = false,
  hideEnterpriseSection = false,
  stacked = false,
  initialSection = null,
  seedCommunicationType = null,
  onClose,
  onSuccess,
  onDraftSave,
}) {
  const locale = useAppLocale();
  const commonCopy = useCommonCopy();
  const copy = useMemo(() => getContactFormModalCopy(locale), [locale]);
  const formSections = useMemo(() => getContactFormSections(locale), [locale]);
  const civilityCards = useMemo(() => getContactCivilityCards(locale), [locale]);
  const isEditing = Boolean(initialContact?.id);
  const lockedClientId = fixedClientId ?? null;
  const isEnterpriseLocked = Boolean(
    lockedClientId || lockedEnterpriseLabel || hideEnterpriseSection,
  );
  const clientList = useMemo(() => (Array.isArray(clients) ? clients : []), [clients]);
  const [form, setForm] = useState(() =>
    buildContactFormFromInitial(initialContact, fixedClientId ?? defaultClientId),
  );
  const [initialSnapshot, setInitialSnapshot] = useState(() =>
    cloneContactFormSnapshot(
      buildContactFormFromInitial(initialContact, fixedClientId ?? defaultClientId),
    ),
  );
  const [memberships, setMemberships] = useState(() =>
    buildMembershipsFromInitial(
      initialContact,
      lockedClientId,
      defaultClientId,
      Array.isArray(clients) ? clients : [],
      {
        forcePrimary: draftMode,
      },
    ),
  );
  const [initialMembershipsSnapshot, setInitialMembershipsSnapshot] = useState(() =>
    serializeMemberships(
      buildMembershipsFromInitial(
        initialContact,
        lockedClientId,
        defaultClientId,
        Array.isArray(clients) ? clients : [],
        {
          forcePrimary: draftMode,
        },
      ),
    ),
  );
  const [activeSection, setActiveSection] = useState("identity");
  const { trackRef: navTrackRef, indicator: navIndicator } = useFinderNavIndicator([
    activeSection,
    open,
  ]);
  const [saving, setSaving] = useState(false);
  const [enterpriseSearch, setEnterpriseSearch] = useState("");
  const [enterpriseDropdownOpen, setEnterpriseDropdownOpen] = useState(false);
  const [enterpriseDropdownStyle, setEnterpriseDropdownStyle] = useState(null);
  const [expandedMembershipSites, setExpandedMembershipSites] = useState(() => new Set());
  const [portalEmailConfirm, setPortalEmailConfirm] = useState(null);
  const enterpriseAutocompleteRef = useRef(null);
  const enterpriseDropdownRef = useRef(null);
  // Reset only when the modal opens or the edited contact / locked client changes —
  // not when parents pass a new `clients` / `initialContact` object reference each render.
  const formSessionKey = `${initialContact?.id ?? "new"}|${lockedClientId ?? ""}|${defaultClientId ?? ""}|${initialSection || ""}|${seedCommunicationType || ""}`;
  const lastFormSessionKeyRef = useRef(null);
  const hasChanges = useMemo(() => {
    const formChanged = !contactFormsEqual(form, initialSnapshot);
    const membershipsChanged = serializeMemberships(memberships) !== initialMembershipsSnapshot;
    return formChanged || membershipsChanged;
  }, [form, initialSnapshot, memberships, initialMembershipsSnapshot]);
  useEffect(() => {
    if (!open) {
      lastFormSessionKeyRef.current = null;
      return;
    }
    if (lastFormSessionKeyRef.current === formSessionKey) return;
    lastFormSessionKeyRef.current = formSessionKey;
    let nextForm = buildContactFormFromInitial(initialContact, lockedClientId ?? defaultClientId);
    if (seedCommunicationType === "email" || seedCommunicationType === "telephone") {
      const existing = Array.isArray(nextForm.communications) ? nextForm.communications : [];
      const hasSameType = existing.some((entry) => entry.type === seedCommunicationType);
      nextForm = {
        ...nextForm,
        communications: enforcePrimaryCommunications([
          ...existing,
          createCommunicationEntry(seedCommunicationType, {
            isPrimary: !hasSameType,
          }),
        ]),
      };
    }
    const nextMemberships = buildMembershipsFromInitial(
      initialContact,
      lockedClientId,
      defaultClientId,
      clientList,
      {
        forcePrimary: draftMode,
      },
    );
    setForm(nextForm);
    setInitialSnapshot(cloneContactFormSnapshot(nextForm));
    setMemberships(nextMemberships);
    setInitialMembershipsSnapshot(serializeMemberships(nextMemberships));
    setActiveSection(initialSection || "identity");
    setEnterpriseDropdownOpen(false);
    setEnterpriseSearch("");
    setExpandedMembershipSites(new Set());
    setPortalEmailConfirm(null);
  }, [
    open,
    formSessionKey,
    initialContact,
    lockedClientId,
    defaultClientId,
    clientList,
    draftMode,
    initialSection,
    seedCommunicationType,
  ]);
  useEffect(() => {
    if (!open || clientList.length === 0) return;
    setMemberships((prev) => {
      let changed = false;
      const next = prev.map((m) => {
        if (m.name) return m;
        const listed = clientList.find((c) => String(c.id) === String(m.client_id));
        if (!listed?.name) return m;
        changed = true;
        return {
          ...m,
          name: listed.name,
        };
      });
      return changed ? next : prev;
    });
  }, [open, clientList]);
  useEffect(() => {
    if (!open || !enterpriseDropdownOpen) return undefined;
    const handleClickOutside = (e) => {
      const target = e.target;
      if (
        enterpriseAutocompleteRef.current?.contains(target) ||
        enterpriseDropdownRef.current?.contains(target)
      ) {
        return;
      }
      setEnterpriseDropdownOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open, enterpriseDropdownOpen]);
  const updateEnterpriseDropdownPosition = useCallback(() => {
    const anchor = enterpriseAutocompleteRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      120,
      Math.min(ENTERPRISE_DROPDOWN_MAX_HEIGHT, openUp ? spaceAbove : spaceBelow),
    );
    setEnterpriseDropdownStyle({
      position: "fixed",
      left: rect.left,
      width: rect.width,
      zIndex: getModalDropdownZIndex(),
      maxHeight,
      pointerEvents: "auto",
      ...(openUp
        ? {
            top: rect.top - 4,
            transform: "translateY(-100%)",
          }
        : {
            top: rect.bottom + 4,
          }),
    });
  }, []);
  useLayoutEffect(() => {
    if (!enterpriseDropdownOpen) {
      setEnterpriseDropdownStyle(null);
      return undefined;
    }
    updateEnterpriseDropdownPosition();
    return undefined;
  }, [enterpriseDropdownOpen, updateEnterpriseDropdownPosition]);
  useEffect(() => {
    if (!enterpriseDropdownOpen) return undefined;
    const onReposition = () => updateEnterpriseDropdownPosition();
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [enterpriseDropdownOpen, updateEnterpriseDropdownPosition]);
  const visibleSections = useMemo(
    () => formSections.filter((section) => section.id !== "status"),
    [formSections],
  );
  useEffect(() => {
    if (!visibleSections.some((section) => section.id === activeSection)) {
      setActiveSection(visibleSections[0]?.id || "identity");
    }
  }, [activeSection, visibleSections]);
  const patchForm = useCallback((patch) => {
    setForm((prev) => ({
      ...prev,
      ...patch,
    }));
  }, []);
  const selectedClientIds = useMemo(
    () => new Set(memberships.map((m) => String(m.client_id))),
    [memberships],
  );
  const filteredClients = useMemo(() => {
    const query = enterpriseSearch.trim().toLowerCase();
    const available = clientList.filter((c) => !selectedClientIds.has(String(c.id)));
    if (!query) return available.slice(0, 12);
    return available
      .filter((c) => getClientLabel(c, copy).toLowerCase().includes(query))
      .slice(0, 12);
  }, [clientList, enterpriseSearch, copy, selectedClientIds]);
  const lockedClient = useMemo(() => {
    if (!lockedClientId) return null;
    return clientList.find((c) => String(c.id) === String(lockedClientId)) || null;
  }, [clientList, lockedClientId]);
  const hasEnterprise = Boolean(
    memberships.length > 0 || lockedClientId || (isEnterpriseLocked && lockedEnterpriseLabel),
  );
  const hasEmptyCommunicationDrafts = hasIncompleteCommunications(form.communications);
  const sectionMeta = useMemo(
    () => ({
      identity: Boolean(form.nom?.trim()),
      coordinates: false,
      enterprise: hasEnterprise,
      status: false,
    }),
    [form.nom, hasEnterprise],
  );
  const isSectionIncomplete = (sectionId) => {
    if (sectionId === "identity" && !sectionMeta.identity) return true;
    if (sectionId === "enterprise" && !isEnterpriseLocked && !sectionMeta.enterprise) return true;
    if (sectionId === "coordinates" && hasEmptyCommunicationDrafts) return true;
    return false;
  };
  const addMembership = useCallback(
    (client) => {
      if (!client?.id) return;
      setMemberships((prev) => {
        if (prev.some((m) => String(m.client_id) === String(client.id))) return prev;
        return [
          ...prev,
          {
            client_id: client.id,
            name: getClientLabel(client, copy),
            poste: "",
            is_primary: prev.length === 0,
            sites: [],
          },
        ];
      });
      setEnterpriseSearch("");
      setEnterpriseDropdownOpen(false);
      patchForm({
        client_id: form.client_id || client.id,
      });
    },
    [copy, form.client_id, patchForm],
  );
  const removeMembership = useCallback(
    (clientId) => {
      if (lockedClientId && String(clientId) === String(lockedClientId)) return;
      setMemberships((prev) => {
        const next = prev.filter((m) => String(m.client_id) !== String(clientId));
        if (next.length > 0 && !next.some((m) => m.is_primary)) {
          next[0] = { ...next[0], is_primary: true };
        }
        return next;
      });
    },
    [lockedClientId],
  );
  const toggleMembershipPrimary = useCallback(
    (clientId) => {
      if (!clientId) return;
      setMemberships((prev) => {
        if (!prev.some((m) => String(m.client_id) === String(clientId))) {
          const listed = clientList.find((c) => String(c.id) === String(clientId));
          return [
            ...prev.map((m) => ({ ...m, is_primary: false })),
            {
              client_id: clientId,
              name: listed?.name || "",
              poste: form.poste || "",
              is_primary: true,
              sites: [],
            },
          ];
        }
        return prev.map((m) => ({
          ...m,
          is_primary: String(m.client_id) === String(clientId),
        }));
      });
    },
    [clientList, form.poste],
  );
  const toggleMembershipSitesExpand = useCallback((clientId) => {
    if (!clientId) return;
    setExpandedMembershipSites((prev) => {
      const next = new Set(prev);
      const key = String(clientId);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const toggleMembershipSite = useCallback(
    (clientId, siteId) => {
      if (!clientId || !siteId) return;
      setMemberships((prev) => {
        const ensureRow = (list) => {
          if (list.some((m) => String(m.client_id) === String(clientId))) return list;
          const listed = clientList.find((c) => String(c.id) === String(clientId));
          return [
            ...list,
            {
              client_id: clientId,
              name: listed?.name || "",
              poste: form.poste || "",
              is_primary: false,
              sites: [],
            },
          ];
        };
        return ensureRow(prev).map((m) => {
          if (String(m.client_id) !== String(clientId)) return m;
          const current = normalizeMembershipSites(m);
          const exists = current.some((site) => String(site.site_id) === String(siteId));
          const nextSites = exists
            ? current.filter((site) => String(site.site_id) !== String(siteId))
            : [
                ...current,
                {
                  id: String(siteId),
                  site_id: String(siteId),
                  is_primary: false,
                },
              ];
          return {
            ...m,
            sites: nextSites,
          };
        });
      });
    },
    [clientList, form.poste],
  );
  const toggleMembershipSitePrimary = useCallback((clientId, siteId) => {
    if (!clientId || !siteId) return;
    setMemberships((prev) =>
      prev.map((m) => {
        if (String(m.client_id) !== String(clientId)) return m;
        const current = normalizeMembershipSites(m);
        if (!current.some((site) => String(site.site_id) === String(siteId))) return m;
        return {
          ...m,
          sites: current.map((site) =>
            String(site.site_id) === String(siteId)
              ? {
                  ...site,
                  is_primary: !site.is_primary,
                }
              : site,
          ),
        };
      }),
    );
  }, []);
  const validateForm = () => {
    if (!form.nom?.trim()) {
      showError(copy.validation.nameRequired);
      setActiveSection("identity");
      return false;
    }
    if (!hasEnterprise && !draftMode) {
      showError(copy.validation.enterpriseRequired);
      setActiveSection("enterprise");
      return false;
    }
    const commError = validateContactCommunicationsLocalized(form.communications, locale);
    if (commError) {
      showError(commError);
      setActiveSection("coordinates");
      return false;
    }
    return true;
  };
  const performSave = async (payload, primaryEmailChanged) => {
    try {
      setSaving(true);
      if (draftMode) {
        await Promise.resolve(onDraftSave?.(payload));
        showSuccess(copy.successMessage(Boolean(form.id)));
        setPortalEmailConfirm(null);
        onClose?.();
        return;
      }
      if (isEditing) {
        const updated = await updateContact(form.id, {
          ...payload,
          ...(primaryEmailChanged ? { sync_portal_email: true } : {}),
        });
        showSuccess(primaryEmailChanged ? copy.portalEmailSuccess : copy.successUpdate);
        onSuccess?.(updated);
        window.dispatchEvent(new Event("refreshContacts"));
      } else {
        const created = await addContact(payload);
        showSuccess(copy.successCreate);
        onSuccess?.(created);
        window.dispatchEvent(new Event("refreshContacts"));
      }
      setPortalEmailConfirm(null);
      onClose?.();
    } catch (error) {
      showError(error.message || copy.errorSave);
    } finally {
      setSaving(false);
    }
  };
  const handleSubmit = async () => {
    if (!validateForm()) return;
    const preparedCommunications = enforcePrimaryCommunications(
      (form.communications || []).filter((entry) => String(entry.value ?? "").trim()),
    );
    const synced = syncLegacyContactFields(preparedCommunications);
    let nextMemberships = memberships.map((m) => ({
      client_id: m.client_id,
      poste: m.poste || form.poste?.trim() || null,
      is_primary: Boolean(m.is_primary),
      sites: normalizeMembershipSites(m),
    }));
    if (
      lockedClientId &&
      !nextMemberships.some((m) => String(m.client_id) === String(lockedClientId))
    ) {
      nextMemberships = [
        ...nextMemberships,
        {
          client_id: lockedClientId,
          poste: form.poste?.trim() || null,
          is_primary: Boolean(draftMode),
          sites: [],
        },
      ];
    }
    if (draftMode && lockedClientId) {
      nextMemberships = nextMemberships.map((m) =>
        String(m.client_id) === String(lockedClientId)
          ? {
              ...m,
              is_primary: true,
            }
          : m,
      );
    }
    const resolvedHome = lockedClientId ?? nextMemberships[0]?.client_id ?? null;
    const payload = {
      nom: form.nom.trim(),
      prenom: form.prenom?.trim() || null,
      sexe: form.sexe?.trim() || null,
      email: synced.email,
      telephone: synced.telephone,
      communications: synced.communications,
      poste: form.poste?.trim() || null,
      statut: form.statut || "actif",
      client_id: resolvedHome,
      memberships: nextMemberships,
    };
    const previousPrimaryEmail = resolvePrimaryEmail(initialSnapshot);
    const nextPrimaryEmail = String(synced.email || "").trim();
    const hasPortalAccount = getPortalStatusFromContact(initialContact) !== "none";
    const primaryEmailChanged =
      hasPortalAccount &&
      previousPrimaryEmail &&
      nextPrimaryEmail &&
      previousPrimaryEmail.toLowerCase() !== nextPrimaryEmail.toLowerCase();
    if (primaryEmailChanged) {
      setPortalEmailConfirm({
        payload,
        previousPrimaryEmail,
        nextPrimaryEmail,
      });
      return;
    }
    await performSave(payload, false);
  };
  const handlePortalEmailConfirm = async () => {
    if (!portalEmailConfirm) return;
    await performSave(portalEmailConfirm.payload, true);
  };
  if (!open) return null;
  const modalTitle = draftMode ? copy.draftPrimaryTitle : copy.modalTitle(isEditing);
  const formValid =
    Boolean(form.nom?.trim()) && (draftMode || hasEnterprise) && !hasEmptyCommunicationDrafts;
  const submitDisabled = saving || !formValid || (isEditing && !hasChanges && !draftMode);
  const renderSectionContent = () => {
    const section = visibleSections.find((s) => s.id === activeSection);
    switch (activeSection) {
      case "identity":
        return (
          <div className={styles.sectionFill}>
            <div className={`${styles.sectionHead} ${styles.sectionPinned}`}>
              <h3 className={styles.sectionTitle}>{section?.label}</h3>
            </div>
            <div className={styles.sectionScroll}>
              <div className={styles.fieldGrid2}>
                <div className={`${styles.field} ${styles.fieldFull}`}>
                  <span className={styles.label} id="contact-form-sexe-label">
                    {copy.civility}
                  </span>
                  <div
                    className={styles.modulesGrid}
                    role="group"
                    aria-labelledby="contact-form-sexe-label"
                  >
                    {civilityCards.map((option) => {
                      const isActive = form.sexe === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          className={`${styles.moduleTile} ${isActive ? styles.moduleTileActive : ""}`}
                          onClick={() =>
                            patchForm({
                              sexe: isActive ? "" : option.value,
                            })
                          }
                          aria-pressed={isActive}
                        >
                          {isActive && (
                            <Icon
                              icon="mdi:check-circle"
                              className={styles.moduleCheck}
                              aria-hidden
                            />
                          )}
                          <Icon icon={option.icon} className={styles.moduleTileIcon} aria-hidden />
                          <span className={styles.moduleTileLabel}>{option.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <UiKitField label={copy.firstName} htmlFor="contact-form-prenom">
                  <UiKitInput
                    id="contact-form-prenom"
                    type="text"
                    value={form.prenom || ""}
                    onChange={(e) => patchForm({ prenom: e.target.value })}
                    placeholder={copy.firstNamePlaceholder}
                    autoFocus={!isEditing}
                  />
                </UiKitField>
                <UiKitField label={copy.lastName} htmlFor="contact-form-nom" required>
                  <UiKitInput
                    id="contact-form-nom"
                    type="text"
                    value={form.nom || ""}
                    onChange={(e) => patchForm({ nom: e.target.value })}
                    placeholder={copy.lastNamePlaceholder}
                    autoFocus={isEditing}
                    required
                  />
                </UiKitField>
              </div>
            </div>
          </div>
        );
      case "coordinates":
        return (
          <div className={styles.sectionFill}>
            <div className={`${styles.sectionHead} ${styles.sectionPinned}`}>
              <h3 className={styles.sectionTitle}>{section?.label}</h3>
            </div>
            <ContactCommunicationsEditor
              communications={form.communications || []}
              onChange={(communications) =>
                patchForm({
                  communications,
                })
              }
            />
          </div>
        );
      case "enterprise":
        return (
          <div className={styles.sectionFill}>
            <div className={`${styles.sectionHead} ${styles.sectionPinned}`}>
              <h3 className={styles.sectionTitle}>{section?.label}</h3>
            </div>
            <div className={styles.sectionPinned}>
              {isEnterpriseLocked ? null : (
                <>
                  <UiKitField
                    label={copy.addCompany || copy.selectCompany || copy.enterpriseLabel}
                    htmlFor="contact-form-enterprise"
                    required={memberships.length === 0}
                  >
                    <div className={styles.autocomplete} ref={enterpriseAutocompleteRef}>
                      <UiKitInput
                        id="contact-form-enterprise"
                        type="text"
                        placeholder={copy.searchEnterprise}
                        value={enterpriseSearch}
                        onChange={(e) => {
                          setEnterpriseSearch(e.target.value);
                          setEnterpriseDropdownOpen(true);
                        }}
                        onFocus={() => setEnterpriseDropdownOpen(true)}
                        autoComplete="off"
                      />
                    </div>
                  </UiKitField>
                  {enterpriseDropdownOpen
                    ? createPortal(
                        <div
                          ref={enterpriseDropdownRef}
                          className={styles.dropdownPortal}
                          style={
                            enterpriseDropdownStyle || {
                              position: "fixed",
                              top: 0,
                              left: 0,
                              width: 280,
                              visibility: "hidden",
                              pointerEvents: "none",
                              zIndex: getModalDropdownZIndex(),
                            }
                          }
                          role="listbox"
                        >
                          {filteredClients.length === 0 ? (
                            <div className={styles.dropdownEmpty}>{copy.noEnterprise}</div>
                          ) : (
                            filteredClients.map((client) => (
                              <button
                                key={client.id}
                                type="button"
                                className={styles.dropdownOption}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => addMembership(client)}
                              >
                                {getClientLabel(client, copy)}
                              </button>
                            ))
                          )}
                        </div>,
                        document.body,
                      )
                    : null}
                </>
              )}
              <UiKitField label={copy.posteLabel} htmlFor="contact-form-poste">
                <UiKitInput
                  id="contact-form-poste"
                  type="text"
                  value={form.poste || ""}
                  onChange={(e) => patchForm({ poste: e.target.value })}
                  placeholder={copy.postePlaceholder}
                />
              </UiKitField>
            </div>
            <div className={styles.sectionScroll}>
              {isEnterpriseLocked ? (
                <div className={styles.membershipList}>
                  <div className={styles.membershipRow}>
                    <div className={styles.membershipRowMain}>
                      <span className={styles.membershipRowName}>
                        {lockedClientId
                          ? getClientLabel(lockedClient, copy) || copy.currentClient
                          : lockedEnterpriseLabel || copy.enterprisePendingName}
                      </span>
                      {!draftMode && (lockedClientId || memberships[0]?.client_id) ? (
                        <button
                          type="button"
                          className={`${styles.membershipPrimaryBtn} ${Boolean((memberships.find((m) => String(m.client_id) === String(lockedClientId || memberships[0]?.client_id)) || memberships[0])?.is_primary) ? styles.membershipPrimaryBtnActive : ""}`}
                          onClick={() =>
                            toggleMembershipPrimary(lockedClientId || memberships[0]?.client_id)
                          }
                          aria-pressed={Boolean(
                            (
                              memberships.find(
                                (m) =>
                                  String(m.client_id) ===
                                  String(lockedClientId || memberships[0]?.client_id),
                              ) || memberships[0]
                            )?.is_primary,
                          )}
                          title={copy.primaryForCompany}
                        >
                          <Icon icon="mdi:star" aria-hidden />
                          {copy.primaryShort || copy.primaryForCompany}
                        </button>
                      ) : null}
                    </div>
                    {!draftMode && (lockedClientId || memberships[0]?.client_id) ? (
                      <MembershipSitesPicker
                        clientId={lockedClientId || memberships[0]?.client_id}
                        clientList={clientList}
                        selectedSites={
                          (
                            memberships.find(
                              (m) =>
                                String(m.client_id) ===
                                String(lockedClientId || memberships[0]?.client_id),
                            ) || memberships[0]
                          )?.sites || []
                        }
                        copy={copy}
                        expanded={expandedMembershipSites.has(
                          String(lockedClientId || memberships[0]?.client_id),
                        )}
                        onToggleExpand={() =>
                          toggleMembershipSitesExpand(lockedClientId || memberships[0]?.client_id)
                        }
                        onToggleSite={toggleMembershipSite}
                        onToggleSitePrimary={toggleMembershipSitePrimary}
                      />
                    ) : null}
                  </div>
                </div>
              ) : memberships.length > 0 ? (
                <div className={styles.membershipList}>
                  {memberships.map((membership) => {
                    const label = membership.name || copy.getClientLabel(membership.client_id);
                    const clientKey = String(membership.client_id);
                    return (
                      <div key={membership.client_id} className={styles.membershipRow}>
                        <div className={styles.membershipRowMain}>
                          <span className={styles.membershipRowName} title={label}>
                            {label}
                          </span>
                          <button
                            type="button"
                            className={`${styles.membershipPrimaryBtn} ${membership.is_primary ? styles.membershipPrimaryBtnActive : ""}`}
                            onClick={() => toggleMembershipPrimary(membership.client_id)}
                            aria-pressed={Boolean(membership.is_primary)}
                            title={copy.primaryForCompany}
                          >
                            <Icon icon="mdi:star" aria-hidden />
                            {copy.primaryShort || copy.primaryForCompany}
                          </button>
                          <button
                            type="button"
                            className={styles.membershipRemoveBtn}
                            onClick={() => removeMembership(membership.client_id)}
                            aria-label={interpolate(copy.removeCompanyAria || "{name}", {
                              name: label,
                            })}
                          >
                            <Icon icon="mdi:close" aria-hidden />
                          </button>
                        </div>
                        <MembershipSitesPicker
                          clientId={membership.client_id}
                          clientList={clientList}
                          selectedSites={membership.sites || []}
                          copy={copy}
                          expanded={expandedMembershipSites.has(clientKey)}
                          onToggleExpand={() => toggleMembershipSitesExpand(membership.client_id)}
                          onToggleSite={toggleMembershipSite}
                          onToggleSitePrimary={toggleMembershipSitePrimary}
                        />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className={styles.hint}>{copy.noEnterprise}</p>
              )}
            </div>
          </div>
        );
      default:
        return null;
    }
  };
  return createPortal(
    <div
      className={`${styles.overlay} ${stacked ? styles.overlayStacked : ""}`}
      onClick={portalEmailConfirm || saving ? undefined : onClose}
      role="presentation"
    >
      <div
        className={styles.shell}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="contact-form-modal-title"
      >
        <div className={styles.accentBar} aria-hidden />
        <header className={styles.header}>
          <div className={styles.headerMain}>
            <div className={styles.headerIconWrap} aria-hidden>
              <Icon icon={isEditing ? "mdi:account-edit-outline" : "mdi:account-plus-outline"} />
            </div>
            <div className={styles.headerText}>
              <p className={styles.eyebrow}>{copy.eyebrow}</p>
              <h2 className={styles.title} id="contact-form-modal-title">
                {modalTitle}
              </h2>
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
                  disabled={saving || Boolean(portalEmailConfirm)}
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
              disabled={saving || Boolean(portalEmailConfirm)}
              aria-label={copy.close}
              icon="mdi:close"
            />
          </div>
        </header>

        <div className={styles.body}>
          <aside className={`${kit.finderSidebar} ${styles.modalNav}`} aria-label={copy.navAria}>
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
                      className={`${kit.finderItemLabel} ${isSectionIncomplete(section.id) ? styles.navItemLabelRequired : ""}`}
                    >
                      {section.label}
                    </span>
                    {section.id === "identity" && sectionMeta.identity ? (
                      <span className={styles.navBadge}>✓</span>
                    ) : null}
                    {section.id === "enterprise" && sectionMeta.enterprise ? (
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
          <span className={styles.footerHint}>
            {isEditing && (hasChanges ? copy.footerUnsaved : copy.footerNoChanges)}
          </span>
          <div className={styles.footerActions}>
            <UiKitButton type="button" variant="secondary" onClick={onClose} disabled={saving}>
              {commonCopy.cancel}
            </UiKitButton>
            <UiKitButton
              type="button"
              variant="primary"
              onClick={handleSubmit}
              disabled={submitDisabled}
              icon={saving ? undefined : isEditing ? "mdi:content-save-outline" : "mdi:check"}
            >
              {saving ? (
                <>
                  <Icon icon="mdi:loading" className={styles.spinning} aria-hidden />
                  {commonCopy.saving}
                </>
              ) : isEditing ? (
                commonCopy.save
              ) : draftMode ? (
                copy.validateContact
              ) : (
                copy.createContact
              )}
            </UiKitButton>
          </div>
        </footer>
        <ContactPortalEmailChangeModal
          embedded
          open={Boolean(portalEmailConfirm)}
          previousEmail={portalEmailConfirm?.previousPrimaryEmail || ""}
          nextEmail={portalEmailConfirm?.nextPrimaryEmail || ""}
          saving={saving}
          onClose={() => {
            if (saving) return;
            setPortalEmailConfirm(null);
          }}
          onConfirm={handlePortalEmailConfirm}
        />
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
