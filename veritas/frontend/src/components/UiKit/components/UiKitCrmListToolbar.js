import { Icon } from "@iconify/react";
import SmartTooltip from "../../SmartTooltip";
import DetailActionBar, { menuGroupsFromItems } from "../../shared/DetailActionBar/DetailActionBar";
import kit from "../uiKitLayouts.module.css";
import layout from "../../EnterprisesPage/EnterprisesPage.module.css";
import equipStyles from "../../EquipmentPage/EquipmentPage.module.css";

/**
 * Barre d’outils liste CRM — même structure que Entreprises / Contacts / Prestataires.
 * Titre optionnel + recherche UiKit (ou style embedded EnterpriseDetail) + filtres + menu ⋯ + création.
 * Le menu ⋯ est celui des barres d'actions des fiches (DetailActionBar) : entrées
 * { key, icon, animId?, label, hint?, status?, danger?, disabled?, hidden?, onClick },
 * sections séparées par { type: "divider", title? }.
 */
export default function UiKitCrmListToolbar({
  title,
  titleIcon = "mdi:view-list-outline",
  titleAs = "h1",
  searchValue = "",
  onSearchChange,
  onSearchClear,
  searchPlaceholder = "",
  searchAriaLabel = "",
  clearSearchLabel = "Effacer la recherche",
  searchPending = false,
  /** "default" = kit.searchBox | "embedded" = pill EnterpriseDetail / périphériques */
  searchVariant = "default",
  filters = null,
  filtersAriaLabel,
  leading = null,
  moreActionsLabel = "Plus d'actions",
  moreMenuItems = [],
  createAction = null,
  extraActions = null,
  searchInputRef = null,
  className = "",
  /** Désactive les SmartTooltip (ex. Support / Prestations) */
  disableTooltips = false,
}) {
  const TitleTag = titleAs === "h2" ? "h2" : "h1";
  const moreMenuGroups = menuGroupsFromItems(moreMenuItems);
  const showMoreMenu = moreMenuGroups.length > 0;
  const showCreate =
    createAction && !createAction.hidden && typeof createAction.onClick === "function";
  const useEmbeddedSearch = searchVariant === "embedded";

  const searchBox =
    typeof onSearchChange === "function" ? (
      useEmbeddedSearch ? (
        /* Wrapper tokens only — display:contents keeps horizontal toolbar layout */
        <div className={equipStyles.hardwarePageEmbedded} style={{ display: "contents" }}>
          <div className={equipStyles.embeddedSearchBox}>
            <Icon
              icon={searchPending ? "mdi:loading" : "mdi:magnify"}
              className={`${equipStyles.embeddedSearchIcon}${searchPending ? ` ${layout.spinning}` : ""}`}
              aria-hidden
            />
            <input
              ref={searchInputRef}
              type="text"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              placeholder={searchPlaceholder}
              value={searchValue}
              onChange={(event) => onSearchChange(event.target.value)}
              className={equipStyles.embeddedSearchInput}
              aria-label={searchAriaLabel || searchPlaceholder}
            />
            {searchValue && !searchPending ? (
              <button
                type="button"
                className={equipStyles.embeddedSearchClear}
                onClick={() => (onSearchClear ? onSearchClear() : onSearchChange(""))}
                aria-label={clearSearchLabel}
              >
                <Icon icon="mdi:close" aria-hidden />
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className={kit.searchBox}>
          <Icon
            icon={searchPending ? "mdi:loading" : "mdi:magnify"}
            className={`${kit.searchIcon}${searchPending ? ` ${layout.spinning}` : ""}`}
            aria-hidden
          />
          <input
            ref={searchInputRef}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
            className={kit.searchInput}
            aria-label={searchAriaLabel || searchPlaceholder}
          />
          {searchValue && !searchPending ? (
            <button
              type="button"
              className={kit.searchClear}
              onClick={() => (onSearchClear ? onSearchClear() : onSearchChange(""))}
              aria-label={clearSearchLabel}
            >
              <Icon icon="mdi:close" aria-hidden />
            </button>
          ) : null}
        </div>
      )
    ) : null;

  return (
    <div className={`${layout.tableSearchBar}${className ? ` ${className}` : ""}`}>
      {leading}
      {title ? (
        <header className={layout.cardHead}>
          {titleIcon ? (
            <span className={layout.cardHeadIcon} aria-hidden>
              <Icon icon={titleIcon} />
            </span>
          ) : null}
          <TitleTag className={layout.cardTitle}>{title}</TitleTag>
        </header>
      ) : null}

      {searchBox}

      <div className={layout.toolbarActions}>
        {filters ? (
          <div className={layout.statusChips} role="group" aria-label={filtersAriaLabel || title}>
            {filters}
          </div>
        ) : null}

        <div className={layout.toolbarGroupedActions}>
          {extraActions}

          {showMoreMenu ? (
            <DetailActionBar
              variant="compact"
              groups={moreMenuGroups}
              more={{ title: moreActionsLabel, menuAria: moreActionsLabel }}
            />
          ) : null}

          {showCreate
            ? (() => {
                const createBtn = (
                  <button
                    type="button"
                    className={`${kit.btnSquare} ${kit.btnSquarePrimary}`}
                    onClick={createAction.onClick}
                    disabled={createAction.disabled}
                    title={disableTooltips ? createAction.label : undefined}
                    aria-label={createAction.ariaLabel || createAction.label}
                  >
                    <Icon icon={createAction.icon || "mdi:plus"} aria-hidden />
                  </button>
                );
                return disableTooltips ? (
                  createBtn
                ) : (
                  <SmartTooltip content={createAction.label}>{createBtn}</SmartTooltip>
                );
              })()
            : null}
        </div>
      </div>
    </div>
  );
}
