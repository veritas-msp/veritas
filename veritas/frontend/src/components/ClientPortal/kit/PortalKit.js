/**
 * Socle commun des pages du portail client : une seule mise en page pour toutes les sections.
 *
 *   <PortalPage icon title subtitle actions>
 *     <PortalStats items />
 *     <PortalSection title …>…</PortalSection>
 *   </PortalPage>
 *
 * Construit sur le kit d'interface de l'application (UiKitPageHero, UiKitPanel,
 * UiKitEmptyState, UiKitAlert) pour que le portail ressemble au reste de Veritas.
 */
import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { Link } from "react-router-dom";
import { UiKitAlert, UiKitEmptyState, UiKitPageHero, UiKitPanel, UiKitSortIcon } from "../../UiKit";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";
import styles from "./portalKit.module.css";

export function PortalPage({
  icon,
  title,
  subtitle = null,
  actions = null,
  children,
  guideId,
  width = "wide",
}) {
  return (
    <div className={`${styles.page} ${width === "narrow" ? styles.pageNarrow : ""}`.trim()}>
      <UiKitPageHero
        className={styles.hero}
        icon={icon}
        title={title}
        subtitle={subtitle}
        actions={actions}
        guideId={guideId}
        stackOnMobile
      />
      {children}
    </div>
  );
}

/** En-tête seul, pour les pages qui gardent leur propre mise en page (fiche ticket, profil…). */
export function PortalHeader({ icon, title, subtitle = null, actions = null, guideId }) {
  return (
    <UiKitPageHero
      className={styles.hero}
      icon={icon}
      title={title}
      subtitle={subtitle}
      actions={actions}
      guideId={guideId}
      stackOnMobile
    />
  );
}

/** Carte de contenu : titre, action à droite, corps. */
export function PortalSection({
  title,
  icon = null,
  description = null,
  action = null,
  meta = null,
  flush = false,
  className = "",
  children,
}) {
  return (
    <UiKitPanel
      title={title}
      icon={icon}
      description={description}
      titleMeta={meta}
      action={action}
      flush={flush}
      className={`${styles.section} ${className}`.trim()}
      bodyClassName={flush ? styles.sectionBodyFlush : styles.sectionBody}
    >
      {children}
    </UiKitPanel>
  );
}

/**
 * Chiffres clés. Chaque élément : { key, icon, value, label, tone, to?, onClick?, active?, hint? }.
 * tone : neutral | accent | success | warn | danger.
 */
export function PortalStats({ items = [], ariaLabel }) {
  const list = items.filter(Boolean);
  if (!list.length) return null;
  return (
    <div className={styles.stats} role="list" aria-label={ariaLabel}>
      {list.map((item) => {
        const inner = (
          <>
            <span className={`${styles.statIcon} ${styles[`tone_${item.tone || "neutral"}`]}`}>
              <Icon icon={item.icon} aria-hidden />
            </span>
            <span className={styles.statBody}>
              <span className={styles.statValue}>{item.value ?? 0}</span>
              <span className={styles.statLabel}>{item.label}</span>
              {item.hint ? <span className={styles.statHint}>{item.hint}</span> : null}
            </span>
          </>
        );
        const className = `${styles.stat} ${item.active ? styles.statActive : ""}`.trim();
        if (item.to) {
          return (
            <Link key={item.key} to={item.to} className={className} role="listitem">
              {inner}
            </Link>
          );
        }
        if (item.onClick) {
          return (
            <button
              key={item.key}
              type="button"
              className={className}
              onClick={item.onClick}
              aria-pressed={item.active ? true : undefined}
              role="listitem"
            >
              {inner}
            </button>
          );
        }
        return (
          <div key={item.key} className={`${className} ${styles.statStatic}`} role="listitem">
            {inner}
          </div>
        );
      })}
    </div>
  );
}

