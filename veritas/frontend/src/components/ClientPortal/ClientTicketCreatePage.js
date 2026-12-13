import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useOutletContext } from "react-router-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  addPortalTicketComment,
  createPortalTicket,
  fetchPortalDashboard,
  fetchPortalTickets,
  fetchPortalSupportForms,
} from "../../api/portal/clientPortalTickets";
import { useAuthContext } from "../../contexts/AuthContext";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { interpolate } from "../../i18n/translate";
import SmartTooltip from "../SmartTooltip";
import { serializeEquipmentInfo } from "../TicketPage/ticketEquipmentUtils";
import SalesFormFieldsRenderer, {
  buildDynamicFieldLines,
  filterVisibleFields,
  validateDynamicFields,
} from "../TicketPage/sales/SalesFormFieldsRenderer";
import {
  findFormClientFieldKey,
  findFormEquipmentFieldKeys,
  isFileField,
} from "../../utils/tickets/salesFormFieldTypes";
import {
  collectSupportFormFiles,
  resolveTicketContentFromSupportForm,
} from "../../utils/tickets/supportFormTicketContent";
import { filterBySite, getItemSiteValue } from "../../utils/clients/siteFilterUtils";
import { getTicketLinkLabel, getTicketLinkSearchText } from "../TicketPage/ticketLinkUtils";
import portalLayout from "./ClientDashboard.module.css";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";
import account from "../Misc/AccountPage/AccountPage.module.css";
import s from "../TicketPage/create/TicketCreatePage.module.css";
import { getClientPortalCopy } from "./clientPortalI18n";
import { filterPortalTicketsBySite, getPortalEquipmentSiteById } from "./portalSiteFilter";
import {
  buildAvailabilityContactSlots,
  buildPortalClientEquipments,
  formatContactSlotLabel,
  getEquipmentLinkLabel,
  getEquipmentLinkSearchText,
  getEquipmentTypeLabel,
  getTodayDateString,
  serializeContactSlots,
} from "./clientPortalTicketCreateUtils";
import pageStyles from "./ClientPortalPages.module.css";
import { PortalHeader } from "./kit/PortalKit";
import TicketCreateWizard from "../TicketPage/create/TicketCreateWizard";
import { CloseIcon } from "../Misc/Icons/AppIcons";
const TIP_ICONS = [
  "mdi:text-box-search-outline",
  "mdi:alert-circle-outline",
  "mdi:history",
  "mdi:paperclip",
];
const TICKET_KIND_KEYS = ["incident", "demande", "probleme", "changement"];
const MAX_ATTACHMENT_SIZE_BYTES = 15 * 1024 * 1024;
const MAX_ATTACHMENT_FILES = 10;
const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".doc",
  ".docx",
  ".csv",
  ".xls",
  ".xlsx",
  ".mp4",
  ".3gp",
  ".mp3",
  ".mpeg",
  ".ogg",
  ".aac",
  ".amr",
  ".m4a",
]);
const ATTACHMENT_ACCEPT =
  ".pdf,.jpg,.jpeg,.png,.doc,.docx,.csv,.xls,.xlsx,.mp4,.3gp,.mp3,.mpeg,.ogg,.aac,.amr,.m4a";
