import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { toast } from "react-toastify";
import API_BASE_URL from "../../config";
import CrmListTableSkeleton from "../Misc/Skeleton/CrmListTableSkeleton";
import SortableHeader from "../Misc/SortableHeader/SortableHeader";
import styles from "./EnterprisesPage.module.css";
import { UiKitEmptyState, UiKitScrollFadeShell, uiKitLayoutsStyles as kit } from "../UiKit";
import { Icon } from "@iconify/react";
import SmartTooltip from "../SmartTooltip";
import StatusDot from "../shared/StatusDot/StatusDot";
import ClientModal from "../AdminPage/clients/ClientSkeleton/ClientModal";
import TicketColumnsModal from "../TicketPage/TicketColumnsModal";
import EnterpriseBulkEditModal from "./EnterpriseBulkEditModal";
import { useContractModuleOptions } from "../../hooks/useContractModuleOptions";
import { useDefaultPageSize } from "../../hooks/useDefaultPageSize";
import { useCrmListPagination } from "../../hooks/useCrmListPagination";
import { useEntityFavorites } from "../../hooks/useEntityFavorites";
import { useAppFormatters, useAppLocale } from "../../hooks/useAppGeneralSettings";
import { getEnterprisesPageCopy } from "./enterprisesPageI18n";
import { normalizeCompanyStatusKey } from "./enterpriseFormUtils";
import { getLocalizedModuleLabel } from "../../i18n/contractModuleLabels";
import { getClientOnboardingInfo } from "../../utils/clients/clientOnboarding";
import { buildEmptyModulesMap, getAllActiveModuleKeys } from "../../constants/contractModules";
import {
  formatClientTabLabel,
  getClientNumber,
  getClientNameWithoutCode,
} from "../../utils/clients/clientDisplay";
import { fetchTicketTableColumns } from "../../api/tickets/tickets";
import {
  DEFAULT_ENTERPRISES_TABLE_COLUMNS,
  TICKET_TABLE_COLUMN_SORT_KEYS,
  normalizeTicketTableColumns,
  pinColumnLeft,
} from "../../utils/tickets/ticketTableColumns";
import mspStyles from "../CybersecurityPage/CybersecuritePage.module.css";
import { useBreakpoint } from "../../hooks/useBreakpoint";
import { usePermissions } from "../../contexts/PermissionsContext";
import { createTrackedAbortController } from "../../utils/pageLoadAbort";
import { collectTagSearchValues, matchesSearchQuery } from "../../utils/tableSearch";
import { resolveEnterpriseIcon, resolveEnterpriseIconColor } from "./enterpriseIconChoices";
import { cycleSortState } from "../Misc/SortableHeader/cycleSortState";
import { getListCache, setListCache, LIST_CACHE_NS } from "../../utils/listPageCache";
import { DETAIL_CACHE_NS, getDetailCache, setDetailCache } from "../../utils/detailPageCache";

const ENTERPRISES_PAGE_SCOPE = "enterprises";
const ENTERPRISES_FAVORITES_SETTING = "enterprises_favorites";
const ENTERPRISES_COLUMN_HEADERS = {
  client_number: "clientNumber",
  company: "company",
  company_status: "companyStatus",
  primary_contact: "primaryContact",
  commercial: "commercial",
  modules: "modules",
  expiration: "expiration",
  tags: "tags",
};

function enterprisesColumnClass(columnId) {
  const map = {
    client_number: styles.colClientNumber,
    company: styles.colCompany,
    company_status: styles.colCompanyStatus,
    primary_contact: styles.colContact,
    commercial: styles.colCommercial,
    modules: styles.colModules,
    expiration: styles.colExpiry,
    tags: styles.colTags,
  };
  return map[columnId] || "";
}

function EnterprisesColGroup({ columns, showCheckbox }) {
  return (
    <colgroup>
      {showCheckbox ? <col className={styles.checkboxCell} /> : null}
      {columns.map((columnId) => (
        <col key={columnId} className={enterprisesColumnClass(columnId) || undefined} />
      ))}
      <col className={styles.favoriteCell} />
      <col className={styles.chevronCell} />
    </colgroup>
  );
}