/** Onglets d'une page. items : { key, label, icon?, count? }. */
export function PortalTabs({ items = [], value, onChange, ariaLabel }) {
  return (
    <div className={styles.tabs} role="tablist" aria-label={ariaLabel}>
      <UiKitSlidingIndicator variant="none" className={styles.tabIndicator} />
      {items.map((tab) => {
        const active = tab.key === value;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            className={`${styles.tab} ${active ? styles.tabActive : ""}`.trim()}
            onClick={() => onChange?.(tab.key)}
          >
            {tab.icon ? <Icon icon={tab.icon} aria-hidden /> : null}
            <span>{tab.label}</span>
            {tab.count != null ? <span className={styles.tabCount}>{tab.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Chargement, erreur ou vide : même rendu sur toutes les pages. */
export function PortalState({ kind = "loading", title, text, icon, action = null }) {
  if (kind === "loading") {
    return (
      <div className={styles.loading} role="status" aria-live="polite">
        <span className={styles.spinner} aria-hidden />
        {text ? <span>{text}</span> : null}
      </div>
    );
  }
  if (kind === "error") {
    return (
      <UiKitAlert tone="danger" action={action}>
        {title ? <strong>{title}</strong> : null}
        {text ? <span> {text}</span> : null}
      </UiKitAlert>
    );
  }
  return (
    <div className={styles.empty}>
      <UiKitEmptyState icon={icon || "mdi:inbox-outline"} title={title} text={text} bare />
      {action}
    </div>
  );
}

/** Pastille d'état. tone : neutral | accent | success | warn | danger. */
export function PortalBadge({ tone = "neutral", icon = null, children, title }) {
  return (
    <span className={`${styles.badge} ${styles[`badge_${tone}`] || ""}`.trim()} title={title}>
      {icon ? <Icon icon={icon} aria-hidden /> : null}
      {children}
    </span>
  );
}

/** Liste clé / valeur (fiche, contrat…). rows : { label, value }[] — les vides sont omis. */
export function PortalFacts({ rows = [], columns = 2 }) {
  const list = rows.filter((row) => row && row.value != null && row.value !== "");
  if (!list.length) return null;
  return (
    <dl className={styles.facts} style={{ "--facts-cols": columns }}>
      {list.map((row) => (
        <div key={row.key || row.label} className={styles.fact}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Lien « Voir tout » d'une section. */
export function PortalSectionLink({ to, children }) {
  return (
    <Link to={to} className={styles.sectionLink}>
      {children}
      <Icon icon="mdi:arrow-right" aria-hidden />
    </Link>
  );
}

/**
 * Tableau triable du portail.
 *   columns : { key, label, sortable?: true, className?, align? }[]
 *   sortRows(rows, key, direction) → lignes triées (sinon tri sur row[key])
 *   renderCells(row) → <td>…</td>[]
 *   onRowClick(row) → ligne cliquable (Entrée / Espace au clavier)
 */
export function PortalTable({
  columns = [],
  rows = [],
  renderCells,
  sortRows,
  initialSort = null,
  onRowClick,
  rowLabel,
  rowClassName,
  sortHint = "Trier par {column}",
}) {
  const [sort, setSort] = useState(initialSort);
  const sorted = useMemo(() => {
    const list = Array.isArray(rows) ? [...rows] : [];
    if (!sort?.key) return list;
    if (sortRows) return sortRows(list, sort.key, sort.direction);
    const factor = sort.direction === "desc" ? -1 : 1;
    return list.sort((a, b) => {
      const va = a?.[sort.key];
      const vb = b?.[sort.key];
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * factor;
      return (
        String(va ?? "").localeCompare(String(vb ?? ""), undefined, {
          numeric: true,
          sensitivity: "base",
        }) * factor
      );
    });
  }, [rows, sort, sortRows]);

  const toggle = (key) =>
    setSort((prev) =>
      prev?.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "asc" },
    );

  return (
    <div className={styles.tableScroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            {columns.map((col) => {
              const sortable = col.sortable !== false;
              const active = sort?.key === col.key;
              return (
                <th
                  key={col.key}
                  scope="col"
                  className={`${col.className || ""} ${sortable ? styles.thSortable : ""}`.trim()}
                  aria-sort={
                    active ? (sort.direction === "asc" ? "ascending" : "descending") : undefined
                  }
                  title={sortable ? sortHint.replace("{column}", col.label) : undefined}
                  onClick={sortable ? () => toggle(col.key) : undefined}
                  onKeyDown={
                    sortable
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            toggle(col.key);
                          }
                        }
                      : undefined
                  }
                  tabIndex={sortable ? 0 : undefined}
                >
                  <span className={styles.thInner}>
                    {col.label}
                    {sortable ? (
                      <UiKitSortIcon active={active} direction={sort?.direction} />
                    ) : null}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, index) => {
            const clickable = Boolean(onRowClick);
            return (
              <tr
                key={row.id ?? row.key ?? index}
                className={`${clickable ? styles.rowClickable : ""} ${rowClassName?.(row) || ""}`.trim()}
                onClick={clickable ? () => onRowClick(row) : undefined}
                onKeyDown={
                  clickable
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onRowClick(row);
                        }
                      }
                    : undefined
                }
                tabIndex={clickable ? 0 : undefined}
                role={clickable ? "link" : undefined}
                aria-label={clickable && rowLabel ? rowLabel(row) : undefined}
              >
                {renderCells(row)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Barre d'outils d'une liste : recherche à gauche, actions à droite. */
export function PortalToolbar({ search, onSearch, placeholder, children }) {
  return (
    <div className={styles.toolbar}>
      {onSearch ? (
        <label className={styles.search}>
          <Icon icon="mdi:magnify" aria-hidden />
          <input
            type="search"
            value={search}
            placeholder={placeholder}
            aria-label={placeholder}
            onChange={(e) => onSearch(e.target.value)}
          />
        </label>
      ) : null}
      <div className={styles.toolbarActions}>{children}</div>
    </div>
  );
}

export { styles as portalKitStyles };