const RECAP_TYPE_BADGE = {
  incident: s.recapTypeBadge_incident,
  demande: s.recapTypeBadge_demande,
  probleme: s.recapTypeBadge_probleme,
  changement: s.recapTypeBadge_changement,
};
function validateAttachmentFiles(files = [], copy) {
  const tc = copy.ticket.create;
  const formatsLabel = copy.ATTACHMENT_FORMATS_LABEL;
  for (const file of files) {
    const name = String(file?.name || "");
    const ext = name.includes(".") ? `.${name.split(".").pop().toLowerCase()}` : "";
    if (!ALLOWED_ATTACHMENT_EXTENSIONS.has(ext)) {
      throw new Error(
        interpolate(tc.invalidFileType, {
          formats: formatsLabel,
        }),
      );
    }
    if (Number(file?.size || 0) > MAX_ATTACHMENT_SIZE_BYTES) {
      throw new Error(
        interpolate(tc.fileTooLarge, {
          name,
        }),
      );
    }
  }
}
function mergeAttachmentFiles(currentFiles = [], nextFiles = []) {
  const merged = [...currentFiles];
  const existingKeys = new Set(
    currentFiles.map((file) => `${file.name}-${file.size}-${file.lastModified || 0}`),
  );
  nextFiles.forEach((file) => {
    const key = `${file.name}-${file.size}-${file.lastModified || 0}`;
    if (!existingKeys.has(key)) {
      existingKeys.add(key);
      merged.push(file);
    }
  });
  return merged.slice(0, MAX_ATTACHMENT_FILES);
}
function TicketCreateTipsTooltip({ tips, title }) {
  return (
    <div className={s.tipsTooltip}>
      <p className={s.tipsTooltipTitle}>{title}</p>
      <ul className={s.tipList}>
        {tips.map((text, index) => (
          <li key={TIP_ICONS[index] || index} className={s.tipItem}>
            <Icon
              icon={TIP_ICONS[index] || "mdi:information-outline"}
              className={s.tipIcon}
              aria-hidden
            />
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
function SectionPanel({ title, description, children, className, headerExtra }) {
  const allowOverflow = Boolean(className && String(className).includes("panelAllowOverflow"));
  return (
    <section
      className={`${account.sectionPanel} ${allowOverflow ? account.sectionPanelOverflow : ""} ${className || ""}`.trim()}
      style={
        allowOverflow
          ? {
              overflow: "visible",
            }
          : undefined
      }
    >
      {(title || description || headerExtra) && (
        <header
          className={`${account.sectionHeader} ${headerExtra ? s.sectionHeaderInline : ""}`.trim()}
        >
          <div className={s.sectionHeaderMain}>
            {title ? <h2 className={account.sectionTitle}>{title}</h2> : null}
            {description ? <p className={account.sectionDesc}>{description}</p> : null}
          </div>
          {headerExtra}
        </header>
      )}
      <div
        className={`${account.sectionBody} ${allowOverflow ? s.panelBodyAllowOverflow : ""}`.trim()}
      >
        {children}
      </div>
    </section>
  );
}
function useFixedAnchorRect(open, anchorRef) {
  const [coords, setCoords] = useState(null);
  const update = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp = spaceBelow < 140 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(260, Math.max(120, openUp ? spaceAbove : spaceBelow));
    setCoords({
      left: rect.left,
      width: rect.width,
      maxHeight,
      top: openUp ? undefined : rect.bottom - 1,
      bottom: openUp ? window.innerHeight - rect.top + 1 : undefined,
    });
  }, [anchorRef]);
  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return undefined;
    }
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, update]);
  return coords;
}
function RecapRow({ label, value, muted }) {
  return (
    <div className={s.recapRow}>
      <span className={s.recapRowLabel}>{label}</span>
      <span
        className={[s.recapRowValue, muted ? s.recapRowValueMuted : ""].filter(Boolean).join(" ")}
      >
        {value || "-"}
      </span>
    </div>
  );
}
function PortalTicketCreateRecap({
  title,
  description,
  type,
  priority,
  requesterLabel,
  clientLabel,
  attachmentsSummary,
  issueNature,
  attemptedActions,
  availabilitySummary,
  equipmentSummary,
  linkedTicketSummary,
  copy,
  ticketTypes,
  priorityOptions,
}) {
  const tc = copy.ticket.create;
  const typeMeta = ticketTypes.find((item) => item.key === type);
  const priorityMeta = priorityOptions.find((item) => item.key === priority);
  return (
    <div className={s.recapBody}>
      <div className={s.recapHero}>
        <div className={s.recapBadges}>
          <span className={`${s.recapBadge} ${RECAP_TYPE_BADGE[type] || ""}`}>
            <Icon icon={typeMeta?.icon || "mdi:ticket-outline"} className={s.recapBadgeIcon} />
            {typeMeta?.label || type}
          </span>
          <span className={`${s.recapBadge} ${s.recapPriorityBadge}`}>
            <Icon icon={priorityMeta?.icon || "mdi:minus"} className={s.recapBadgeIcon} />
            {priorityMeta?.label || priority}
          </span>
        </div>
        <h3 className={s.recapSubject}>{title.trim() || "-"}</h3>
        {description.trim() ? <p className={s.recapDescText}>{description.trim()}</p> : null}
      </div>

      <div className={s.recapTable}>
        <RecapRow label={tc.recapRequester} value={requesterLabel} muted={!requesterLabel} />
        <RecapRow label={tc.recapCompany} value={clientLabel} muted={!clientLabel} />
        <RecapRow
          label={tc.recapNature}
          value={copy.getIssueNatureLabel(issueNature) || "-"}
          muted={!issueNature}
        />
        {attemptedActions?.trim() ? (
          <RecapRow label={tc.recapAttempted} value={attemptedActions.trim()} />
        ) : null}
        {availabilitySummary && availabilitySummary !== copy.noneFeminine ? (
          <RecapRow label={tc.recapAvailability} value={availabilitySummary} />
        ) : null}
        {equipmentSummary && equipmentSummary !== copy.none ? (
          <RecapRow label={tc.recapEquipment} value={equipmentSummary} />
        ) : null}
        {linkedTicketSummary && linkedTicketSummary !== copy.none ? (
          <RecapRow label={tc.recapLinkedTicket} value={linkedTicketSummary} />
        ) : null}
        {attachmentsSummary && attachmentsSummary !== copy.none ? (
          <RecapRow label={tc.recapDocuments} value={attachmentsSummary} />
        ) : null}
      </div>

      <p className={s.recapAgentNote}>{tc.recapAgentNote}</p>
    </div>
  );
}
export default function ClientTicketCreatePage() {
  const navigate = useNavigate();
  const { user } = useAuthContext();
  const locale = useAppLocale();
  const copy = useMemo(() => getClientPortalCopy(locale), [locale]);
  const tc = copy.ticket.create;
  const ticketTypes = useMemo(() => copy.getTicketTypes(), [copy]);
  const priorityOptions = useMemo(() => copy.getPriorityOptions(), [copy]);
  const issueNatureOptions = useMemo(() => copy.getIssueNatureOptions(), [copy]);
  const {
    dashboard: outletDashboard,
    siteFilter,
    companies: outletCompanies = [],
  } = useOutletContext() || {};
  const attachmentInputRef = useRef(null);
  const linkedTicketDropdownRef = useRef(null);
  const linkedTicketListRef = useRef(null);
  const equipmentDropdownRef = useRef(null);
  const equipmentListRef = useRef(null);
  const [portalDashboard, setPortalDashboard] = useState(outletDashboard || null);
  const [portalTickets, setPortalTickets] = useState([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [supportForms, setSupportForms] = useState([]);
  const [selectedSupportFormId, setSelectedSupportFormId] = useState("");
  const [supportFormValues, setSupportFormValues] = useState({});
  const [wizardStep, setWizardStep] = useState("type");
  const [loadingForms, setLoadingForms] = useState(true);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [attemptedActions, setAttemptedActions] = useState("");
  const [issueNature, setIssueNature] = useState("unsure");
  const [priority, setPriority] = useState("normal");
  const [type, setType] = useState("");
  const [availabilityMode, setAvailabilityMode] = useState("none");
  const [availabilityDate, setAvailabilityDate] = useState(getTodayDateString());
  const [availabilityStart, setAvailabilityStart] = useState("09:00");
  const [availabilityEnd, setAvailabilityEnd] = useState("17:00");
  const [availabilityNote, setAvailabilityNote] = useState("");
  const [equipmentSource, setEquipmentSource] = useState("veritas");
  const [equipmentId, setEquipmentId] = useState("");
  const [equipmentSearch, setEquipmentSearch] = useState("");
  const [showEquipmentDropdown, setShowEquipmentDropdown] = useState(false);
  const [equipmentHighlight, setEquipmentHighlight] = useState(0);
  const [equipmentBrand, setEquipmentBrand] = useState("");
  const [equipmentModel, setEquipmentModel] = useState("");
  const [equipmentSerial, setEquipmentSerial] = useState("");
  const [linkedTicketEnabled, setLinkedTicketEnabled] = useState(false);
  const [linkedTicketId, setLinkedTicketId] = useState("");
  const [linkedTicketSearch, setLinkedTicketSearch] = useState("");
  const [showLinkedTicketDropdown, setShowLinkedTicketDropdown] = useState(false);
  const [linkedTicketHighlight, setLinkedTicketHighlight] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorPulseTick, setErrorPulseTick] = useState(0);
  const [attachmentFiles, setAttachmentFiles] = useState([]);
  const [isAttachmentDragOver, setIsAttachmentDragOver] = useState(false);
  const equipmentDropdownCoords = useFixedAnchorRect(showEquipmentDropdown, equipmentDropdownRef);
  const linkedTicketDropdownCoords = useFixedAnchorRect(
    showLinkedTicketDropdown,
    linkedTicketDropdownRef,
  );
  const clientId = portalDashboard?.client?.id || null;
  const clientLabel = portalDashboard?.client?.name || "";
  const requesterLabel = user?.username?.trim() || user?.email || "";
  const equipmentConcerned = issueNature === "hardware";
  useEffect(() => {
    if (!outletDashboard) {
      fetchPortalDashboard()
        .then(setPortalDashboard)
        .catch(() => toast.error(tc.loadDashboardError));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch the dashboard only when outletDashboard changes
  }, [outletDashboard]);
  useEffect(() => {
    setLoadingTickets(true);
    fetchPortalTickets({
      limit: 200,
    })
      .then((rows) => setPortalTickets(Array.isArray(rows) ? rows : []))
      .catch(() => setPortalTickets([]))
      .finally(() => setLoadingTickets(false));
  }, []);
  useEffect(() => {
    setLoadingForms(true);
    fetchPortalSupportForms()
      .then((rows) => setSupportForms(Array.isArray(rows) ? rows : []))
      .catch(() => setSupportForms([]))
      .finally(() => setLoadingForms(false));
  }, []);
  useEffect(() => {
    const handleClickOutside = (event) => {
      const linkedAnchor = linkedTicketDropdownRef.current?.contains(event.target);
      const linkedList = linkedTicketListRef.current?.contains(event.target);
      if (!linkedAnchor && !linkedList) setShowLinkedTicketDropdown(false);
      const equipmentAnchor = equipmentDropdownRef.current?.contains(event.target);
      const equipmentList = equipmentListRef.current?.contains(event.target);
      if (!equipmentAnchor && !equipmentList) setShowEquipmentDropdown(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);
  const clientEquipments = useMemo(
    () => filterBySite(buildPortalClientEquipments(portalDashboard), siteFilter),
    [portalDashboard, siteFilter],
  );
  const portalClients = useMemo(() => {
    const rows = Array.isArray(outletCompanies) ? outletCompanies : [];
    const mapped = rows
      .map((company) => ({
        id: company.client_id || company.id,
        name: company.name || company.nom || company.label || "",
      }))
      .filter((company) => company.id != null && company.id !== "");
    if (mapped.length) return mapped;
    if (clientId) {
      return [
        {
          id: clientId,
          name: clientLabel || `#${clientId}`,
        },
      ];
    }
    return [];
  }, [outletCompanies, clientId, clientLabel]);
  const enabledSupportForms = useMemo(() => {
    const rows = (Array.isArray(supportForms) ? supportForms : []).filter(
      (form) => form?.enabled !== false,
    );
    return [...rows].sort((a, b) => {
      const orderDiff = Number(a?.displayOrder || 0) - Number(b?.displayOrder || 0);
      if (orderDiff !== 0) return orderDiff;
      return String(a?.label || "").localeCompare(String(b?.label || ""), undefined, {
        sensitivity: "base",
      });
    });
  }, [supportForms]);
  const hasAnySupportForms = enabledSupportForms.length > 0;
  const formsForKind = useMemo(
    () => enabledSupportForms.filter((form) => String(form.kind || "").trim() === type),
    [enabledSupportForms, type],
  );
  const hasSupportForms = formsForKind.length > 0;
  const selectedSupportForm = useMemo(
    () => formsForKind.find((form) => String(form.id) === String(selectedSupportFormId)) || null,
    [formsForKind, selectedSupportFormId],
  );
  const activeSupportFields = useMemo(
    () =>
      filterVisibleFields(
        (selectedSupportForm?.fields || []).filter((field) => field.enabled !== false),
        supportFormValues,
      ),
    [selectedSupportForm, supportFormValues],
  );
  const formClientFieldKey = useMemo(
    () => findFormClientFieldKey(selectedSupportForm?.fields || []),
    [selectedSupportForm],
  );
  const formEquipmentFieldKeys = useMemo(
    () => findFormEquipmentFieldKeys(selectedSupportForm?.fields || []),
    [selectedSupportForm],
  );
  const hasFormEquipmentField = formEquipmentFieldKeys.length > 0;
  useEffect(() => {
    if (!selectedSupportFormId) return;
    if (formsForKind.some((form) => String(form.id) === String(selectedSupportFormId))) return;
    setSelectedSupportFormId("");
    setSupportFormValues({});
    if (wizardStep === "details" && hasAnySupportForms) setWizardStep("form");
  }, [formsForKind, selectedSupportFormId, wizardStep, hasAnySupportForms]);
  useEffect(() => {
    setSupportFormValues((prev) => {
      const next = {};
      if (formClientFieldKey && clientId) next[formClientFieldKey] = String(clientId);
      return next;
    });
  }, [selectedSupportFormId, formClientFieldKey, clientId]);
  useEffect(() => {
    if (!hasFormEquipmentField) return;
    const equipmentKey = formEquipmentFieldKeys[0];
    const formEquipmentId = supportFormValues?.[equipmentKey];
    if (!formEquipmentId) return;
    const match = clientEquipments.find((eq) => String(eq.id) === String(formEquipmentId));
    if (!match) return;
    setEquipmentSource("veritas");
    setEquipmentId(String(match.id));
    setEquipmentSearch(getEquipmentLinkLabel(match, copy));
    setIssueNature("hardware");
  }, [hasFormEquipmentField, formEquipmentFieldKeys, supportFormValues, clientEquipments, copy]);
  const selectedEquipment = useMemo(
    () => clientEquipments.find((eq) => String(eq.id) === String(equipmentId)) || null,
    [clientEquipments, equipmentId],
  );
  const availabilitySlots = useMemo(
    () =>
      buildAvailabilityContactSlots({
        mode: availabilityMode,
        date: availabilityDate,
        startTime: availabilityStart,
        endTime: availabilityEnd,
        note: availabilityNote,
      }),
    [availabilityMode, availabilityDate, availabilityStart, availabilityEnd, availabilityNote],
  );
  const filteredEquipments = useMemo(() => {
    const query = equipmentSearch.trim().toLowerCase();
    if (!query) return clientEquipments.slice(0, 20);
    return clientEquipments
      .filter((eq) => getEquipmentLinkSearchText(eq).includes(query))
      .slice(0, 20);
  }, [clientEquipments, equipmentSearch]);
  const filteredLinkableTickets = useMemo(() => {
    const query = linkedTicketSearch.trim().toLowerCase();
    const equipmentSiteById = getPortalEquipmentSiteById(portalDashboard);
    const rows = filterPortalTicketsBySite(
      portalTickets.filter((ticket) => String(ticket.status || "").toLowerCase() !== "closed"),
      siteFilter,
      equipmentSiteById,
    );
    if (!query) return rows.slice(0, 20);
    return rows.filter((ticket) => getTicketLinkSearchText(ticket).includes(query)).slice(0, 20);
  }, [portalTickets, linkedTicketSearch, siteFilter, portalDashboard]);
  const selectedLinkedTicket = useMemo(
    () => portalTickets.find((ticket) => String(ticket.id) === String(linkedTicketId)) || null,
    [portalTickets, linkedTicketId],
  );
  const attachmentsSummary = useMemo(() => {
    if (attachmentFiles.length === 0) return copy.none;
    return attachmentFiles.map((file) => file.name).join(", ");
  }, [attachmentFiles, copy.none]);
  const availabilitySummary = useMemo(() => {
    if (availabilitySlots.length === 0) return copy.noneFeminine;
    return availabilitySlots.map((slot) => formatContactSlotLabel(slot, copy)).join(" · ");
  }, [availabilitySlots, copy]);
  const equipmentSummary = useMemo(() => {
    if (!equipmentConcerned) return copy.none;
    if (equipmentSource === "veritas" && selectedEquipment) {
      return `${selectedEquipment.type} · ${selectedEquipment.name}`;
    }
    if (equipmentSource === "external") {
      return [equipmentBrand, equipmentModel, equipmentSerial].filter(Boolean).join(" / ") || "-";
    }
    return "-";
  }, [
    equipmentConcerned,
    equipmentSource,
    selectedEquipment,
    equipmentBrand,
    equipmentModel,
    equipmentSerial,
    copy.none,
  ]);
  const linkedTicketSummary = useMemo(() => {
    if (!linkedTicketEnabled) return copy.none;
    return selectedLinkedTicket ? getTicketLinkLabel(selectedLinkedTicket) : "-";
  }, [linkedTicketEnabled, selectedLinkedTicket, copy.none]);
  const applySelectedAttachments = useCallback(
    (selectedFiles = []) => {
      if (selectedFiles.length === 0) return;
      validateAttachmentFiles(selectedFiles, copy);
      setAttachmentFiles((prev) => {
        const merged = mergeAttachmentFiles(prev, selectedFiles);
        if (
          merged.length >= MAX_ATTACHMENT_FILES &&
          prev.length + selectedFiles.length > MAX_ATTACHMENT_FILES
        ) {
          toast.warning(
            interpolate(tc.maxFilesWarning, {
              max: String(MAX_ATTACHMENT_FILES),
            }),
          );
        }
        return merged;
      });
      setFieldErrors((prev) => ({
        ...prev,
        attachments: undefined,
      }));
    },
    [copy, tc.maxFilesWarning],
  );
  const removeAttachmentFile = useCallback((fileKey) => {
    setAttachmentFiles((prev) =>
      prev.filter((file) => `${file.name}-${file.size}-${file.lastModified || 0}` !== fileKey),
    );
  }, []);
  const hasFileDrag = useCallback((event) => {
    const types = Array.from(event.dataTransfer?.types || []);
    return types.includes("Files");
  }, []);
  const resetPageDragState = useCallback(() => setIsAttachmentDragOver(false), []);
  const handlePageDragEnter = useCallback(
    (event) => {
      if (!hasFileDrag(event)) return;
      event.preventDefault();
      setIsAttachmentDragOver(true);
    },
    [hasFileDrag],
  );
  const handlePageDragLeave = useCallback(
    (event) => {
      if (!hasFileDrag(event)) return;
      event.preventDefault();
      if (event.currentTarget.contains(event.relatedTarget)) return;
      resetPageDragState();
    },
    [hasFileDrag, resetPageDragState],
  );
  const handlePageDragOver = useCallback(
    (event) => {
      if (!hasFileDrag(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    },
    [hasFileDrag],
  );
  const handlePageDrop = useCallback(
    (event) => {
      if (!hasFileDrag(event)) return;
      event.preventDefault();
      resetPageDragState();
      const droppedFiles = Array.from(event.dataTransfer?.files || []);
      if (droppedFiles.length === 0) return;
      try {
        applySelectedAttachments(droppedFiles);
      } catch (error) {
        toast.error(error.message || tc.invalidAttachment);
      }
    },
    [applySelectedAttachments, hasFileDrag, resetPageDragState, tc.invalidAttachment],
  );
  useEffect(() => {
    window.addEventListener("dragend", resetPageDragState);
    return () => window.removeEventListener("dragend", resetPageDragState);
  }, [resetPageDragState]);
  const handleAvailabilityModeChange = (mode) => {
    setAvailabilityMode(mode);
    setFieldErrors((prev) => ({
      ...prev,
      contactSlots: undefined,
    }));
  };
  const handleIssueNatureChange = (nextNature) => {
    setIssueNature(nextNature);
    if (nextNature !== "hardware") {
      setEquipmentId("");
      setEquipmentSearch("");
      setShowEquipmentDropdown(false);
      setEquipmentBrand("");
      setEquipmentModel("");
      setEquipmentSerial("");
      setFieldErrors((prev) => ({
        ...prev,
        equipmentId: undefined,
        equipmentBrand: undefined,
        equipmentModel: undefined,
        equipmentSerial: undefined,
      }));
    }
  };
  const handleLinkedTicketEnabledChange = (enabled) => {
    setLinkedTicketEnabled(enabled);
    if (!enabled) {
      setLinkedTicketId("");
      setLinkedTicketSearch("");
      setFieldErrors((prev) => ({
        ...prev,
        linkedTicketId: undefined,
      }));
    }
  };
  const selectEquipment = (equipment) => {
    setEquipmentId(String(equipment.id));
    setEquipmentSearch(getEquipmentLinkLabel(equipment, copy));
    setShowEquipmentDropdown(false);
    setFieldErrors((prev) => ({
      ...prev,
      equipmentId: undefined,
    }));
  };
  const selectLinkedTicket = (ticket) => {
    setLinkedTicketId(String(ticket.id));
    setLinkedTicketSearch(getTicketLinkLabel(ticket));
    setShowLinkedTicketDropdown(false);
    setFieldErrors((prev) => ({
      ...prev,
      linkedTicketId: undefined,
    }));
  };
  const handleSupportFormSelect = useCallback(
    (form, { advance = true } = {}) => {
      if (!form?.id) return;
      const nextId = String(form.id);
      const sameForm = nextId === String(selectedSupportFormId);
      if (!sameForm) {
        setSelectedSupportFormId(nextId);
        setSupportFormValues({});
      }
      const nextType = String(form.kind || "").trim();
      if (nextType) setType(nextType);
      setFieldErrors((prev) => ({
        ...prev,
        supportForm: undefined,
        supportFormDetails: undefined,
      }));
      if (advance) setWizardStep("details");
    },
    [selectedSupportFormId],
  );
  const handleWizardPickType = useCallback(
    (item) => {
      const nextKind = String(item?.key || "").trim();
      if (!TICKET_KIND_KEYS.includes(nextKind)) return;
      setType(nextKind);
      setSelectedSupportFormId("");
      setSupportFormValues({});
      setFieldErrors((prev) => ({
        ...prev,
        supportForm: undefined,
        supportFormDetails: undefined,
      }));
      if (!hasAnySupportForms) {
        setWizardStep("details");
        return;
      }
      const matchingForms = enabledSupportForms.filter(
        (form) => String(form.kind || "").trim() === nextKind,
      );
      if (matchingForms.length === 1) {
        handleSupportFormSelect(matchingForms[0], { advance: true });
        return;
      }
      setWizardStep("form");
    },
    [hasAnySupportForms, enabledSupportForms, handleSupportFormSelect],
  );
  const handleWizardBackToType = useCallback(() => {
    setWizardStep("type");
    setSelectedSupportFormId("");
    setSupportFormValues({});
    setFieldErrors((prev) => ({
      ...prev,
      supportForm: undefined,
      supportFormDetails: undefined,
    }));
  }, []);
  const handleWizardBackToForm = useCallback(() => {
    if (!hasAnySupportForms || formsForKind.length <= 1) {
      handleWizardBackToType();
      return;
    }
    setWizardStep("form");
  }, [hasAnySupportForms, formsForKind.length, handleWizardBackToType]);
  useEffect(() => {
    if (loadingForms || wizardStep !== "form") return;
    if (!type || formsForKind.length !== 1) return;
    if (selectedSupportFormId) return;
    handleSupportFormSelect(formsForKind[0], { advance: true });
  }, [
    loadingForms,
    wizardStep,
    type,
    formsForKind,
    selectedSupportFormId,
    handleSupportFormSelect,
  ]);
  const validate = () => {
    const errors = {};
    if (!hasAnySupportForms) {
      if (title.trim().length < 3) errors.title = true;
      if (description.trim().length < 10) errors.description = true;
    }
    if (hasAnySupportForms) {
      if (!hasSupportForms || !selectedSupportForm) errors.supportForm = true;
    }
    if (availabilityMode === "from") {
      if (!availabilityDate || !availabilityStart) errors.contactSlots = true;
    } else if (availabilityMode === "range") {
      if (!availabilityDate || !availabilityStart || !availabilityEnd) errors.contactSlots = true;
      else if (availabilityStart >= availabilityEnd) errors.contactSlots = true;
    }
    if (hasSupportForms && selectedSupportForm) {
      if (!validateDynamicFields(activeSupportFields, supportFormValues))
        errors.supportFormDetails = true;
      if (formClientFieldKey) {
        const formClientId = supportFormValues?.[formClientFieldKey];
        const allowed = portalClients.some((c) => String(c.id) === String(formClientId));
        if (!formClientId || !allowed) errors.supportFormDetails = true;
      }
      if (hasFormEquipmentField) {
        const equipmentKey = formEquipmentFieldKeys[0];
        const formEquipmentId = supportFormValues?.[equipmentKey];
        if (
          formEquipmentId &&
          !clientEquipments.some((eq) => String(eq.id) === String(formEquipmentId))
        ) {
          errors.supportFormDetails = true;
        }
      }
      const preview = resolveTicketContentFromSupportForm({
        fields: activeSupportFields.filter((field) => !isFileField(field)),
        values: supportFormValues,
        formLabel: selectedSupportForm.label,
        fallbackTitle: title,
        fallbackDescription: description,
      });
      if (preview.title.trim().length < 3 || preview.description.trim().length < 3) {
        errors.supportFormDetails = true;
      }
    }
    if (equipmentConcerned && !hasFormEquipmentField) {
      if (equipmentSource === "veritas") {
        if (!equipmentId) errors.equipmentId = true;
      } else {
        if (!equipmentBrand.trim()) errors.equipmentBrand = true;
        if (!equipmentModel.trim()) errors.equipmentModel = true;
        if (!equipmentSerial.trim()) errors.equipmentSerial = true;
      }
    }
    if (linkedTicketEnabled && !linkedTicketId) errors.linkedTicketId = true;
    if (!hasAnySupportForms) {
      try {
        validateAttachmentFiles(attachmentFiles, copy);
      } catch {
        errors.attachments = true;
      }
    }
    return errors;
  };
  const scrollToFirstFieldError = useCallback(() => {
    requestAnimationFrame(() => {
      const errorClassNames = [
        s.fieldShellError,
        s.attachmentDropZoneError,
        s.availabilitySlotBarError,
        s.inputError,
        s.contactInputWrapError,
      ].filter(Boolean);
      const selector = errorClassNames.map((cls) => `.${CSS.escape(cls)}`).join(", ");
      document.querySelector(selector)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    });
  }, []);
  const handleOpenConfirm = () => {
    try {
      setFormError("");
      const errors = validate();
      setFieldErrors(errors);
      if (Object.keys(errors).length > 0) {
        setErrorPulseTick((tick) => tick + 1);
        scrollToFirstFieldError();
        return;
      }
      setConfirmModalOpen(true);
    } catch (err) {
      toast.error(err?.message || tc.openRecapError);
    }
  };
  const handleCloseConfirm = () => {
    if (submitting) return;
    setConfirmModalOpen(false);
  };
  const handleConfirmCreate = async () => {
    setFormError("");
    setSubmitting(true);
    try {
      const ticketSite = getItemSiteValue(selectedEquipment) || siteFilter || "";
      const formDrivenEquipment = hasFormEquipmentField && selectedEquipment;
      const equipmentInfo = serializeEquipmentInfo({
        concerned: equipmentConcerned || Boolean(formDrivenEquipment),
        source: equipmentSource,
        equipmentId,
        name: selectedEquipment?.name,
        type: selectedEquipment?.type,
        clientId,
        brand: equipmentBrand,
        model: equipmentModel,
        serial: equipmentSerial,
        site: ticketSite,
      });
      let supportFormData = null;
      let resolvedTitle = title.trim();
      let resolvedDescription = description.trim();
      let formFiles = [];
      if (hasSupportForms && selectedSupportForm) {
        const visibleFields = filterVisibleFields(
          (selectedSupportForm.fields || []).filter((field) => field.enabled !== false),
          supportFormValues,
        );
        const nonFileFields = visibleFields.filter((field) => !isFileField(field));
        const visibleValues = Object.fromEntries(
          visibleFields.map((field) => [field.fieldKey, supportFormValues[field.fieldKey]]),
        );
        const displayValues = Object.fromEntries(
          nonFileFields.map((field) => {
            const line =
              buildDynamicFieldLines([field], supportFormValues, {
                clients: portalClients,
                equipments: clientEquipments,
                locale,
              })[0] || "";
            const display = line.includes(": ") ? line.split(": ").slice(1).join(": ") : "";
            return [field.fieldKey, display === "-" ? "" : display];
          }),
        );
        const fieldLabels = Object.fromEntries(
          (selectedSupportForm.fields || [])
            .filter((field) => field?.fieldKey)
            .map((field) => [field.fieldKey, String(field.label || "").trim() || field.fieldKey]),
        );
        const resolved = resolveTicketContentFromSupportForm({
          fields: nonFileFields,
          values: supportFormValues,
          displayValues,
          formLabel: selectedSupportForm.label,
          fallbackTitle: title,
          fallbackDescription: description,
        });
        resolvedTitle = resolved.title;
        resolvedDescription = resolved.description;
        formFiles = collectSupportFormFiles(visibleFields, supportFormValues).files;
        supportFormData = {
          formId: selectedSupportForm.id,
          formKey: selectedSupportForm.key,
          formLabel: selectedSupportForm.label,
          kind: selectedSupportForm.kind,
          categorySlug: selectedSupportForm.categorySlug,
          values: visibleValues,
          displayValues,
          fieldLabels,
        };
      }
      const ticket = await createPortalTicket({
        title: resolvedTitle,
        description: resolvedDescription,
        priority,
        type: supportFormData?.kind || type,
        attemptedActions: attemptedActions.trim(),
        issueNature,
        contactSlots: serializeContactSlots(availabilitySlots),
        equipmentInfo,
        supportFormData,
        linkedTicketId: linkedTicketEnabled ? linkedTicketId : null,
      });
      const filesToUpload = hasSupportForms ? formFiles : attachmentFiles;
      if (filesToUpload.length > 0) {
        try {
          await addPortalTicketComment(ticket.id, {
            content: "",
            files: filesToUpload,
          });
        } catch (error) {
          toast.warning(error.message || tc.attachmentsFailed);
        }
      }
      toast.success(tc.createdSuccess);
      navigate(`/client/tickets/${ticket.id}`);
    } catch (error) {
      setFormError(error.message || tc.createError);
    } finally {
      setSubmitting(false);
    }
  };
  const dropHint = interpolate(tc.dropHint, {
    formats: copy.ATTACHMENT_FORMATS_LABEL,
    max: String(MAX_ATTACHMENT_FILES),
  });
  const availabilityModeOptions = useMemo(
    () => [
      {
        key: "none",
        label: tc.availabilityNone,
        icon: "mdi:calendar-remove-outline",
      },
      {
        key: "from",
        label: tc.availabilityFrom,
        icon: "mdi:clock-time-four-outline",
      },
      {
        key: "range",
        label: tc.availabilityRange,
        icon: "mdi:calendar-clock-outline",
      },
    ],
    [tc.availabilityNone, tc.availabilityFrom, tc.availabilityRange],
  );
  const isWizardPicker = wizardStep === "type" || wizardStep === "form";
  const selectedTypeMeta = ticketTypes.find((item) => item.key === type) || null;
  const wizardCopy = useMemo(
    () => ({
      wizard: tc.wizard || {},
      back: copy.common.back,
      loadingForms: tc.wizard?.loadingForms,
      noForms: tc.noForms,
      noFormsForKind: tc.noFormsForKind,
    }),
    [tc.wizard, tc.noForms, tc.noFormsForKind, copy.common.back],
  );
  const canShowDetails =
    wizardStep === "details" && ((hasSupportForms && selectedSupportForm) || !hasAnySupportForms);
  return (
    <div
      className={`${portalLayout.mainScrollFill} ${portalLayout.portalPage}`}
      onDragEnter={handlePageDragEnter}
      onDragLeave={handlePageDragLeave}
      onDragOver={handlePageDragOver}
      onDrop={handlePageDrop}
    >
      {isAttachmentDragOver ? (
        <div className={s.pageDropOverlay} aria-hidden>
          <Icon icon="mdi:upload-outline" className={s.pageDropOverlayIcon} />
          <p className={s.pageDropOverlayTitle}>{tc.dropTitle}</p>
          <p className={s.pageDropOverlayHint}>{dropHint}</p>
        </div>
      ) : null}

      <div
        className={`${portalLayout.portalShell} ${isWizardPicker ? pageStyles.portalWizardShell : ""}`.trim()}
      >
        {!isWizardPicker ? (
          <PortalHeader
            title={tc.pageTitle}
            subtitle={tc.pageSubtitle}
            icon="mingcute:ticket-fill"
            actions={
              <>
                <button
                  type="button"
                  className={s.btnSecondary}
                  onClick={() => {
                    if (wizardStep === "details") {
                      handleWizardBackToForm();
                      return;
                    }
                    navigate("/client/tickets");
                  }}
                >
                  <Icon icon="mdi:arrow-left" aria-hidden />
                  {copy.common.back}
                </button>
                <button
                  type="button"
                  className={layout.primaryBtn}
                  onClick={handleOpenConfirm}
                  disabled={submitting || (hasAnySupportForms && !selectedSupportForm)}
                  title={hasAnySupportForms && !selectedSupportForm ? tc.noFormsForKind : undefined}
                >
                  <Icon icon="mdi:check" aria-hidden />
                  {submitting ? tc.creating : tc.createBtn}
                </button>
              </>
            }
          />
        ) : null}

        {isWizardPicker ? (
          <TicketCreateWizard
            copy={wizardCopy}
            step={wizardStep}
            ticketTypes={ticketTypes}
            forms={formsForKind}
            loading={loadingForms}
            selectedTypeKey={type}
            selectedFormId={selectedSupportFormId}
            formLocked={false}
            onPickType={handleWizardPickType}
            onPickForm={(form) => handleSupportFormSelect(form, { advance: true })}
            onBackToType={handleWizardBackToType}
            onExit={() => navigate("/client/tickets")}
          />
        ) : null}

        {canShowDetails ? (
          <>
            {hasAnySupportForms ? (
              <div className={s.wizardContextBar}>
                <div className={s.wizardContextChips}>
                  {selectedTypeMeta ? (
                    <button
                      type="button"
                      className={s.wizardContextChip}
                      onClick={handleWizardBackToType}
                    >
                      <Icon icon={selectedTypeMeta.icon} aria-hidden />
                      <span>{selectedTypeMeta.label}</span>
                      <Icon
                        icon="mdi:pencil-outline"
                        className={s.wizardContextChipEdit}
                        aria-hidden
                      />
                    </button>
                  ) : null}
                  {selectedSupportForm ? (
                    <button
                      type="button"
                      className={s.wizardContextChip}
                      onClick={handleWizardBackToForm}
                    >
                      <Icon
                        icon={selectedSupportForm.icon || "mdi:file-document-outline"}
                        aria-hidden
                      />
                      <span>{selectedSupportForm.label}</span>
                      <Icon
                        icon="mdi:pencil-outline"
                        className={s.wizardContextChipEdit}
                        aria-hidden
                      />
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  className={s.wizardContextBack}
                  onClick={handleWizardBackToForm}
                >
                  <Icon icon="mdi:arrow-left" aria-hidden />
                  {(formsForKind.length <= 1 ? tc.wizard?.changeType : tc.wizard?.changeForm) ||
                    copy.common.back}
                </button>
              </div>
            ) : selectedTypeMeta ? (
              <div className={s.wizardContextBar}>
                <div className={s.wizardContextChips}>
                  <button
                    type="button"
                    className={s.wizardContextChip}
                    onClick={handleWizardBackToType}
                  >
                    <Icon icon={selectedTypeMeta.icon} aria-hidden />
                    <span>{selectedTypeMeta.label}</span>
                    <Icon
                      icon="mdi:pencil-outline"
                      className={s.wizardContextChipEdit}
                      aria-hidden
                    />
                  </button>
                </div>
                <button
                  type="button"
                  className={s.wizardContextBack}
                  onClick={handleWizardBackToType}
                >
                  <Icon icon="mdi:arrow-left" aria-hidden />
                  {tc.wizard?.changeType || copy.common.back}
                </button>
              </div>
            ) : null}

            <div className={account.contentScroll}>
              <div className={account.contentGridWide}>
                <div className={s.formStack}>
                  <SectionPanel
                    title={tc.detailsTitle}
                    headerExtra={
                      <SmartTooltip
                        content={<TicketCreateTipsTooltip tips={tc.tips} title={tc.tipsTitle} />}
                        tooltipClassName={s.tipsPortalTooltip}
                        trigger="click"
                        as="button"
                        type="button"
                        className={s.tipsHelpBtn}
                        aria-label={tc.tipsAria}
                      >
                        <Icon icon="mdi:lightbulb-outline" aria-hidden />
                      </SmartTooltip>
                    }
                  >
                    {hasSupportForms && selectedSupportForm && activeSupportFields.length > 0 ? (
                      <div
                        style={{ marginBottom: "1rem" }}
                        data-pulse={fieldErrors.supportFormDetails ? errorPulseTick : undefined}
                        className={fieldErrors.supportFormDetails ? s.fieldErrorPulse : ""}
                      >
                        <SalesFormFieldsRenderer
                          fields={activeSupportFields}
                          values={supportFormValues}
                          clients={portalClients}
                          equipments={clientEquipments}
                          clientId={clientId}
                          audience="portal"
                          fieldErrors={fieldErrors.supportFormDetails}
                          errorPulseTick={errorPulseTick}
                          onChange={(nextValues) => {
                            setSupportFormValues(nextValues);
                            setFieldErrors((prev) => ({
                              ...prev,
                              supportFormDetails: undefined,
                            }));
                          }}
                        />
                      </div>
                    ) : null}
                    {!hasAnySupportForms ? (
                      <>
                        <div className={s.fieldBlock}>
                          <label className={s.fieldLabel} htmlFor="portal-ticket-title">
                            {tc.subject}
                            <span className={s.requiredMark}>*</span>
                          </label>
                          <div
                            data-pulse={fieldErrors.title ? errorPulseTick : undefined}
                            className={`${s.fieldShell} ${fieldErrors.title ? s.fieldShellError : ""} ${fieldErrors.title ? s.fieldErrorPulse : ""}`.trim()}
                          >
                            <input
                              id="portal-ticket-title"
                              type="text"
                              className={s.fieldShellControl}
                              value={title}
                              onChange={(e) => {
                                setTitle(e.target.value);
                                setFieldErrors((prev) => ({
                                  ...prev,
                                  title: undefined,
                                }));
                              }}
                              placeholder={tc.titlePlaceholders[type]}
                              maxLength={200}
                            />
                          </div>
                          <span className={s.charCount}>{title.length}/200</span>
                        </div>

                        <div className={s.fieldBlock}>
                          <label className={s.fieldLabel} htmlFor="portal-ticket-description">
                            {tc.description}
                            <span className={s.requiredMark}>*</span>
                          </label>
                          <div
                            data-pulse={fieldErrors.description ? errorPulseTick : undefined}
                            className={`${s.fieldShell} ${s.fieldShellMultiline} ${fieldErrors.description ? s.fieldShellError : ""} ${fieldErrors.description ? s.fieldErrorPulse : ""}`.trim()}
                          >
                            <textarea
                              id="portal-ticket-description"
                              className={`${s.fieldShellControl} ${s.fieldShellTextarea}`}
                              value={description}
                              onChange={(e) => {
                                setDescription(e.target.value);
                                setFieldErrors((prev) => ({
                                  ...prev,
                                  description: undefined,
                                }));
                              }}
                              placeholder={tc.descriptionPlaceholders[type]}
                              rows={6}
                              maxLength={5000}
                            />
                          </div>
                          <span className={s.charCount}>{description.length}/5000</span>
                        </div>

                        <div className={s.fieldBlock}>
                          <label className={s.fieldLabel} htmlFor="portal-ticket-attempted">
                            {tc.attemptedActions}
                          </label>
                          <div className={`${s.fieldShell} ${s.fieldShellMultiline}`}>
                            <textarea
                              id="portal-ticket-attempted"
                              className={`${s.fieldShellControl} ${s.fieldShellTextarea}`}
                              value={attemptedActions}
                              onChange={(e) => setAttemptedActions(e.target.value)}
                              placeholder={tc.attemptedPlaceholder}
                              rows={4}
                              maxLength={3000}
                            />
                          </div>
                        </div>

                        <div className={s.fieldBlock}>
                          <span className={s.fieldLabel}>{tc.issueNature}</span>
                          <div
                            className={s.segmentedGroup}
                            role="radiogroup"
                            aria-label={tc.issueNature}
                          >
                            {issueNatureOptions.map((item) => (
                              <button
                                key={item.key}
                                type="button"
                                role="radio"
                                aria-checked={issueNature === item.key}
                                className={`${s.segmentedBtn} ${issueNature === item.key ? s.segmentedBtnActive : ""}`.trim()}
                                onClick={() => handleIssueNatureChange(item.key)}
                              >
                                <Icon icon={item.icon} aria-hidden />
                                {item.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className={s.fieldBlock}>
                          <label className={s.fieldLabel} id="portal-ticket-attachments-label">
                            {tc.documents}
                          </label>
                          <div
                            data-pulse={fieldErrors.attachments ? errorPulseTick : undefined}
                            className={`${s.attachmentDropZone} ${isAttachmentDragOver ? s.attachmentDropZoneActive : ""} ${fieldErrors.attachments ? s.attachmentDropZoneError : ""} ${fieldErrors.attachments ? s.fieldErrorPulse : ""}`.trim()}
                          >
                            <Icon
                              icon="mdi:paperclip"
                              className={s.attachmentDropIcon}
                              aria-hidden
                            />
                            <p className={s.attachmentDropTitle}>{tc.dropFilesTitle}</p>
                            <p className={s.attachmentDropHint}>{dropHint}</p>
                            <label className={s.attachmentUploadBtn}>
                              <Icon icon="mdi:upload-outline" aria-hidden />
                              {tc.addFiles}
                              <input
                                ref={attachmentInputRef}
                                type="file"
                                multiple
                                accept={ATTACHMENT_ACCEPT}
                                aria-labelledby="portal-ticket-attachments-label"
                                onChange={(e) => {
                                  const selectedFiles = Array.from(e.target.files || []);
                                  try {
                                    applySelectedAttachments(selectedFiles);
                                  } catch (error) {
                                    toast.error(error.message || tc.invalidAttachment);
                                  } finally {
                                    e.target.value = "";
                                  }
                                }}
                                disabled={attachmentFiles.length >= MAX_ATTACHMENT_FILES}
                              />
                            </label>
                          </div>
                          {attachmentFiles.length > 0 ? (
                            <ul className={s.attachmentFileList}>
                              {attachmentFiles.map((file) => {
                                const fileKey = `${file.name}-${file.size}-${file.lastModified || 0}`;
                                return (
                                  <li key={fileKey} className={s.attachmentFileItem}>
                                    <Icon
                                      icon="mdi:file-document-outline"
                                      className={s.attachmentFileIcon}
                                      aria-hidden
                                    />
                                    <span className={s.attachmentFileName} title={file.name}>
                                      {file.name}
                                    </span>
                                    <span className={s.attachmentFileSize}>
                                      {copy.formatSize(file.size)}
                                    </span>
                                    <button
                                      type="button"
                                      className={s.attachmentFileRemove}
                                      onClick={() => removeAttachmentFile(fileKey)}
                                      aria-label={copy.formatRemoveAttachmentAria(file.name)}
                                    >
                                      <Icon icon="mdi:close" aria-hidden />
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : null}
                        </div>
                      </>
                    ) : null}
                  </SectionPanel>

                  <SectionPanel title={tc.availabilityTitle}>
                    <div className={s.demandeurBlock}>
                      <p className={s.detailsAvailabilityTitle}>{tc.contactSlotTitle}</p>
                      <div className={s.availabilityComposer}>
                        <div
                          className={s.availabilityModeChips}
                          role="radiogroup"
                          aria-label={tc.availabilityAria}
                        >
                          {availabilityModeOptions.map((item) => (
                            <button
                              key={item.key}
                              type="button"
                              role="radio"
                              aria-checked={availabilityMode === item.key}
                              className={`${s.availabilityModeChip} ${availabilityMode === item.key ? s.availabilityModeChipActive : ""}`.trim()}
                              onClick={() => handleAvailabilityModeChange(item.key)}
                            >
                              <Icon icon={item.icon} aria-hidden />
                              {item.label}
                            </button>
                          ))}
                        </div>

                        {availabilityMode !== "none" ? (
                          <div
                            data-pulse={fieldErrors.contactSlots ? errorPulseTick : undefined}
                            className={`${s.availabilitySlotBar} ${fieldErrors.contactSlots ? s.availabilitySlotBarError : ""} ${fieldErrors.contactSlots ? s.fieldErrorPulse : ""}`.trim()}
                          >
                            <label className={s.slotField}>
                              <Icon
                                icon="mdi:calendar-outline"
                                className={s.slotFieldIcon}
                                aria-hidden
                              />
                              <input
                                type="date"
                                className={s.slotInput}
                                value={availabilityDate}
                                onChange={(e) => {
                                  setAvailabilityDate(e.target.value);
                                  setFieldErrors((prev) => ({
                                    ...prev,
                                    contactSlots: undefined,
                                  }));
                                }}
                                aria-label={tc.dateAria}
                              />
                            </label>
                            {availabilityMode === "from" ? (
                              <label className={s.slotField}>
                                <Icon
                                  icon="mdi:clock-outline"
                                  className={s.slotFieldIcon}
                                  aria-hidden
                                />
                                <input
                                  type="time"
                                  className={s.slotInput}
                                  value={availabilityStart}
                                  onChange={(e) => {
                                    setAvailabilityStart(e.target.value);
                                    setFieldErrors((prev) => ({
                                      ...prev,
                                      contactSlots: undefined,
                                    }));
                                  }}
                                  aria-label={tc.timeAria}
                                />
                              </label>
                            ) : (
                              <div
                                className={`${s.slotField} ${s.slotFieldTimeRange}`}
                                role="group"
                                aria-label={tc.timeRangeAria}
                              >
                                <Icon
                                  icon="mdi:clock-outline"
                                  className={s.slotFieldIcon}
                                  aria-hidden
                                />
                                <input
                                  type="time"
                                  className={s.slotInput}
                                  value={availabilityStart}
                                  onChange={(e) => {
                                    setAvailabilityStart(e.target.value);
                                    setFieldErrors((prev) => ({
                                      ...prev,
                                      contactSlots: undefined,
                                    }));
                                  }}
                                  aria-label={tc.startTimeAria}
                                />
                                <span className={s.slotSep} aria-hidden>
                                  →
                                </span>
                                <input
                                  type="time"
                                  className={s.slotInput}
                                  value={availabilityEnd}
                                  onChange={(e) => {
                                    setAvailabilityEnd(e.target.value);
                                    setFieldErrors((prev) => ({
                                      ...prev,
                                      contactSlots: undefined,
                                    }));
                                  }}
                                  aria-label={tc.endTimeAria}
                                />
                              </div>
                            )}
                            <label className={`${s.slotField} ${s.slotFieldNote}`}>
                              <Icon
                                icon="mdi:note-text-outline"
                                className={s.slotFieldIcon}
                                aria-hidden
                              />
                              <input
                                type="text"
                                className={s.slotInput}
                                value={availabilityNote}
                                placeholder={tc.notePlaceholder}
                                onChange={(e) => {
                                  setAvailabilityNote(e.target.value);
                                  setFieldErrors((prev) => ({
                                    ...prev,
                                    contactSlots: undefined,
                                  }));
                                }}
                              />
                            </label>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </SectionPanel>

                  {equipmentConcerned && !hasFormEquipmentField ? (
                    <SectionPanel title={tc.equipmentTitle} className={s.panelAllowOverflow}>
                      <div className={s.equipmentPanel}>
                        <div
                          className={s.segmentedGroup}
                          role="radiogroup"
                          aria-label={tc.equipmentSourceAria}
                        >
                          <button
                            type="button"
                            role="radio"
                            aria-checked={equipmentSource === "veritas"}
                            className={`${s.segmentedBtn} ${equipmentSource === "veritas" ? s.segmentedBtnActive : ""}`.trim()}
                            onClick={() => {
                              setEquipmentSource("veritas");
                              setEquipmentBrand("");
                              setEquipmentModel("");
                              setEquipmentSerial("");
                            }}
                          >
                            <Icon icon="mdi:database-check-outline" aria-hidden />
                            {tc.companyFleet}
                          </button>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={equipmentSource === "external"}
                            className={`${s.segmentedBtn} ${equipmentSource === "external" ? s.segmentedBtnActive : ""}`.trim()}
                            onClick={() => {
                              setEquipmentSource("external");
                              setEquipmentId("");
                              setEquipmentSearch("");
                              setShowEquipmentDropdown(false);
                            }}
                          >
                            <Icon icon="mdi:package-variant-closed" aria-hidden />
                            {tc.externalEquipment}
                          </button>
                        </div>

                        <div className={s.equipmentSubPanel}>
                          {equipmentSource === "veritas" ? (
                            clientEquipments.length === 0 ? (
                              <p className={s.equipmentHint}>{tc.noEquipmentHint}</p>
                            ) : (
                              <>
                                <div className={s.equipmentField}>
                                  <label
                                    className={s.equipmentFieldLabel}
                                    htmlFor="portal-equipment-search"
                                  >
                                    {tc.equipmentLabel}
                                    <span className={s.requiredMark}>*</span>
                                  </label>
                                  <div className={s.linkTicketPicker} ref={equipmentDropdownRef}>
                                    <div
                                      data-pulse={
                                        fieldErrors.equipmentId ? errorPulseTick : undefined
                                      }
                                      className={`${s.contactInputWrap} ${showEquipmentDropdown ? s.contactInputWrapOpen : ""} ${fieldErrors.equipmentId ? s.contactInputWrapError : ""} ${fieldErrors.equipmentId ? s.fieldErrorPulse : ""}`.trim()}
                                    >
                                      <Icon
                                        icon="mdi:magnify"
                                        className={s.contactInputIcon}
                                        aria-hidden
                                      />
                                      <input
                                        id="portal-equipment-search"
                                        className={s.contactInput}
                                        type="text"
                                        value={equipmentSearch}
                                        onChange={(e) => {
                                          setEquipmentSearch(e.target.value);
                                          setEquipmentId("");
                                          setShowEquipmentDropdown(true);
                                          setEquipmentHighlight(0);
                                          setFieldErrors((prev) => ({
                                            ...prev,
                                            equipmentId: undefined,
                                          }));
                                        }}
                                        onFocus={() => setShowEquipmentDropdown(true)}
                                        placeholder={tc.equipmentSearchPlaceholder}
                                        aria-expanded={showEquipmentDropdown}
                                        aria-haspopup="listbox"
                                      />
                                    </div>
                                    {showEquipmentDropdown &&
                                    equipmentDropdownCoords &&
                                    typeof document !== "undefined"
                                      ? createPortal(
                                          <div
                                            ref={equipmentListRef}
                                            className={s.contactDropdownPortal}
                                            role="listbox"
                                            aria-label={tc.equipmentLabel}
                                            style={{
                                              top: equipmentDropdownCoords.top,
                                              bottom: equipmentDropdownCoords.bottom,
                                              left: equipmentDropdownCoords.left,
                                              width: equipmentDropdownCoords.width,
                                              maxHeight: equipmentDropdownCoords.maxHeight,
                                            }}
                                          >
                                            {filteredEquipments.length === 0 ? (
                                              <div className={s.contactEmpty}>
                                                {tc.noEquipmentFound}
                                              </div>
                                            ) : (
                                              filteredEquipments.map((eq, idx) => (
                                                <button
                                                  key={eq.id}
                                                  type="button"
                                                  role="option"
                                                  aria-selected={idx === equipmentHighlight}
                                                  className={`${s.contactOption} ${idx === equipmentHighlight ? s.contactOptionActive : ""}`.trim()}
                                                  onMouseEnter={() => setEquipmentHighlight(idx)}
                                                  onClick={() => selectEquipment(eq)}
                                                >
                                                  <span className={s.contactOptionName}>
                                                    {getEquipmentLinkLabel(eq, copy)}
                                                  </span>
                                                  {eq.serial ? (
                                                    <span className={s.contactOptionMeta}>
                                                      {copy.ticket.create.serialPrefix}: {eq.serial}
                                                    </span>
                                                  ) : (
                                                    <span className={s.contactOptionMeta}>
                                                      {getEquipmentTypeLabel(eq.type, copy)}
                                                    </span>
                                                  )}
                                                </button>
                                              ))
                                            )}
                                          </div>,
                                          document.body,
                                        )
                                      : null}
                                  </div>
                                </div>

                                {selectedEquipment ? (
                                  <div className={s.linkTicketCard}>
                                    <div className={s.linkTicketCardIcon} aria-hidden>
                                      <Icon icon="mdi:devices" />
                                    </div>
                                    <div className={s.linkTicketCardBody}>
                                      <p className={s.linkTicketCardNumber}>
                                        {getEquipmentTypeLabel(selectedEquipment.type, copy)}
                                      </p>
                                      <p className={s.linkTicketCardTitle}>
                                        {selectedEquipment.name}
                                      </p>
                                      {selectedEquipment.serial ? (
                                        <p className={s.linkTicketCardMeta}>
                                          {copy.ticket.create.serialPrefix}:{" "}
                                          {selectedEquipment.serial}
                                        </p>
                                      ) : null}
                                    </div>
                                  </div>
                                ) : null}
                              </>
                            )
                          ) : (
                            <div className={s.equipmentExternalGrid}>
                              <div className={s.equipmentField}>
                                <label className={s.equipmentFieldLabel}>
                                  {tc.brand}
                                  <span className={s.requiredMark}>*</span>
                                </label>
                                <input
                                  type="text"
                                  className={`${s.input} ${fieldErrors.equipmentBrand ? s.inputError : ""}`.trim()}
                                  value={equipmentBrand}
                                  placeholder={tc.brandPlaceholder}
                                  onChange={(e) => {
                                    setEquipmentBrand(e.target.value);
                                    setFieldErrors((prev) => ({
                                      ...prev,
                                      equipmentBrand: undefined,
                                    }));
                                  }}
                                />
                              </div>
                              <div className={s.equipmentField}>
                                <label className={s.equipmentFieldLabel}>
                                  {tc.model}
                                  <span className={s.requiredMark}>*</span>
                                </label>
                                <input
                                  type="text"
                                  className={`${s.input} ${fieldErrors.equipmentModel ? s.inputError : ""}`.trim()}
                                  value={equipmentModel}
                                  placeholder={tc.modelPlaceholder}
                                  onChange={(e) => {
                                    setEquipmentModel(e.target.value);
                                    setFieldErrors((prev) => ({
                                      ...prev,
                                      equipmentModel: undefined,
                                    }));
                                  }}
                                />
                              </div>
                              <div className={`${s.equipmentField} ${s.equipmentExternalFull}`}>
                                <label className={s.equipmentFieldLabel}>
                                  {tc.serial}
                                  <span className={s.requiredMark}>*</span>
                                </label>
                                <input
                                  type="text"
                                  className={`${s.input} ${fieldErrors.equipmentSerial ? s.inputError : ""}`.trim()}
                                  value={equipmentSerial}
                                  placeholder={tc.serialPlaceholder}
                                  onChange={(e) => {
                                    setEquipmentSerial(e.target.value);
                                    setFieldErrors((prev) => ({
                                      ...prev,
                                      equipmentSerial: undefined,
                                    }));
                                  }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </SectionPanel>
                  ) : null}

                  <SectionPanel title={tc.linkTitle} className={s.panelAllowOverflow}>
                    <div className={s.linkTicketPanel}>
                      <div className={s.segmentedGroup} role="radiogroup" aria-label={tc.linkAria}>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={!linkedTicketEnabled}
                          className={`${s.segmentedBtn} ${!linkedTicketEnabled ? s.segmentedBtnActive : ""}`.trim()}
                          onClick={() => handleLinkedTicketEnabledChange(false)}
                        >
                          <Icon icon="mdi:link-off" aria-hidden />
                          {tc.noLink}
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={linkedTicketEnabled}
                          className={`${s.segmentedBtn} ${linkedTicketEnabled ? s.segmentedBtnActive : ""}`.trim()}
                          onClick={() => handleLinkedTicketEnabledChange(true)}
                        >
                          <Icon icon="mdi:link-variant" aria-hidden />
                          {tc.existingTicket}
                        </button>
                      </div>

                      {linkedTicketEnabled ? (
                        <div className={s.linkTicketSubPanel}>
                          {loadingTickets ? (
                            <p className={s.equipmentHint}>{tc.loadingTickets}</p>
                          ) : portalTickets.length === 0 ? (
                            <p className={s.equipmentHint}>{tc.noLinkableTickets}</p>
                          ) : (
                            <>
                              <div className={s.equipmentField}>
                                <label
                                  className={s.equipmentFieldLabel}
                                  htmlFor="portal-linked-ticket"
                                >
                                  {tc.ticketToLink}
                                  <span className={s.requiredMark}>*</span>
                                </label>
                                <div className={s.linkTicketPicker} ref={linkedTicketDropdownRef}>
                                  <div
                                    data-pulse={
                                      fieldErrors.linkedTicketId ? errorPulseTick : undefined
                                    }
                                    className={`${s.contactInputWrap} ${showLinkedTicketDropdown ? s.contactInputWrapOpen : ""} ${fieldErrors.linkedTicketId ? s.contactInputWrapError : ""} ${fieldErrors.linkedTicketId ? s.fieldErrorPulse : ""}`.trim()}
                                  >
                                    <Icon
                                      icon="mdi:magnify"
                                      className={s.contactInputIcon}
                                      aria-hidden
                                    />
                                    <input
                                      id="portal-linked-ticket"
                                      className={s.contactInput}
                                      type="text"
                                      value={linkedTicketSearch}
                                      onChange={(e) => {
                                        setLinkedTicketSearch(e.target.value);
                                        setLinkedTicketId("");
                                        setShowLinkedTicketDropdown(true);
                                        setLinkedTicketHighlight(0);
                                        setFieldErrors((prev) => ({
                                          ...prev,
                                          linkedTicketId: undefined,
                                        }));
                                      }}
                                      onFocus={() => setShowLinkedTicketDropdown(true)}
                                      placeholder={tc.ticketSearchPlaceholder}
                                      aria-expanded={showLinkedTicketDropdown}
                                      aria-haspopup="listbox"
                                    />
                                  </div>
                                  {showLinkedTicketDropdown &&
                                  linkedTicketDropdownCoords &&
                                  typeof document !== "undefined"
                                    ? createPortal(
                                        <div
                                          ref={linkedTicketListRef}
                                          className={s.contactDropdownPortal}
                                          role="listbox"
                                          style={{
                                            top: linkedTicketDropdownCoords.top,
                                            bottom: linkedTicketDropdownCoords.bottom,
                                            left: linkedTicketDropdownCoords.left,
                                            width: linkedTicketDropdownCoords.width,
                                            maxHeight: linkedTicketDropdownCoords.maxHeight,
                                          }}
                                        >
                                          {filteredLinkableTickets.length === 0 ? (
                                            <div className={s.contactEmpty}>{tc.noTicketFound}</div>
                                          ) : (
                                            filteredLinkableTickets.map((ticket, idx) => (
                                              <button
                                                key={ticket.id}
                                                type="button"
                                                role="option"
                                                aria-selected={idx === linkedTicketHighlight}
                                                className={`${s.contactOption} ${idx === linkedTicketHighlight ? s.contactOptionActive : ""}`.trim()}
                                                onMouseEnter={() => setLinkedTicketHighlight(idx)}
                                                onClick={() => selectLinkedTicket(ticket)}
                                              >
                                                <span className={s.contactOptionName}>
                                                  {getTicketLinkLabel(ticket)}
                                                </span>
                                                <span className={s.contactOptionMeta}>
                                                  {copy.getTicketStatus(ticket.status) ||
                                                    ticket.status ||
                                                    "-"}
                                                  {ticket.type
                                                    ? ` · ${copy.getTicketTypeLabel(ticket.type)}`
                                                    : ""}
                                                </span>
                                              </button>
                                            ))
                                          )}
                                        </div>,
                                        document.body,
                                      )
                                    : null}
                                </div>
                              </div>

                              {selectedLinkedTicket ? (
                                <div className={s.linkTicketCard}>
                                  <div className={s.linkTicketCardIcon} aria-hidden>
                                    <Icon icon="mdi:ticket-confirmation-outline" />
                                  </div>
                                  <div className={s.linkTicketCardBody}>
                                    <p className={s.linkTicketCardNumber}>
                                      #
                                      {selectedLinkedTicket.ticket_number ||
                                        selectedLinkedTicket.id}
                                    </p>
                                    <p className={s.linkTicketCardTitle}>
                                      {selectedLinkedTicket.title || copy.common.noTitle}
                                    </p>
                                  </div>
                                </div>
                              ) : null}
                            </>
                          )}
                        </div>
                      ) : null}
                    </div>
                  </SectionPanel>

                  {formError && !confirmModalOpen ? (
                    <div className={s.errorBox} role="alert">
                      <Icon icon="mdi:alert-circle-outline" className={s.errorIcon} aria-hidden />
                      <span>{formError}</span>
                    </div>
                  ) : null}
                </div>

                <aside className={`${s.formStack} ${s.sideColumn}`}>
                  <SectionPanel title={tc.contractTitle}>
                    <dl className={s.contractFacts}>
                      <div className={s.contractFactRow}>
                        <dt className={s.contractFactLabel}>
                          <Icon icon="mdi:domain" className={s.contractFactIcon} aria-hidden />
                          {tc.company}
                        </dt>
                        <dd className={clientLabel ? s.contractFactCompany : s.contractFactEmpty}>
                          {clientLabel || "-"}
                        </dd>
                      </div>
                      <div className={s.contractFactRow}>
                        <dt className={s.contractFactLabel}>
                          <Icon
                            icon="mdi:account-outline"
                            className={s.contractFactIcon}
                            aria-hidden
                          />
                          {tc.requester}
                        </dt>
                        <dd className={requesterLabel ? "" : s.contractFactEmpty}>
                          {requesterLabel || "-"}
                        </dd>
                      </div>
                    </dl>
                  </SectionPanel>

                  <SectionPanel title={tc.settingsTitle} className={s.panelAllowOverflow}>
                    <div className={s.settingsPanel}>
                      <div className={s.settingsFieldRow}>
                        <div className={s.equipmentField}>
                          <label className={s.equipmentFieldLabel} htmlFor="portal-ticket-priority">
                            {tc.priority}
                            <span className={s.requiredMark}>*</span>
                          </label>
                          <select
                            id="portal-ticket-priority"
                            className={s.select}
                            value={priority}
                            onChange={(e) => setPriority(e.target.value)}
                          >
                            {priorityOptions.map((item) => (
                              <option key={item.key} value={item.key}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  </SectionPanel>
                </aside>
              </div>
            </div>
          </>
        ) : null}
      </div>

      {confirmModalOpen &&
        createPortal(
          <div className={s.confirmOverlay} onClick={handleCloseConfirm} role="presentation">
            <div
              className={s.confirmShell}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="portal-ticket-create-recap-title"
            >
              <div className={s.confirmAccentBar} aria-hidden />
              <div className={s.confirmHeader}>
                <div className={s.confirmHeaderMain}>
                  <div className={s.confirmHeaderIconWrap} aria-hidden>
                    <Icon icon="mdi:clipboard-check-outline" className={s.confirmHeaderIcon} />
                  </div>
                  <div>
                    <h2 id="portal-ticket-create-recap-title" className={s.confirmTitle}>
                      {tc.recapTitle}
                    </h2>
                    <p className={s.confirmSubtitle}>{tc.recapSubtitle}</p>
                  </div>
                </div>
                <button
                  type="button"
                  className={s.confirmCloseBtn}
                  onClick={handleCloseConfirm}
                  disabled={submitting}
                  aria-label={copy.common.close}
                >
                  <CloseIcon />
                </button>
              </div>

              <div className={s.confirmBody}>
                <PortalTicketCreateRecap
                  title={title}
                  description={description}
                  type={type}
                  priority={priority}
                  requesterLabel={requesterLabel}
                  clientLabel={clientLabel}
                  attachmentsSummary={attachmentsSummary}
                  issueNature={issueNature}
                  attemptedActions={attemptedActions}
                  availabilitySummary={availabilitySummary}
                  equipmentSummary={equipmentSummary}
                  linkedTicketSummary={linkedTicketSummary}
                  copy={copy}
                  ticketTypes={ticketTypes}
                  priorityOptions={priorityOptions}
                />
                {formError ? (
                  <div className={s.errorBox} role="alert">
                    <Icon icon="mdi:alert-circle-outline" className={s.errorIcon} aria-hidden />
                    <span>{formError}</span>
                  </div>
                ) : null}
              </div>

              <div className={s.confirmFooter}>
                <button
                  type="button"
                  className={s.recapCancelBtn}
                  onClick={handleCloseConfirm}
                  disabled={submitting}
                >
                  {copy.common.cancel}
                </button>
                <button
                  type="button"
                  className={s.recapConfirmBtn}
                  onClick={handleConfirmCreate}
                  disabled={submitting}
                >
                  <Icon
                    icon={submitting ? "mdi:loading" : "mdi:check-bold"}
                    className={submitting ? s.recapConfirmSpinner : undefined}
                  />
                  {submitting ? tc.creating : tc.confirmCreate}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