function enrichEnterpriseListRow(client, defaultModules, parseOptionsToModules) {
  if (!client || client._rowParsed) return client;
  let options = client.options;
  if (typeof client._optionsRaw === "string" && client._optionsRaw.trim()) {
    try {
      const parsed = JSON.parse(client._optionsRaw);
      options =
        parsed && typeof parsed === "object"
          ? { ...defaultModules, ...parsed }
          : parseOptionsToModules(client._optionsRaw);
    } catch {
      options = parseOptionsToModules(client._optionsRaw);
    }
  } else if (client.options && typeof client.options === "object") {
    options = { ...defaultModules, ...client.options };
  } else {
    options = { ...defaultModules };
  }
  let sites = client.sites;
  if (typeof client._sitesRaw === "string") {
    try {
      const parsed = JSON.parse(client._sitesRaw);
      sites = Array.isArray(parsed) ? parsed : [];
    } catch {
      sites = [];
    }
  } else if (Array.isArray(client.sites)) {
    sites = client.sites;
  } else {
    sites = [];
  }
  return {
    ...client,
    options,
    sites,
    _optionsRaw: null,
    _sitesRaw: null,
    _rowParsed: true,
  };
}
function withCompanyStatusColumn(columns) {
  const list = Array.isArray(columns) ? [...columns] : [];
  if (!list.includes("company_status")) list.unshift("company_status");
  return pinColumnLeft(list, "company_status");
}
function sanitizeEnterprisesTableColumns(columns) {
  return withCompanyStatusColumn(
    normalizeTicketTableColumns(columns, {
      fallback: DEFAULT_ENTERPRISES_TABLE_COLUMNS,
      pageScope: ENTERPRISES_PAGE_SCOPE,
    }),
  );
}
function getExpiryClass(status) {
  if (status === "expired") return styles.expiryDate_expired;
  if (status === "expiring") return styles.expiryDate_expiring;
  if (status === "suspended") return styles.expiryDate_suspended;
  return "";
}
export default function EnterprisesPage({ onNavigate, pageParams, onPageParamsConsumed }) {
  const locale = useAppLocale();
  const formatters = useAppFormatters();
  const { isCompact } = useBreakpoint();
  const { can } = usePermissions();
  const canCreateEnterprise = can("clients.create");
  const canExportEnterprises = can("clients.export");
  const canPublicViews = can("clients.public_views");
  const canBulkEdit = can("clients_detail.edit");
  const showBulkSelection = canBulkEdit && !isCompact;
  const { isFavorite, toggleFavorite } = useEntityFavorites(ENTERPRISES_FAVORITES_SETTING);
  const copy = useMemo(() => getEnterprisesPageCopy(locale), [locale]);
  const copyRef = useRef(copy);
  copyRef.current = copy;
  const { modules: contractModules } = useContractModuleOptions();
  const resolveModuleLabel = useCallback(
    (moduleKey) => getLocalizedModuleLabel(contractModules, moduleKey, locale),
    [contractModules, locale],
  );
  const [clients, setClients] = useState(() => {
    const cached = getListCache(LIST_CACHE_NS.enterprises);
    return Array.isArray(cached) ? cached : [];
  });
  const [loading, setLoading] = useState(
    () => !Array.isArray(getListCache(LIST_CACHE_NS.enterprises)),
  );
  const [error, setError] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [sortOrder, setSortOrder] = useState("asc");
  const [statusFilters, setStatusFilters] = useState(new Set());
  const [companyStatusFilters, setCompanyStatusFilters] = useState(new Set());
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [showClientModal, setShowClientModal] = useState(false);
  const [clientModalInitial, setClientModalInitial] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useDefaultPageSize();
  const [columnsModalOpen, setColumnsModalOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [publicTableColumns, setPublicTableColumns] = useState(() =>
    sanitizeEnterprisesTableColumns(DEFAULT_ENTERPRISES_TABLE_COLUMNS),
  );
  const [privateTableColumns, setPrivateTableColumns] = useState(null);
  const [visibleTableColumns, setVisibleTableColumns] = useState(() =>
    sanitizeEnterprisesTableColumns(DEFAULT_ENTERPRISES_TABLE_COLUMNS),
  );
  const tableColumns = visibleTableColumns;
  const listControllerRef = useRef(null);
  const moreMenuRef = useRef(null);
  const isMountedRef = useRef(true);
  useEffect(() => {
    if (!pageParams?.openCreateModal) return;
    setClientModalInitial(null);
    setShowClientModal(true);
    onPageParamsConsumed?.();
  }, [pageParams, onPageParamsConsumed]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchTicketTableColumns(ENTERPRISES_PAGE_SCOPE);
        if (cancelled) return;
        setPublicTableColumns(
          sanitizeEnterprisesTableColumns(
            Array.isArray(data?.public) ? data.public : DEFAULT_ENTERPRISES_TABLE_COLUMNS,
          ),
        );
        setPrivateTableColumns(
          Array.isArray(data?.private) && data.private.length
            ? sanitizeEnterprisesTableColumns(data.private)
            : null,
        );
        setVisibleTableColumns(
          sanitizeEnterprisesTableColumns(
            Array.isArray(data?.effective) && data.effective.length
              ? data.effective
              : DEFAULT_ENTERPRISES_TABLE_COLUMNS,
          ),
        );
      } catch {
        if (!cancelled) toast.error(copyRef.current.toasts?.loadColumns || "Error loading columns");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const handleColumnsSaved = useCallback((result) => {
    if (Array.isArray(result?.public))
      setPublicTableColumns(sanitizeEnterprisesTableColumns(result.public));
    setPrivateTableColumns(
      Array.isArray(result?.private) && result.private.length
        ? sanitizeEnterprisesTableColumns(result.private)
        : null,
    );
    setVisibleTableColumns(
      sanitizeEnterprisesTableColumns(
        Array.isArray(result?.effective) && result.effective.length
          ? result.effective
          : DEFAULT_ENTERPRISES_TABLE_COLUMNS,
      ),
    );
  }, []);
  useEffect(() => {
    const raw = pageParams?.highlight;
    if (!raw) return;
    const key = String(raw).trim().toLowerCase();
    const allowedContract = new Set(["expiring", "expired", "suspended"]);
    const allowedCompany = new Set(["active", "inactive"]);
    if (allowedContract.has(key)) {
      setStatusFilters(new Set([key]));
      setCompanyStatusFilters(new Set());
    } else if (allowedCompany.has(key)) {
      setCompanyStatusFilters(new Set([key]));
      setStatusFilters(new Set());
    } else {
      onPageParamsConsumed?.();
      return;
    }
    onPageParamsConsumed?.();
  }, [pageParams, onPageParamsConsumed]);
  useEffect(() => {
    if (!isCompact) return;
    setSelectedIds(new Set());
  }, [isCompact]);
  useEffect(() => {
    if (!moreMenuOpen) return undefined;
    const onPointerDown = (event) => {
      if (!moreMenuRef.current?.contains(event.target)) setMoreMenuOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setMoreMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [moreMenuOpen]);
  const defaultModules = useMemo(() => buildEmptyModulesMap(contractModules), [contractModules]);
  useEffect(() => {
    isMountedRef.current = true;
    const hadCache = Array.isArray(getListCache(LIST_CACHE_NS.enterprises));
    loadClients({ silent: hadCache });
    const handleRefreshEnterprises = () => loadClients({ silent: true });
    const pollInterval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      loadClients({
        silent: true,
      });
    }, 30000);
    window.addEventListener("refreshEnterprises", handleRefreshEnterprises);
    return () => {
      isMountedRef.current = false;
      listControllerRef.current?.abort();
      clearInterval(pollInterval);
      window.removeEventListener("refreshEnterprises", handleRefreshEnterprises);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- set up loading, polling and listeners once on mount
  }, []);
  const loadClients = async (options = {}) => {
    const silent = options.silent === true;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    listControllerRef.current?.abort();
    const listController = createTrackedAbortController();
    listControllerRef.current = listController;
    try {
      const res = await fetch(`${API_BASE_URL}/clients/list?_=${Date.now()}`, {
        credentials: "include",
        signal: listController.signal,
        cache: "no-store",
        headers: {
          "Cache-Control": "no-cache",
          Pragma: "no-cache",
        },
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const message =
          errorData.error || errorData.details || copyRef.current.formatLoadErrorStatus(res.status);
        throw new Error(message);
      }
      const clientsData = await res.json();
      // Fast first paint: parse options/sites strings in idle batches (not on the critical path).
      const parsedClients = (Array.isArray(clientsData) ? clientsData : []).map((client) => ({
        ...client,
        client_number: client.client_number ?? client.clientNumber ?? null,
        clientNumber: client.client_number ?? client.clientNumber ?? null,
        tags: Array.isArray(client.tags) ? client.tags : [],
        _optionsRaw: typeof client.options === "string" ? client.options : null,
        _sitesRaw: typeof client.sites === "string" ? client.sites : null,
        options:
          client.options && typeof client.options === "object"
            ? { ...defaultModules, ...client.options }
            : { ...defaultModules },
        sites: Array.isArray(client.sites) ? client.sites : [],
        _rowParsed: !(typeof client.options === "string" || typeof client.sites === "string"),
      }));
      setListCache(LIST_CACHE_NS.enterprises, parsedClients);
      if (!isMountedRef.current) return;
      setClients(parsedClients);
      // Parse string options/sites after first paint (idle), in small batches.
      const needsEnrich = parsedClients.some((c) => !c._rowParsed);
      if (needsEnrich) {
        const BATCH = 40;
        const enrichBatch = (startIndex) => {
          if (!isMountedRef.current) return;
          const end = Math.min(startIndex + BATCH, parsedClients.length);
          const slice = parsedClients
            .slice(startIndex, end)
            .map((row) => enrichEnterpriseListRow(row, defaultModules, parseOptionsToModules));
          setClients((prev) => {
            if (!Array.isArray(prev) || prev.length !== parsedClients.length) return prev;
            const next = prev.slice();
            for (let i = 0; i < slice.length; i += 1) {
              next[startIndex + i] = slice[i];
            }
            if (end >= parsedClients.length) {
              setListCache(LIST_CACHE_NS.enterprises, next);
            }
            return next;
          });
          if (end < parsedClients.length) {
            const schedule =
              typeof requestIdleCallback === "function"
                ? (cb) => requestIdleCallback(cb, { timeout: 200 })
                : (cb) => setTimeout(cb, 0);
            schedule(() => enrichBatch(end));
          }
        };
        const schedule =
          typeof requestIdleCallback === "function"
            ? (cb) => requestIdleCallback(cb, { timeout: 200 })
            : (cb) => setTimeout(cb, 0);
        schedule(() => enrichBatch(0));
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
      if (!silent) {
        setError(err.message || copyRef.current.loadError);
      }
      console.error("Error chargement clients:", err);
    } finally {
      if (!silent && isMountedRef.current) setLoading(false);
    }
  };
  const normalizeText = (value) =>
    (value || "")
      .toString()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  const parseOptionsToModules = (value) => {
    const modules = {
      ...defaultModules,
    };
    if (!value) return modules;
    const normalizedValue = normalizeText(value)
      .replace(/[\[\]\(\)"']/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const tokens = normalizedValue
      .split(/[|,;/]+/)
      .map((token) => normalizeText(token))
      .filter(Boolean);
    const mapping = {
      support: "Support",
      curatif: "Curatif",
      preventif: "Preventif",
      preventifve: "Preventif",
      preventive: "Preventif",
      monitoring: "Monitoring",
      hebergement: "Hebergement",
      magicinfo: "MagicInfo",
      videosurveillance: "Videosurveillance",
    };
    tokens.forEach((token) => {
      const key =
        mapping[token] || Object.keys(mapping).find((candidate) => token.includes(candidate));
      if (key && mapping[key]) modules[mapping[key]] = true;
    });
    Object.keys(mapping).forEach((candidate) => {
      if (normalizedValue.includes(candidate)) modules[mapping[candidate]] = true;
    });
    return modules;
  };
  const getContractStatus = copy.getContractStatus;
  const getEnterpriseNameForSort = (client) => {
    const name = getClientNameWithoutCode(client) || client?.name || "";
    return String(name).trim().toLowerCase();
  };
  const matchesSearch = useCallback(
    (client, query) => {
      const values = [];
      tableColumns.forEach((columnId) => {
        if (columnId === "client_number") {
          values.push(getClientNumber(client));
          return;
        }
        if (columnId === "company") {
          values.push(client.name, getClientNameWithoutCode(client), formatClientTabLabel(client));
          return;
        }
        if (columnId === "company_status") {
          values.push(copy.getCompanyStatus(client.statut).label);
          return;
        }
        if (columnId === "primary_contact") {
          values.push(client.primaryContactName);
          return;
        }
        if (columnId === "commercial") {
          values.push(client.commercial);
          return;
        }
        if (columnId === "modules") {
          const modulesObj = client.options || client.contrat?.modules || {};
          const activeModuleKeys = getAllActiveModuleKeys(modulesObj, contractModules);
          values.push(
            ...activeModuleKeys,
            ...activeModuleKeys.map((key) => resolveModuleLabel(key)),
          );
          if (activeModuleKeys.length === 0) values.push(copy.noModuleOptions);
          if (getClientOnboardingInfo(client)) values.push(copy.onboardingBadge);
          if (client.activePriority) values.push(copy.priorityBadge);
          return;
        }
        if (columnId === "expiration") {
          const contractStatus = getContractStatus(
            client.contrat?.expiration,
            client.contrat?.suspendu,
          );
          values.push(contractStatus.label, formatters.formatDate(client.contrat?.expiration));
          return;
        }
        if (columnId === "tags") {
          values.push(...collectTagSearchValues(client.tags));
        }
      });
      return matchesSearchQuery(query, values);
    },
    [tableColumns, contractModules, copy, formatters, getContractStatus, resolveModuleLabel],
  );
  const kpiFilteredClients = useMemo(() => {
    let base = [...clients];
    if (searchQuery.trim()) {
      base = base.filter((client) => matchesSearch(client, searchQuery));
    }
    if (statusFilters.size > 0) {
      base = base.filter((client) => {
        const contractStatus = getContractStatus(
          client.contrat?.expiration,
          client.contrat?.suspendu,
        );
        return statusFilters.has(contractStatus.status);
      });
    }
    if (companyStatusFilters.size > 0) {
      base = base.filter((client) =>
        companyStatusFilters.has(normalizeCompanyStatusKey(client.statut)),
      );
    }
    return base;
  }, [clients, searchQuery, statusFilters, companyStatusFilters, matchesSearch, getContractStatus]);
  const filteredAndSortedClients = useMemo(() => {
    const filtered = [...kpiFilteredClients];
    filtered.sort((a, b) => {
      const aFav = isFavorite(a.id);
      const bFav = isFavorite(b.id);
      if (aFav !== bFav) return aFav ? -1 : 1;
      let aValue;
      let bValue;
      switch (sortBy) {
        case "name":
          aValue = getEnterpriseNameForSort(a);
          bValue = getEnterpriseNameForSort(b);
          break;
        case "clientNumber":
          aValue = getClientNumber(a).toLowerCase();
          bValue = getClientNumber(b).toLowerCase();
          break;
        case "status": {
          const statusOrder = {
            active: 1,
            expiring: 2,
            suspended: 3,
            expired: 4,
            unknown: 5,
          };
          const aStatus = getContractStatus(a.contrat?.expiration, a.contrat?.suspendu);
          const bStatus = getContractStatus(b.contrat?.expiration, b.contrat?.suspendu);
          const aPriority = statusOrder[aStatus.status] || 5;
          const bPriority = statusOrder[bStatus.status] || 5;
          if (aPriority === bPriority) {
            aValue = aStatus.label.toLowerCase();
            bValue = bStatus.label.toLowerCase();
          } else {
            aValue = aPriority;
            bValue = bPriority;
          }
          break;
        }
        case "expiration":
          aValue = a.contrat?.expiration || "";
          bValue = b.contrat?.expiration || "";
          break;
        case "commercial":
          aValue = (a.commercial || "").toLowerCase();
          bValue = (b.commercial || "").toLowerCase();
          break;
        case "primaryContact":
          aValue = (a.primaryContactName || "").toLowerCase();
          bValue = (b.primaryContactName || "").toLowerCase();
          break;
        case "companyStatus":
          aValue = normalizeCompanyStatusKey(a.statut);
          bValue = normalizeCompanyStatusKey(b.statut);
          break;
        default:
          return 0;
      }
      if (typeof aValue === "number" && typeof bValue === "number") {
        if (aValue < bValue) return sortOrder === "asc" ? -1 : 1;
        if (aValue > bValue) return sortOrder === "asc" ? 1 : -1;
        return 0;
      }
      if (aValue < bValue) return sortOrder === "asc" ? -1 : 1;
      if (aValue > bValue) return sortOrder === "asc" ? 1 : -1;
      return 0;
    });
    return filtered;
  }, [kpiFilteredClients, sortBy, sortOrder, isFavorite, getContractStatus]);
  const {
    paginatedItems: paginatedClients,
    totalPages,
    effectivePage,
    isFilteredEmpty,
    rangeStart,
    rangeEnd,
  } = useCrmListPagination(filteredAndSortedClients, pageSize, currentPage, setCurrentPage, [
    searchQuery,
    statusFilters,
    companyStatusFilters,
    sortBy,
    sortOrder,
    pageSize,
  ]);
  const tableScrollRef = useRef(null);
  const showSourceEmpty = !loading && clients.length === 0;
  const showFilteredEmpty = !loading && clients.length > 0 && isFilteredEmpty;
  const tableColSpan = useMemo(() => {
    let span = tableColumns.length + 2; /* favoris + chevron */
    if (showBulkSelection) span += 1;
    return span;
  }, [tableColumns.length, showBulkSelection]);
  useEffect(() => {
    setSelectedIds((prev) => {
      if (!prev.size) return prev;
      const valid = new Set(clients.map((client) => String(client.id)));
      const next = [...prev].filter((id) => valid.has(String(id)));
      return next.length === prev.size ? prev : new Set(next);
    });
  }, [clients]);
  const pageIds = useMemo(
    () => paginatedClients.map((client) => String(client.id)),
    [paginatedClients],
  );
  const selectedCount = selectedIds.size;
  const bulkClientIds = useMemo(() => [...selectedIds], [selectedIds]);
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const clearSelection = () => setSelectedIds(new Set());
  const toggleClientSelection = (clientId, checked) => {
    const id = String(clientId);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  const toggleSelectAllOnPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        pageIds.forEach((id) => next.delete(id));
      } else {
        pageIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };
  const handleBulkSuccess = (result) => {
    const updated = Number(result?.updated) || 0;
    const failed = Array.isArray(result?.failed) ? result.failed.length : 0;
    if (updated > 0 && failed === 0) {
      toast.success(copy.formatBulkSuccess(updated));
    } else if (updated > 0 && failed > 0) {
      toast.warn(copy.formatBulkPartial(updated, failed));
    } else {
      toast.error(copy.toasts.bulkError);
    }
    clearSelection();
    loadClients({
      silent: true,
    });
  };
  const toggleStatusFilter = (statusKey) => {
    setStatusFilters((prev) => {
      const next = new Set(prev);
      if (next.has(statusKey)) next.delete(statusKey);
      else next.add(statusKey);
      return next;
    });
  };
  const toggleCompanyStatusFilter = (statusKey) => {
    setCompanyStatusFilters((prev) => {
      const next = new Set(prev);
      if (next.has(statusKey)) next.delete(statusKey);
      else next.add(statusKey);
      return next;
    });
  };
  const statusCounts = useMemo(() => {
    const counts = {
      active: 0,
      expiring: 0,
      expired: 0,
      suspended: 0,
      unknown: 0,
    };
    // Compter hors filtre contrat (sinon les autres chips passent à 0 au clic).
    let base = clients;
    if (searchQuery.trim()) {
      base = base.filter((client) => matchesSearch(client, searchQuery));
    }
    if (companyStatusFilters.size > 0) {
      base = base.filter((client) =>
        companyStatusFilters.has(normalizeCompanyStatusKey(client.statut)),
      );
    }
    base.forEach((client) => {
      const status = getContractStatus(client.contrat?.expiration, client.contrat?.suspendu).status;
      if (counts[status] !== undefined) counts[status] += 1;
    });
    return counts;
  }, [clients, searchQuery, companyStatusFilters, matchesSearch, getContractStatus]);
  const companyStatusCounts = useMemo(() => {
    const counts = {
      active: 0,
      inactive: 0,
    };
    let base = clients;
    if (searchQuery.trim()) {
      base = base.filter((client) => matchesSearch(client, searchQuery));
    }
    if (statusFilters.size > 0) {
      base = base.filter((client) => {
        const contractStatus = getContractStatus(
          client.contrat?.expiration,
          client.contrat?.suspendu,
        );
        return statusFilters.has(contractStatus.status);
      });
    }
    base.forEach((client) => {
      const key = normalizeCompanyStatusKey(client.statut);
      if (counts[key] !== undefined) counts[key] += 1;
    });
    return counts;
  }, [clients, searchQuery, statusFilters, matchesSearch, getContractStatus]);
  const handleExportCsv = () => {
    const headers = [];
    tableColumns.forEach((columnId) => {
      const labelKey = ENTERPRISES_COLUMN_HEADERS[columnId];
      headers.push(copy.table[labelKey] || columnId);
    });
    const rows = [headers];
    filteredAndSortedClients.forEach((client) => {
      const modulesObj = client.options || client.contrat?.modules || {};
      const activeKeys = getAllActiveModuleKeys(modulesObj, contractModules);
      const activeLabels = activeKeys.map((key) => resolveModuleLabel(key));
      const tags = (client.tags || []).map((tag) => tag.label).filter(Boolean);
      const row = [];
      tableColumns.forEach((columnId) => {
        if (columnId === "client_number") {
          row.push(getClientNumber(client) || "");
          return;
        }
        if (columnId === "company") {
          row.push(getClientNameWithoutCode(client) || client.name || "");
          return;
        }
        if (columnId === "company_status") {
          row.push(copy.getCompanyStatus(client.statut).label);
          return;
        }
        if (columnId === "primary_contact") {
          row.push(client.primaryContactName || "");
          return;
        }
        if (columnId === "commercial") {
          row.push(client.commercial || "");
          return;
        }
        if (columnId === "modules") {
          row.push(activeLabels.join(", "));
          return;
        }
        if (columnId === "expiration") {
          row.push(formatDate(client.contrat?.expiration));
          return;
        }
        if (columnId === "tags") {
          row.push(tags.join(", "));
          return;
        }
        row.push("");
      });
      rows.push(row);
    });
    const csvContent = rows
      .map((row) =>
        row
          .map((value) => {
            const stringValue = value == null ? "" : String(value);
            if (/[",;\n]/.test(stringValue)) return `"${stringValue.replace(/"/g, '""')}"`;
            return stringValue;
          })
          .join(";"),
      )
      .join("\n");
    const blob = new Blob([`\uFEFF${csvContent}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", copy.export.filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };
  const openClient = (client, background = false) => {
    if (client?.id) {
      const existing = getDetailCache(DETAIL_CACHE_NS.enterprise, client.id, { ttlMs: 0 });
      if (!existing?.client) {
        setDetailCache(DETAIL_CACHE_NS.enterprise, client.id, { client });
      }
    }
    onNavigate(
      "ContratDetail",
      {
        clientId: client.id,
        name: getClientNameWithoutCode(client) || client.name,
        client_number: getClientNumber(client) || undefined,
      },
      background
        ? {
            background: true,
          }
        : undefined,
    );
  };
  const formatDate = (dateString) => formatters.formatDate(dateString);
  const toggleSort = (column) => {
    const next = cycleSortState({
      column,
      sortBy,
      sortDirection: sortOrder,
      defaultSortBy: "name",
      defaultSortDirection: "asc",
    });
    setSortBy(next.sortBy);
    setSortOrder(next.sortDirection);
  };
  const renderCompanyStatus = (client) => {
    const status = copy.getCompanyStatus(client.statut);
    const isActive = status.key === "active";
    return <StatusDot active={isActive} label={status.label} className={styles.statusDotOnly} />;
  };
  const ThSort = ({ label, col }) => (
    <SortableHeader
      as="button"
      column={col}
      label={label}
      sortBy={sortBy}
      sortDirection={sortOrder}
      onSort={toggleSort}
      buttonClassName={styles.thBtn}
    />
  );
  const tableToolbar = (
    <div className={styles.tableSearchBar}>
      <div className={kit.searchBox}>
        <Icon icon="mdi:magnify" className={kit.searchIcon} aria-hidden />
        <input
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          placeholder={copy.searchPlaceholder}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className={kit.searchInput}
          aria-label={copy.searchAria}
        />
        {searchQuery ? (
          <button
            type="button"
            className={kit.searchClear}
            onClick={() => setSearchQuery("")}
            aria-label={copy.clearSearch}
          >
            <Icon icon="mdi:close" aria-hidden />
          </button>
        ) : null}
      </div>
      <div className={styles.toolbarActions}>
        <div className={styles.statusChips} role="group" aria-label={copy.filterByContract}>
          {copy.companyStatusFilterItems.map((item) => {
            const count = companyStatusCounts[item.key] || 0;
            const active = companyStatusFilters.has(item.key);
            return (
              <button
                key={`company-${item.key}`}
                type="button"
                className={`${styles.statusChip} ${active ? styles.statusChipActive : ""} ${count === 0 ? styles.statusChipDisabled : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => toggleCompanyStatusFilter(item.key)}
                disabled={loading || error || count === 0}
              >
                <span className={styles.statusChipIcon}>
                  <Icon icon={item.icon} aria-hidden />
                </span>
                <span className={styles.statusChipLabel}>{item.label}</span>
                <span className={styles.statusChipCount}>{count}</span>
              </button>
            );
          })}
          <span className={styles.statusChipSeparator} aria-hidden />
          {copy.statusFilterItems.map((item) => {
            const count = statusCounts[item.key] || 0;
            const active = statusFilters.has(item.key);
            return (
              <button
                key={item.key}
                type="button"
                className={`${styles.statusChip} ${active ? styles.statusChipActive : ""} ${count === 0 ? styles.statusChipDisabled : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => toggleStatusFilter(item.key)}
                disabled={loading || error || count === 0}
              >
                <span className={styles.statusChipIcon}>
                  <Icon icon={item.icon} aria-hidden />
                </span>
                <span className={styles.statusChipLabel}>{item.label}</span>
                <span className={styles.statusChipCount}>{count}</span>
              </button>
            );
          })}
        </div>
        <div className={styles.toolbarGroupedActions}>
          <div className={styles.exportMenuWrap} ref={moreMenuRef}>
            <button
              type="button"
              className={`${kit.btnSquare} ${kit.btnSquareSecondary}`}
              onClick={() => setMoreMenuOpen((open) => !open)}
              aria-expanded={moreMenuOpen}
              aria-haspopup="menu"
              aria-label={copy.moreActions || "Plus d'actions"}
            >
              <Icon icon="mdi:dots-horizontal" width={16} height={16} aria-hidden />
            </button>

            {moreMenuOpen ? (
              <div className={styles.exportMenu} role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className={styles.exportMenuItem}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setColumnsModalOpen(true);
                  }}
                >
                  <Icon icon="mdi:table-cog" className={styles.exportMenuItemIcon} aria-hidden />
                  {copy.columnsSettings}
                </button>
                {canExportEnterprises ? (
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.exportMenuItem}
                    onClick={() => {
                      setMoreMenuOpen(false);
                      handleExportCsv();
                    }}
                  >
                    <Icon
                      icon="mdi:download-outline"
                      className={styles.exportMenuItemIcon}
                      aria-hidden
                    />
                    {copy.exportCsv}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          {canCreateEnterprise ? (
            <button
              type="button"
              className={`${kit.btnSquare} ${kit.btnSquarePrimary}`}
              onClick={() => {
                setClientModalInitial(null);
                setShowClientModal(true);
              }}
              aria-label={copy.newEnterprise}
            >
              <Icon icon="mdi:plus" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
  const showSkeleton = Boolean(loading);
  return (
    <div className={`${mspStyles.mspPage} ${styles.page} msp-page-grid`}>
      <div className={mspStyles.mspLayout}>
        <div className={mspStyles.mspMain}>
          <main
            className={`${mspStyles.mspContent} ${mspStyles.mspContentList} ${styles.contentNoHero}`}
          >
            <h1 className={styles.srOnly}>{copy.pageTitle}</h1>
            <div className={`${styles.shell} ${styles.shellWide} ${styles.shellFull}`}>
              {error && !showSkeleton ? (
                <div className={`${styles.stateBox} ${styles.stateBoxError}`}>
                  <Icon icon="mdi:alert-circle-outline" />
                  <span>{error}</span>
                </div>
              ) : (
                <div className={styles.listBody}>
                  <div className={styles.listArea}>
                    <div className={styles.panelCard}>
                      {tableToolbar}

                      {showSourceEmpty ? (
                        <div className={styles.emptyStateInCard}>
                          <UiKitEmptyState
                            bare
                            icon="mdi:office-building-outline"
                            title={copy.emptyTitle}
                            text={copy.emptyHint}
                          />
                          {canCreateEnterprise ? (
                            <button
                              type="button"
                              className={styles.primaryBtn}
                              onClick={() => {
                                setClientModalInitial(null);
                                setShowClientModal(true);
                              }}
                            >
                              <Icon icon="mdi:plus" />
                              {copy.newEnterprise}
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        <>
                          <div className={styles.listTableStack}>
                            <UiKitScrollFadeShell
                              className={styles.dataTableWrap}
                              fadeTop
                              deps={[
                                pageSize,
                                tableColumns.join("|"),
                                showSkeleton,
                                showBulkSelection,
                              ]}
                              scrollViewportRef={tableScrollRef}
                              header={
                                <table className={styles.dataTable}>
                                  <EnterprisesColGroup
                                    columns={tableColumns}
                                    showCheckbox={showBulkSelection}
                                  />
                                  <thead>
                                    <tr>
                                      {showBulkSelection ? (
                                        <th className={styles.checkboxCell}>
                                          <input
                                            type="checkbox"
                                            className={styles.rowCheckbox}
                                            checked={allOnPageSelected}
                                            onChange={toggleSelectAllOnPage}
                                            onClick={(e) => e.stopPropagation()}
                                            aria-label={copy.bulk.selectAll}
                                            disabled={showSkeleton}
                                          />
                                        </th>
                                      ) : null}
                                      {tableColumns.map((columnId) => {
                                        const sortKey = TICKET_TABLE_COLUMN_SORT_KEYS[columnId];
                                        const labelKey = ENTERPRISES_COLUMN_HEADERS[columnId];
                                        const label = copy.table[labelKey] || columnId;
                                        const columnClass = enterprisesColumnClass(columnId);
                                        if (!sortKey) {
                                          return (
                                            <th key={columnId} className={columnClass || undefined}>
                                              {label}
                                            </th>
                                          );
                                        }
                                        return (
                                          <th
                                            key={columnId}
                                            className={columnClass || undefined}
                                            aria-sort={
                                              sortBy === sortKey
                                                ? sortOrder === "asc"
                                                  ? "ascending"
                                                  : "descending"
                                                : "none"
                                            }
                                          >
                                            <ThSort label={label} col={sortKey} />
                                          </th>
                                        );
                                      })}
                                      <th className={styles.favoriteCell}>
                                        {copy.favorites.columnLabel}
                                      </th>
                                      <th className={styles.chevronCell} aria-hidden />
                                    </tr>
                                  </thead>
                                </table>
                              }
                            >
                              <table
                                className={`${styles.dataTable} ${styles.dataTableBody}`}
                                aria-busy={showSkeleton || undefined}
                                aria-label={showSkeleton ? copy.loading : undefined}
                              >
                                <EnterprisesColGroup
                                  columns={tableColumns}
                                  showCheckbox={showBulkSelection}
                                />
                                <tbody>
                                  {showSkeleton ? (
                                    <CrmListTableSkeleton
                                      layout={styles}
                                      columns={tableColumns}
                                      rows={pageSize || 50}
                                      showCheckbox={showBulkSelection}
                                      preset="enterprises"
                                      showFavorite
                                      showChevron
                                    />
                                  ) : null}
                                  {!showSkeleton && showFilteredEmpty ? (
                                    <tr className={styles.dataTableEmptyRow}>
                                      <td
                                        colSpan={tableColSpan}
                                        className={styles.dataTableEmptyCell}
                                      >
                                        {copy.emptyHint}
                                      </td>
                                    </tr>
                                  ) : null}
                                  {!showSkeleton &&
                                    !showFilteredEmpty &&
                                    paginatedClients.map((client) => {
                                      const modules =
                                        client.options || client.contrat?.modules || {};
                                      const activeModules = getAllActiveModuleKeys(
                                        modules,
                                        contractModules,
                                      );
                                      const contractStatus = getContractStatus(
                                        client.contrat?.expiration,
                                        client.contrat?.suspendu,
                                      );
                                      const tags = client.tags || [];
                                      const visibleTags = tags.slice(0, 2);
                                      const hiddenTagCount = Math.max(
                                        0,
                                        tags.length - visibleTags.length,
                                      );
                                      const clientIdStr = String(client.id);
                                      const isSelected = selectedIds.has(clientIdStr);
                                      const rowName =
                                        getClientNameWithoutCode(client) ||
                                        client.name ||
                                        clientIdStr;
                                      const favorited = isFavorite(client.id);
                                      const companyIcon = resolveEnterpriseIcon(client.icon);
                                      const companyIconColor = resolveEnterpriseIconColor(
                                        client.icon_color || client.iconColor,
                                      );
                                      return (
                                        <tr
                                          key={client.id}
                                          className={`${styles.dataTableRow} ${isSelected ? styles.selectedRow : ""}`}
                                          onClick={() => openClient(client)}
                                          onAuxClick={(e) => {
                                            if (e.button === 1) {
                                              e.preventDefault();
                                              openClient(client, true);
                                            }
                                          }}
                                          onKeyDown={(e) => {
                                            if (e.key === "Enter" || e.key === " ") {
                                              e.preventDefault();
                                              openClient(client);
                                            }
                                          }}
                                          role="button"
                                          tabIndex={0}
                                        >
                                          {showBulkSelection ? (
                                            <td
                                              className={styles.checkboxCell}
                                              onClick={(e) => e.stopPropagation()}
                                            >
                                              <input
                                                type="checkbox"
                                                className={styles.rowCheckbox}
                                                checked={isSelected}
                                                onChange={(e) =>
                                                  toggleClientSelection(client.id, e.target.checked)
                                                }
                                                aria-label={copy.formatBulkSelectRow(rowName)}
                                              />
                                            </td>
                                          ) : null}
                                          {tableColumns.map((columnId) => {
                                            if (columnId === "client_number") {
                                              return (
                                                <td
                                                  key={columnId}
                                                  className={styles.colClientNumber}
                                                >
                                                  {getClientNumber(client) || "—"}
                                                </td>
                                              );
                                            }
                                            if (columnId === "company") {
                                              const onboarding = getClientOnboardingInfo(client);
                                              return (
                                                <td key={columnId} className={styles.colCompany}>
                                                  <div className={styles.companyCell}>
                                                    <span
                                                      className={styles.companyIcon}
                                                      style={{ color: companyIconColor }}
                                                      aria-hidden
                                                    >
                                                      <Icon
                                                        icon={companyIcon}
                                                        width={24}
                                                        height={24}
                                                      />
                                                    </span>
                                                    <span className={styles.clientNameText}>
                                                      {getClientNameWithoutCode(client) ||
                                                        client.name ||
                                                        "-"}
                                                    </span>
                                                    {client.activePriority ? (
                                                      <span
                                                        className={styles.priorityBadge}
                                                        title={copy.priorityTooltip
                                                          .replace(
                                                            "{reason}",
                                                            client.activePriority.reason || "",
                                                          )
                                                          .replace(
                                                            "{date}",
                                                            formatters.formatDate(
                                                              client.activePriority.endsOn,
                                                            ),
                                                          )}
                                                      >
                                                        <Icon icon="mdi:flag-variant" aria-hidden />
                                                        {copy.priorityBadge}
                                                      </span>
                                                    ) : null}
                                                    {onboarding ? (
                                                      <span className={styles.onboardingBadge}>
                                                        {copy.onboardingBadge}
                                                      </span>
                                                    ) : null}
                                                  </div>
                                                </td>
                                              );
                                            }
                                            if (columnId === "company_status") {
                                              return (
                                                <td
                                                  key={columnId}
                                                  className={styles.colCompanyStatus}
                                                >
                                                  {renderCompanyStatus(client)}
                                                </td>
                                              );
                                            }
                                            if (columnId === "primary_contact") {
                                              return (
                                                <td
                                                  key={columnId}
                                                  className={`${styles.colMuted} ${styles.colContact}`}
                                                >
                                                  {client.primaryContactName || "-"}
                                                </td>
                                              );
                                            }
                                            if (columnId === "commercial") {
                                              return (
                                                <td
                                                  key={columnId}
                                                  className={`${styles.colMuted} ${styles.colCommercial}`}
                                                >
                                                  {client.commercial || "-"}
                                                </td>
                                              );
                                            }
                                            if (columnId === "modules") {
                                              const visibleLimit = 2;
                                              const visibleModules = activeModules.slice(
                                                0,
                                                visibleLimit,
                                              );
                                              const hiddenCount = Math.max(
                                                0,
                                                activeModules.length - visibleLimit,
                                              );
                                              return (
                                                <td key={columnId} className={styles.colModules}>
                                                  {activeModules.length > 0 ? (
                                                    <SmartTooltip
                                                      as="div"
                                                      className={styles.tableModules}
                                                      tooltipClassName={styles.modulesTooltip}
                                                      data-tooltip-position="top-start"
                                                      content={
                                                        <div className={styles.modulesTooltipBody}>
                                                          <span
                                                            className={styles.modulesTooltipTitle}
                                                          >
                                                            {copy.export?.headers
                                                              ?.contractOptions || "Options"}{" "}
                                                            ({activeModules.length})
                                                          </span>
                                                          <ul className={styles.modulesTooltipList}>
                                                            {activeModules.map((key) => (
                                                              <li key={key}>
                                                                <Icon
                                                                  icon={
                                                                    contractModules.find(
                                                                      (mod) =>
                                                                        mod.moduleKey === key,
                                                                    )?.icon || "mdi:puzzle-outline"
                                                                  }
                                                                  aria-hidden
                                                                />
                                                                <span>
                                                                  {resolveModuleLabel(key)}
                                                                </span>
                                                              </li>
                                                            ))}
                                                          </ul>
                                                        </div>
                                                      }
                                                    >
                                                      {visibleModules.map((key) => (
                                                        <span
                                                          key={key}
                                                          className={styles.moduleTag}
                                                        >
                                                          {resolveModuleLabel(key)}
                                                        </span>
                                                      ))}
                                                      {hiddenCount > 0 ? (
                                                        <span
                                                          className={`${styles.moduleTag} ${styles.moduleTagMore}`}
                                                        >
                                                          +{hiddenCount}
                                                        </span>
                                                      ) : null}
                                                    </SmartTooltip>
                                                  ) : (
                                                    <span className={styles.moduleTag}>
                                                      {copy.noModuleOptions}
                                                    </span>
                                                  )}
                                                </td>
                                              );
                                            }
                                            if (columnId === "expiration") {
                                              return (
                                                <td
                                                  key={columnId}
                                                  className={`${styles.colExpiry} ${getExpiryClass(contractStatus.status)}`.trim()}
                                                >
                                                  {formatDate(client.contrat?.expiration)}
                                                </td>
                                              );
                                            }
                                            if (columnId === "tags") {
                                              return (
                                                <td key={columnId} className={styles.colTags}>
                                                  {tags.length > 0 ? (
                                                    <div
                                                      className={styles.tableTags}
                                                      aria-label={copy.tagsAria}
                                                    >
                                                      {visibleTags.map((tag) => {
                                                        const tagColor = tag.color || "#2b5fab";
                                                        return (
                                                          <span
                                                            key={tag.id}
                                                            className={styles.clientTagChip}
                                                            style={{
                                                              borderColor: `${tagColor}55`,
                                                              color: tagColor,
                                                              "--tag-color": tagColor,
                                                            }}
                                                          >
                                                            {tag.label}
                                                          </span>
                                                        );
                                                      })}
                                                      {hiddenTagCount > 0 ? (
                                                        <span
                                                          className={`${styles.clientTagChip} ${styles.tagMore}`}
                                                        >
                                                          +{hiddenTagCount}
                                                        </span>
                                                      ) : null}
                                                    </div>
                                                  ) : (
                                                    <span className={styles.colEmpty}>-</span>
                                                  )}
                                                </td>
                                              );
                                            }
                                            return <td key={columnId}>-</td>;
                                          })}
                                          <td
                                            className={styles.favoriteCell}
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                            <button
                                              type="button"
                                              className={`${styles.favoriteBtn} ${favorited ? styles.favoriteBtnActive : ""}`}
                                              aria-label={
                                                favorited
                                                  ? copy.favorites.remove
                                                  : copy.favorites.add
                                              }
                                              aria-pressed={favorited}
                                              onClick={() => toggleFavorite(client.id)}
                                            >
                                              <Icon
                                                icon={favorited ? "mdi:star" : "mdi:star-outline"}
                                                aria-hidden
                                              />
                                            </button>
                                          </td>
                                          <td className={styles.chevronCell} aria-hidden>
                                            <Icon
                                              icon="mdi:chevron-right"
                                              className={styles.rowChevron}
                                            />
                                          </td>
                                        </tr>
                                      );
                                    })}
                                </tbody>
                              </table>
                            </UiKitScrollFadeShell>

                            <div className={`${styles.pagination} ${styles.paginationEmbedded}`}>
                              <div className={styles.paginationLeft}>
                                <span className={styles.paginationLabel}>{copy.perPage}</span>
                                <select
                                  className={styles.paginationSelect}
                                  value={pageSize}
                                  onChange={(e) => setPageSize(Number(e.target.value))}
                                  disabled={showSkeleton}
                                >
                                  <option value={10}>10</option>
                                  <option value={25}>25</option>
                                  <option value={50}>50</option>
                                  <option value={100}>100</option>
                                </select>
                                <span className={styles.paginationInfo}>
                                  {showSkeleton
                                    ? "—"
                                    : copy.formatRangeInfo(
                                        rangeStart,
                                        rangeEnd,
                                        filteredAndSortedClients.length,
                                      )}
                                </span>
                              </div>
                              <div className={styles.paginationRight}>
                                <button
                                  type="button"
                                  className={styles.pageBtn}
                                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                  disabled={showSkeleton || effectivePage <= 1}
                                  aria-label={copy.prevPage}
                                >
                                  <Icon icon="mdi:chevron-left" aria-hidden />
                                </button>

                                <span className={styles.paginationInfo}>
                                  {showSkeleton
                                    ? "—"
                                    : copy.formatPageInfo(effectivePage, totalPages)}
                                </span>

                                <button
                                  type="button"
                                  className={styles.pageBtn}
                                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                  disabled={showSkeleton || effectivePage >= totalPages}
                                  aria-label={copy.nextPage}
                                >
                                  <Icon icon="mdi:chevron-right" aria-hidden />
                                </button>
                              </div>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                  {selectedCount > 0 && showBulkSelection && !showSkeleton ? (
                    <div className={styles.bulkBar}>
                      <div className={styles.bulkInfo}>
                        <strong>{selectedCount}</strong>
                        <span>
                          {selectedCount > 1 ? copy.bulk.selectedPlural : copy.bulk.selected}
                        </span>
                      </div>
                      <div className={styles.bulkActions}>
                        <button
                          type="button"
                          className={styles.bulkBtn}
                          onClick={() => setBulkModalOpen(true)}
                        >
                          <Icon icon="mdi:pencil-outline" />
                          {copy.bulk.edit}
                        </button>
                        <button
                          type="button"
                          className={styles.bulkBtnGhost}
                          onClick={clearSelection}
                        >
                          {copy.bulk.clearSelection}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </main>
        </div>
      </div>

      {showClientModal &&
        createPortal(
          <ClientModal
            initialClient={clientModalInitial}
            onClose={() => {
              setShowClientModal(false);
              setClientModalInitial(null);
            }}
            onSaved={() => window.dispatchEvent(new Event("refreshEnterprises"))}
          />,
          document.getElementById("modal-root") || document.body,
        )}
      <EnterpriseBulkEditModal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        clientIds={bulkClientIds}
        onSuccess={handleBulkSuccess}
      />
      <TicketColumnsModal
        open={columnsModalOpen}
        onClose={() => setColumnsModalOpen(false)}
        onSaved={handleColumnsSaved}
        isAdmin={canPublicViews}
        pageScope={ENTERPRISES_PAGE_SCOPE}
        initialPublic={publicTableColumns}
        initialPrivate={privateTableColumns}
        initialEffective={visibleTableColumns}
        columnLabelKeys={ENTERPRISES_COLUMN_HEADERS}
        copy={copy}
      />
    </div>
  );
}
