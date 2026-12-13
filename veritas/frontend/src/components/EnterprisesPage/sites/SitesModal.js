import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { interpolate } from "../../../i18n/translate";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { useCommonCopy } from "../../../hooks/useCommonCopy";
import { getSitesModalCopy } from "./sitesModalI18n";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import SiteMapPreview from "./SiteMapPreview";
import SitesCsvImportModal from "./SitesCsvImportModal";
import { useVeritasEdition } from "../../../hooks/useVeritasEdition";
import { getCommunitySitesLimit } from "../../../config/edition";
import {
  buildSiteAddress,
  buildSiteGeocodeQuery,
  canGeocodeSite,
  createEmptySite,
  geocodeSiteAddress,
  getSiteDisplayName,
  getSiteId,
  normalizeClientSites,
  enforceSinglePrimarySite,
  sortClientSites,
  assignClientSitesOrder,
  siteHasCoordinates,
  siteMatchesQuery,
} from "../../../utils/clients/clientSites";
import { UiKitField, UiKitInput, UiKitButton } from "../../UiKit";
import { CloudUploadIcon, PlusIcon, RefreshCCWIcon } from "../../Misc/Sidebar/lucideAnimated";
import styles from "./SitesModal.module.css";
const LIST_PAGE_SIZE = 12;
const EDITOR_PANEL_MS = 380;
const REFRESH_SYNC_MS = 2400;
const REFRESH_REVEAL_MS = 130;
function SitesPager({
  page,
  totalPages,
  rangeLabel,
  prevLabel,
  nextLabel,
  onPageChange,
  disabled = false,
}) {
  if (totalPages <= 1) return null;
  return (
    <div className={styles.pager}>
      <button
        type="button"
        className={styles.pagerBtn}
        onClick={() => onPageChange(page - 1)}
        disabled={disabled || page <= 1}
        aria-label={prevLabel}
        title={prevLabel}
      >
        <Icon icon="mdi:chevron-left" aria-hidden />
      </button>
      <span className={styles.pagerInfo}>{rangeLabel}</span>
      <button
        type="button"
        className={styles.pagerBtn}
        onClick={() => onPageChange(page + 1)}
        disabled={disabled || page >= totalPages}
        aria-label={nextLabel}
        title={nextLabel}
      >
        <Icon icon="mdi:chevron-right" aria-hidden />
      </button>
    </div>
  );
}
function SiteEditor({ site, onChange, onLocate, locating, copy }) {
  const patch = (fields) =>
    onChange({
      ...site,
      ...fields,
    });
  const editor = copy.editor;
  return (
    <div className={styles.editorForm}>
      <div className={styles.fieldGrid}>
        <UiKitField
          label={editor.nameLabel}
          htmlFor="site-name"
          required
          full
          className={styles.fieldFull}
        >
          <UiKitInput
            id="site-name"
            type="text"
            value={site.name}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder={editor.namePlaceholder}
            required
          />
        </UiKitField>
        <UiKitField
          label={editor.addressLabel}
          htmlFor="site-street"
          full
          className={styles.fieldFull}
        >
          <UiKitInput
            id="site-street"
            type="text"
            value={site.addressStreet}
            onChange={(e) =>
              patch({
                addressStreet: e.target.value,
                latitude: null,
                longitude: null,
              })
            }
            placeholder={editor.addressPlaceholder}
          />
        </UiKitField>
        <UiKitField label={editor.postalCodeLabel} htmlFor="site-postal">
          <UiKitInput
            id="site-postal"
            type="text"
            value={site.addressPostalCode}
            onChange={(e) =>
              patch({
                addressPostalCode: e.target.value,
                latitude: null,
                longitude: null,
              })
            }
            placeholder={editor.postalCodePlaceholder}
          />
        </UiKitField>
        <UiKitField label={editor.cityLabel} htmlFor="site-city">
          <UiKitInput
            id="site-city"
            type="text"
            value={site.addressCity}
            onChange={(e) =>
              patch({
                addressCity: e.target.value,
                latitude: null,
                longitude: null,
              })
            }
            placeholder={editor.cityPlaceholder}
          />
        </UiKitField>
        <UiKitField label={editor.countryLabel} htmlFor="site-country">
          <UiKitInput
            id="site-country"
            type="text"
            value={site.addressCountry}
            onChange={(e) =>
              patch({
                addressCountry: e.target.value,
                latitude: null,
                longitude: null,
              })
            }
            placeholder={editor.countryPlaceholder}
          />
        </UiKitField>
        <div className={`${styles.field} ${styles.fieldSwitch}`}>
          <label className={styles.primaryToggle} htmlFor="site-primary">
            <span className={styles.primaryToggleLabel}>{editor.primaryLabel}</span>
            <span className={styles.switchWrap}>
              <input
                id="site-primary"
                type="checkbox"
                className={styles.switchInput}
                checked={Boolean(site.isPrimary)}
                onChange={(e) =>
                  patch({
                    isPrimary: e.target.checked,
                  })
                }
                role="switch"
                aria-checked={Boolean(site.isPrimary)}
              />
              <span className={styles.switchTrack} aria-hidden="true">
                <span className={styles.switchThumb} />
              </span>
            </span>
          </label>
        </div>
      </div>

      <div className={styles.mapPanel}>
        <div className={styles.mapPanelHead}>
          <span className={styles.mapPanelTitle}>{editor.mapPreview}</span>
          <button
            type="button"
            className={styles.locateAction}
            onClick={onLocate}
            disabled={locating}
          >
            <Icon icon={locating ? "mdi:loading" : "mdi:crosshairs-gps"} aria-hidden />
            {locating ? editor.locating : editor.refreshPosition}
          </button>
        </div>
        <div className={styles.mapPreviewGrow}>
          <SiteMapPreview
            latitude={site.latitude}
            longitude={site.longitude}
            label={getSiteDisplayName(site)}
            address={buildSiteAddress(site)}
            onLocate={onLocate}
            locating={locating}
            className={styles.mapPreviewFill}
          />
        </div>
      </div>
    </div>
  );
}
function SiteListCard({
  site,
  isActive,
  onEdit,
  dragHandleProps = null,
  dragHandleDisabled = false,
  syncing = false,
  copy,
}) {
  const address = buildSiteAddress(site);
  const located = siteHasCoordinates(site);
  return (
    <>
      {dragHandleProps ? (
        <button
          type="button"
          className={`${styles.dragHandle} ${dragHandleDisabled ? styles.dragHandleDisabled : ""}`}
          aria-label={copy.formatReorderAria(getSiteDisplayName(site))}
          title={dragHandleDisabled ? copy.drag.finishEditing : copy.drag.dragToReorder}
          disabled={dragHandleDisabled}
          {...dragHandleProps}
        >
          <Icon icon="mdi:drag-vertical" aria-hidden />
        </button>
      ) : (
        <span className={`${styles.dragHandle} ${styles.dragHandleDisabled}`} aria-hidden>
          <Icon icon="mdi:drag-vertical" />
        </span>
      )}
      <div
        className={`${styles.siteCard} ${isActive ? styles.siteCardActive : ""} ${syncing ? styles.siteCardSyncing : ""}`}
        onClick={() => onEdit?.(site)}
        onKeyDown={(event) => {
          if (!onEdit) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onEdit(site);
          }
        }}
        role={onEdit ? "button" : undefined}
        tabIndex={onEdit ? 0 : -1}
      >
        <div className={styles.siteCardMain}>
          <div className={styles.siteCardHead}>
            <strong>{getSiteDisplayName(site)}</strong>
            {site.isPrimary ? <span className={styles.primaryBadge}>{copy.primary}</span> : null}
          </div>
          {address ? <p className={styles.siteCardAddress}>{address}</p> : null}
        </div>
        <Icon
          icon={syncing ? "mdi:loading" : located ? "mdi:map-marker" : "mdi:map-marker-off-outline"}
          className={`${styles.siteCardPin} ${syncing ? styles.spinning : located ? "" : styles.siteCardPinMuted}`}
          aria-hidden
        />
      </div>
    </>
  );
}
function SortableSiteRow({
  site,
  isActive,
  canReorder,
  onEdit,
  syncing = false,
  reveal = false,
  copy,
}) {
  const siteId = site.id;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: siteId,
    disabled: !canReorder,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition: reveal ? undefined : transition,
  };
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={[
        styles.siteListItem,
        reveal ? styles.siteListItemReveal : "",
        isDragging ? styles.siteListItemDragging : "",
        isActive ? styles.siteListItemActive : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <SiteListCard
        site={site}
        isActive={isActive}
        onEdit={onEdit}
        syncing={syncing}
        dragHandleDisabled={!canReorder}
        dragHandleProps={{
          ...attributes,
          ...listeners,
        }}
        copy={copy}
      />
    </li>
  );
}
export default function SitesModal({ sites = [], onSave, onClose }) {
  const locale = useAppLocale();
  const common = useCommonCopy();
  const copy = useMemo(() => getSitesModalCopy(locale), [locale]);
  const { isCommunity, limits } = useVeritasEdition();
  const maxSites = isCommunity ? getCommunitySitesLimit(limits) : null;
  const [currentSites, setCurrentSites] = useState(() => normalizeClientSites(sites));
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sitesSnapshot, setSitesSnapshot] = useState(null);
  const [activeDragId, setActiveDragId] = useState(null);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [refreshingPositions, setRefreshingPositions] = useState(false);
  const [refreshPhase, setRefreshPhase] = useState(null);
  const [revealedCount, setRevealedCount] = useState(0);
  const [refreshProgress, setRefreshProgress] = useState(null);
  const [listSearch, setListSearch] = useState("");
  const [listPage, setListPage] = useState(1);
  const [editorOpen, setEditorOpen] = useState(false);
  const [displayedDraft, setDisplayedDraft] = useState(null);
  const [displayedCreating, setDisplayedCreating] = useState(false);
  const geocodeAbortRef = useRef(false);
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 6,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const isCreating = selectedId === "__new__";
  const editorSite = draft || displayedDraft;
  const editorIsCreating = draft ? isCreating : displayedCreating;
  const committedSites = useMemo(() => {
    if (!isCreating || !draft?.id) return currentSites;
    return currentSites.filter((site) => site.id !== draft.id);
  }, [currentSites, isCreating, draft?.id]);
  const canAddSite = maxSites == null || committedSites.length < maxSites;
  const atSiteLimit = maxSites != null && committedSites.length >= maxSites && !isCreating;
  const warnSiteLimit = () => {
    toast.warn(copy.formatLimitWarn(maxSites));
  };
  useEffect(() => {
    if (draft) {
      setDisplayedDraft(draft);
      setDisplayedCreating(selectedId === "__new__");
      const frame = requestAnimationFrame(() => setEditorOpen(true));
      return () => cancelAnimationFrame(frame);
    }
    setEditorOpen(false);
    const timer = setTimeout(() => {
      setDisplayedDraft(null);
      setDisplayedCreating(false);
    }, EDITOR_PANEL_MS);
    return () => clearTimeout(timer);
  }, [draft, selectedId]);
  useEffect(() => {
    setCurrentSites(normalizeClientSites(sites));
    setSelectedId(null);
    setDraft(null);
    setEditorOpen(false);
    setDisplayedDraft(null);
    setDisplayedCreating(false);
    setRefreshingPositions(false);
    setRefreshPhase(null);
    setRevealedCount(0);
    setRefreshProgress(null);
    setSitesSnapshot(null);
    setListSearch("");
    setListPage(1);
  }, [sites]);
  useEffect(() => {
    geocodeAbortRef.current = false;
    return () => {
      geocodeAbortRef.current = true;
    };
  }, []);
  const orderedSites = useMemo(() => sortClientSites(committedSites), [committedSites]);
  const filteredSites = useMemo(() => {
    const query = listSearch.trim();
    if (!query) return orderedSites;
    return orderedSites.filter((site) => siteMatchesQuery(site, query));
  }, [orderedSites, listSearch]);
  const listTotalPages = Math.max(1, Math.ceil(filteredSites.length / LIST_PAGE_SIZE));
  const safeListPage = Math.min(listPage, listTotalPages);
  const pagedSites = useMemo(() => {
    const start = (safeListPage - 1) * LIST_PAGE_SIZE;
    return filteredSites.slice(start, start + LIST_PAGE_SIZE);
  }, [filteredSites, safeListPage]);
  const revealingSites = useMemo(() => {
    if (refreshPhase !== "revealing") return null;
    return filteredSites.slice(0, revealedCount);
  }, [refreshPhase, filteredSites, revealedCount]);
  const visibleSites = revealingSites || pagedSites;
  const listRangeStart = filteredSites.length === 0 ? 0 : (safeListPage - 1) * LIST_PAGE_SIZE + 1;
  const listRangeEnd = Math.min(safeListPage * LIST_PAGE_SIZE, filteredSites.length);
  const sortableSiteIds = useMemo(() => visibleSites.map((site) => site.id), [visibleSites]);
  const activeDragSite = useMemo(
    () => visibleSites.find((site) => site.id === activeDragId) || null,
    [visibleSites, activeDragId],
  );
  const canReorder = !draft && !refreshingPositions && !listSearch.trim() && listTotalPages <= 1;
  const isSyncingRefresh = refreshPhase === "syncing";
  const isRevealingRefresh = refreshPhase === "revealing";
  useEffect(() => {
    setListPage((page) => Math.min(page, listTotalPages));
  }, [listTotalPages]);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const refreshSitePositions = async (
    sourceSites,
    { onlyMissing = false, onlyIds = null } = {},
  ) => {
    const idSet =
      onlyIds instanceof Set ? onlyIds : Array.isArray(onlyIds) ? new Set(onlyIds) : null;
    const sourceList = Array.isArray(sourceSites) ? sourceSites : [];
    const targets = sourceList.filter((site) => {
      if (idSet && !idSet.has(site.id)) return false;
      return canGeocodeSite(site, {
        onlyMissing,
      });
    });
    if (!targets.length) {
      if (!onlyMissing) toast.info(copy.toasts.positionsRefreshNone);
      return;
    }
    geocodeAbortRef.current = false;
    setRefreshingPositions(true);
    setRefreshPhase("syncing");
    setRevealedCount(0);
    setListPage(1);
    setListSearch("");
    setRefreshProgress({
      current: 0,
      total: targets.length,
      siteId: null,
      name: "",
    });
    const geocodeWork = async () => {
      let nextSites = assignClientSitesOrder(sourceList);
      let ok = 0;
      let failed = 0;
      for (let index = 0; index < targets.length; index += 1) {
        if (geocodeAbortRef.current) break;
        const site = targets[index];
        setRefreshProgress({
          current: index + 1,
          total: targets.length,
          siteId: site.id,
          name: getSiteDisplayName(site),
        });
        try {
          const coords = await geocodeSiteAddress(site);
          ok += 1;
          nextSites = assignClientSitesOrder(
            nextSites.map((item) =>
              item.id === site.id
                ? {
                    ...item,
                    ...coords,
                  }
                : item,
            ),
          );
        } catch {
          failed += 1;
        }
        if (index < targets.length - 1) await wait(1100);
      }
      return {
        nextSites,
        ok,
        failed,
      };
    };
    try {
      const geocodePromise = geocodeWork();
      await wait(REFRESH_SYNC_MS);
      const { nextSites, ok, failed } = await geocodePromise;
      if (geocodeAbortRef.current) return;
      setCurrentSites(nextSites);
      setRefreshPhase("revealing");
      const ordered = sortClientSites(nextSites);
      for (let index = 0; index < ordered.length; index += 1) {
        if (geocodeAbortRef.current) break;
        setRevealedCount(index + 1);
        if (index < ordered.length - 1) await wait(REFRESH_REVEAL_MS);
      }
      if (geocodeAbortRef.current) return;
      if (ok > 0) {
        try {
          await onSave(nextSites, {
            silent: true,
          });
        } catch (error) {
          toast.error(error.message || copy.toasts.saveFailed);
        }
      }
      if (ok > 0 && failed === 0)
        toast.success(
          interpolate(copy.toasts.positionsRefreshed, {
            count: String(ok),
          }),
        );
      else if (ok > 0)
        toast.warn(
          interpolate(copy.toasts.positionsRefreshPartial, {
            ok: String(ok),
            failed: String(failed),
          }),
        );
      else toast.error(copy.toasts.positionsRefreshFailed);
    } finally {
      setRefreshingPositions(false);
      setRefreshPhase(null);
      setRevealedCount(0);
      setRefreshProgress(null);
    }
  };
  const handleRefreshAllPositions = () => {
    if (draft) {
      toast.warn(copy.toasts.finishEditFirst);
      return;
    }
    refreshSitePositions(currentSites);
  };
  const handleDragStart = (event) => {
    setActiveDragId(event.active.id);
  };
  const handleDragEnd = (event) => {
    const { active, over } = event;
    setActiveDragId(null);
    if (!canReorder || !over || active.id === over.id) return;
    setCurrentSites((prev) => {
      const base = isCreating && draft?.id ? prev.filter((site) => site.id !== draft.id) : prev;
      const ordered = sortClientSites(base);
      const oldIndex = ordered.findIndex((site) => site.id === active.id);
      const newIndex = ordered.findIndex((site) => site.id === over.id);
      if (oldIndex < 0 || newIndex < 0) return prev;
      const reordered = arrayMove(ordered, oldIndex, newIndex);
      return assignClientSitesOrder(reordered);
    });
  };
  const handleDragCancel = () => {
    setActiveDragId(null);
  };
  const handleDraftChange = (updatedDraft) => {
    setDraft(updatedDraft);
    if (isCreating) {
      if (updatedDraft.isPrimary) {
        setCurrentSites((prev) =>
          prev.map((site) => ({
            ...site,
            isPrimary: false,
          })),
        );
      } else if (sitesSnapshot) {
        setCurrentSites(enforceSinglePrimarySite(sitesSnapshot));
      }
      return;
    }
    setCurrentSites((prev) => {
      const merged = prev.map((site) => (site.id === updatedDraft.id ? updatedDraft : site));
      return updatedDraft.isPrimary
        ? enforceSinglePrimarySite(merged, updatedDraft.id)
        : enforceSinglePrimarySite(merged);
    });
  };
  const startCreate = () => {
    if (!canAddSite) {
      warnSiteLimit();
      return;
    }
    setSitesSnapshot(currentSites);
    const next = createEmptySite({
      isPrimary: currentSites.length === 0,
      addressCountry: copy.defaultSiteCountry,
    });
    setSelectedId("__new__");
    setDraft(next);
  };
  const startEdit = (site) => {
    setSitesSnapshot(currentSites);
    setSelectedId(site.id);
    setDraft({
      ...site,
    });
  };
  const cancelEdit = () => {
    if (sitesSnapshot) {
      setCurrentSites(sitesSnapshot);
    }
    setSitesSnapshot(null);
    setSelectedId(null);
    setDraft(null);
  };
  const upsertDraft = async () => {
    if (!draft) return;
    if (isCreating && maxSites != null && committedSites.length >= maxSites) {
      warnSiteLimit();
      return;
    }
    const name = draft.name.trim();
    if (!name) {
      toast.warn(copy.toasts.nameRequired);
      return;
    }
    let normalized = {
      ...draft,
      name,
    };
    if (!normalized.latitude && buildSiteGeocodeQuery(normalized)) {
      try {
        const coords = await geocodeSiteAddress(normalized);
        normalized = {
          ...normalized,
          ...coords,
        };
      } catch {}
    }
    if (normalized.isPrimary) {
      setCurrentSites((prev) => {
        const next = isCreating
          ? [...prev.filter((site) => site.id !== normalized.id), normalized]
          : prev.map((site) => (site.id === normalized.id ? normalized : site));
        return assignClientSitesOrder(next);
      });
    } else if (isCreating) {
      setCurrentSites((prev) =>
        assignClientSitesOrder([...prev.filter((site) => site.id !== normalized.id), normalized]),
      );
    } else {
      setCurrentSites((prev) =>
        assignClientSitesOrder(prev.map((site) => (site.id === normalized.id ? normalized : site))),
      );
    }
    setSitesSnapshot(null);
    setSelectedId(null);
    setDraft(null);
  };
  const removeSite = (siteId) => {
    setCurrentSites((prev) => assignClientSitesOrder(prev.filter((site) => site.id !== siteId)));
    if (selectedId === siteId) {
      setSitesSnapshot(null);
      setSelectedId(null);
      setDraft(null);
    }
  };
  const handleLocate = async () => {
    if (!draft) return;
    setLocating(true);
    try {
      const coords = await geocodeSiteAddress(draft);
      handleDraftChange({
        ...draft,
        ...coords,
      });
      toast.success(copy.toasts.positionUpdated);
    } catch (error) {
      toast.error(error.message || copy.toasts.geocodeFailed);
    } finally {
      setLocating(false);
    }
  };
  const handleSave = async () => {
    if (draft) {
      toast.warn(copy.toasts.finishEditFirst);
      return;
    }
    if (maxSites != null && committedSites.length > maxSites) {
      warnSiteLimit();
      return;
    }
    setSaving(true);
    try {
      await onSave(assignClientSitesOrder(currentSites));
      onClose();
    } catch (error) {
      toast.error(error.message || copy.toasts.saveFailed);
    } finally {
      setSaving(false);
    }
  };
  const handleCsvImportConfirm = (importedSites) => {
    const merged = assignClientSitesOrder([...currentSites, ...importedSites]);
    setCurrentSites(merged);
    setCsvImportOpen(false);
    setListSearch("");
    setListPage(Math.max(1, Math.ceil(merged.length / LIST_PAGE_SIZE)));
    refreshSitePositions(merged, {
      onlyMissing: true,
      onlyIds: importedSites.map((site) => site.id),
    });
  };
  return createPortal(
    <>
      <div className={styles.overlay} onClick={saving || refreshingPositions ? undefined : onClose}>
        <div
          className={`${styles.shell}${editorOpen ? ` ${styles.shellEditorOpen}` : ""}`}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="sites-modal-title"
        >
          <div className={styles.accentBar} />
          <header className={styles.header}>
            <div className={styles.headerMain}>
              <div className={styles.headerIconWrap}>
                <Icon icon="mdi:map-marker-radius" aria-hidden />
              </div>
              <div>
                <h2 id="sites-modal-title" className={styles.title}>
                  {copy.title}
                </h2>
              </div>
            </div>
            <UiKitButton
              type="button"
              square
              variant="secondary"
              className={styles.closeBtn}
              onClick={onClose}
              aria-label={common.close}
              disabled={saving || refreshingPositions}
              icon="mdi:close"
            />
          </header>

          <div className={styles.body}>
            <div className={`${styles.layout}${editorOpen ? ` ${styles.layoutEditorOpen}` : ""}`}>
              <div className={styles.listPanel}>
                <div className={styles.listHead}>
                  <span className={styles.listTitle}>
                    {copy.formatSiteCount(orderedSites.length, maxSites)}
                  </span>
                  <div className={styles.listHeadActions}>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      onClick={() => setCsvImportOpen(true)}
                      title={copy.csvImport.title}
                      aria-label={copy.csvImport.title}
                      disabled={refreshingPositions || Boolean(draft)}
                    >
                      <CloudUploadIcon className={styles.iconBtnGlyph} size={18} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className={`${styles.iconBtn}${refreshingPositions ? ` ${styles.iconBtnBusy}` : ""}`}
                      onClick={handleRefreshAllPositions}
                      title={
                        refreshingPositions && refreshProgress
                          ? copy.formatRefreshingAria(
                              refreshProgress.current,
                              refreshProgress.total,
                              refreshProgress.name,
                            )
                          : copy.refreshAllTitle
                      }
                      aria-label={
                        refreshingPositions && refreshProgress
                          ? copy.formatRefreshingAria(
                              refreshProgress.current,
                              refreshProgress.total,
                              refreshProgress.name,
                            )
                          : copy.refreshAllTitle
                      }
                      disabled={refreshingPositions || Boolean(draft) || orderedSites.length === 0}
                    >
                      <RefreshCCWIcon
                        className={`${styles.iconBtnGlyph}${refreshingPositions ? ` ${styles.iconBtnGlyphSpin}` : ""}`}
                        size={18}
                        aria-hidden
                      />
                      {refreshingPositions ? (
                        <span className={styles.refreshBadge} aria-hidden>
                          {isRevealingRefresh
                            ? `${revealedCount}/${filteredSites.length}`
                            : refreshProgress
                              ? `${refreshProgress.current}/${refreshProgress.total}`
                              : "…"}
                        </span>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      onClick={startCreate}
                      disabled={!canAddSite || refreshingPositions}
                      title={atSiteLimit ? copy.formatLimitTooltip(maxSites) : copy.add}
                      aria-label={atSiteLimit ? copy.formatLimitTooltip(maxSites) : copy.add}
                    >
                      <PlusIcon className={styles.iconBtnGlyph} size={18} aria-hidden />
                    </button>
                  </div>
                </div>

                {refreshingPositions ? (
                  <span className={styles.srOnly} role="status" aria-live="polite">
                    {isSyncingRefresh
                      ? copy.refreshingAll
                      : copy.formatRefreshingProgress(revealedCount, filteredSites.length)}
                  </span>
                ) : null}

                {isSyncingRefresh ? (
                  <div className={styles.syncPanel} aria-hidden>
                    <div className={styles.syncOrb}>
                      <RefreshCCWIcon className={styles.syncOrbIcon} size={28} aria-hidden />
                    </div>
                    <p className={styles.syncTitle}>{copy.refreshingAll}</p>
                    <div className={styles.syncTrack}>
                      <div
                        className={styles.syncFill}
                        style={{ animationDuration: `${REFRESH_SYNC_MS}ms` }}
                      />
                    </div>
                  </div>
                ) : (
                  <>
                    {orderedSites.length > 0 && !isRevealingRefresh ? (
                      <div className={styles.searchWrap}>
                        <Icon icon="mdi:magnify" className={styles.searchIcon} aria-hidden />
                        <input
                          type="search"
                          className={styles.searchInput}
                          value={listSearch}
                          onChange={(event) => {
                            setListSearch(event.target.value);
                            setListPage(1);
                          }}
                          placeholder={copy.searchPlaceholder}
                          aria-label={copy.searchAria}
                        />
                        {listSearch ? (
                          <button
                            type="button"
                            className={styles.searchClear}
                            onClick={() => {
                              setListSearch("");
                              setListPage(1);
                            }}
                            aria-label={common.close}
                          >
                            <Icon icon="mdi:close" aria-hidden />
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    {atSiteLimit && !refreshingPositions ? (
                      <div className={styles.sitesLimitHint} role="note">
                        <span className={styles.sitesLimitProBadge}>Pro</span>
                        <p className={styles.sitesLimitHintText}>
                          {copy.formatLimitReached(maxSites)}
                        </p>
                      </div>
                    ) : null}

                    {orderedSites.length === 0 ? (
                      <div className={styles.emptyState}>
                        <Icon
                          icon="mdi:map-marker-off-outline"
                          className={styles.emptyIcon}
                          aria-hidden
                        />
                        <p>{copy.emptyState}</p>
                      </div>
                    ) : filteredSites.length === 0 ? (
                      <div className={styles.emptyState}>
                        <Icon icon="mdi:magnify" className={styles.emptyIcon} aria-hidden />
                        <p>{copy.noSearchResults}</p>
                      </div>
                    ) : (
                      <>
                        <div className={styles.listScroll}>
                          <DndContext
                            sensors={sensors}
                            collisionDetection={closestCenter}
                            onDragStart={handleDragStart}
                            onDragEnd={handleDragEnd}
                            onDragCancel={handleDragCancel}
                          >
                            <SortableContext
                              items={sortableSiteIds}
                              strategy={verticalListSortingStrategy}
                            >
                              <ul className={styles.siteList}>
                                {visibleSites.map((site, index) => (
                                  <SortableSiteRow
                                    key={getSiteId(site)}
                                    site={site}
                                    isActive={selectedId === site.id}
                                    canReorder={canReorder}
                                    onEdit={refreshingPositions ? undefined : startEdit}
                                    reveal={isRevealingRefresh && index === visibleSites.length - 1}
                                    copy={copy}
                                  />
                                ))}
                              </ul>
                            </SortableContext>
                            <DragOverlay
                              dropAnimation={{
                                duration: 180,
                                easing: "ease-out",
                              }}
                            >
                              {activeDragSite ? (
                                <div className={styles.siteDragOverlay}>
                                  <div className={styles.siteListItem}>
                                    <SiteListCard
                                      site={activeDragSite}
                                      isActive={false}
                                      copy={copy}
                                    />
                                  </div>
                                </div>
                              ) : null}
                            </DragOverlay>
                          </DndContext>
                        </div>
                        {!isRevealingRefresh ? (
                          <SitesPager
                            page={safeListPage}
                            totalPages={listTotalPages}
                            rangeLabel={copy.formatRange(
                              listRangeStart,
                              listRangeEnd,
                              filteredSites.length,
                            )}
                            prevLabel={common.prevPage}
                            nextLabel={common.nextPage}
                            onPageChange={setListPage}
                            disabled={refreshingPositions}
                          />
                        ) : null}
                      </>
                    )}
                  </>
                )}
              </div>

              <div className={styles.editorSlot} aria-hidden={!editorOpen}>
                {editorSite ? (
                  <div className={styles.editorPanel}>
                    <div className={styles.editorHead}>
                      <h3>{editorIsCreating ? copy.newSite : copy.editSite}</h3>
                      <button
                        type="button"
                        className={styles.ghostBtn}
                        onClick={cancelEdit}
                        disabled={!draft}
                      >
                        {common.cancel}
                      </button>
                    </div>
                    <SiteEditor
                      site={editorSite}
                      onChange={draft ? handleDraftChange : () => {}}
                      onLocate={draft ? handleLocate : () => {}}
                      locating={locating}
                      copy={copy}
                    />
                    <div className={styles.editorActions}>
                      {!editorIsCreating ? (
                        <button
                          type="button"
                          className={styles.deleteSiteBtn}
                          onClick={() => removeSite(editorSite.id)}
                          disabled={!draft}
                        >
                          {common.delete}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        onClick={upsertDraft}
                        disabled={!draft}
                      >
                        {editorIsCreating ? copy.addSite : copy.applyChanges}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <footer className={styles.footer}>
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={onClose}
              disabled={saving || refreshingPositions}
            >
              {common.cancel}
            </button>
            <button
              type="button"
              className={styles.saveBtn}
              onClick={handleSave}
              disabled={saving || refreshingPositions || Boolean(draft)}
              title={draft ? copy.saveBlockedTitle : undefined}
            >
              {saving ? common.saving : common.save}
            </button>
          </footer>
        </div>
      </div>
      {csvImportOpen ? (
        <SitesCsvImportModal
          existingSites={currentSites}
          maxSites={maxSites}
          defaultCountry={copy.defaultSiteCountry}
          onConfirm={handleCsvImportConfirm}
          onClose={() => setCsvImportOpen(false)}
        />
      ) : null}
    </>,
    document.body,
  );
}
