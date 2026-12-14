import { Icon } from "@iconify/react";

import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { getIconPath } from "../../../utils/assetHelper";
import { describeAlertSource } from "./supervisionAlertProvenance";
import styles from "./SupervisionAlertSource.module.css";

/** Le « V » de Veritas, dessiné dans la couleur du thème (pas d'image figée). */
function VeritasMark() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden focusable="false">
      <path d="M20 20 L35 20 L50 60 L65 20 L80 20 L60 80 L40 80 Z" fill="currentColor" />
    </svg>
  );
}

/** Tuile du logo de l'outil : glyphe blanc sur la couleur de la marque, ou logo officiel. */
export function AlertSourceLogo({ meta, size = "md" }) {
  const sizeClass = size === "sm" ? styles.logoSm : size === "lg" ? styles.logoLg : "";
  if (meta?.veritas) {
    return (
      <span className={`${styles.logo} ${styles.logoVeritas} ${sizeClass}`.trim()} aria-hidden>
        <VeritasMark />
      </span>
    );
  }
  if (meta?.image) {
    return (
      <span className={`${styles.logo} ${styles.logoImage} ${sizeClass}`.trim()} aria-hidden>
        <img src={getIconPath(meta.image)} alt="" draggable={false} />
      </span>
    );
  }
  return (
    <span
      className={`${styles.logo} ${sizeClass}`.trim()}
      style={{ "--source-color": meta?.color }}
      aria-hidden
    >
      <Icon icon={meta?.icon || "mdi:radar"} />
    </span>
  );
}

/**
 * Provenance d'une alerte : logo de l'outil, son nom, puis le canal (webhook,
 * synchronisation, API…). `inline` tient sur une ligne, `compact` n'affiche que le logo et
 * le canal ; `size="lg"` grossit le tout (mode TV).
 */
export default function SupervisionAlertSource({
  alert,
  variant = "stack",
  size = "md",
  className = "",
}) {
  const locale = useAppLocale();
  const source = describeAlertSource(alert, locale);
  const label = [source.toolName, source.channelLabel].filter(Boolean).join(" · ");
  if (variant === "logo") {
    // Logo seul (file étroite, panneau de détail ouvert) : le reste au survol.
    return (
      <span
        className={`${styles.source} ${className}`.trim()}
        title={`${label}\n${source.hint}`}
        data-source-tool={source.tool}
        data-source-channel={source.channel || undefined}
      >
        <AlertSourceLogo meta={source.meta} size="md" />
        <span className={styles.srOnly}>{label}</span>
      </span>
    );
  }
  const classes = [
    styles.source,
    variant === "inline" ? styles.inline : variant === "compact" ? styles.compact : "",
    size === "lg" ? styles.large : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  const logoSize = size === "lg" ? "lg" : variant === "compact" ? "sm" : "md";
  return (
    <span
      className={classes}
      title={`${label}\n${source.hint}`}
      data-source-tool={source.tool}
      data-source-channel={source.channel || undefined}
    >
      <AlertSourceLogo meta={source.meta} size={logoSize} />
      <span className={styles.text}>
        {variant === "compact" ? null : <span className={styles.tool}>{source.toolName}</span>}
        {source.channelLabel ? (
          <span className={styles.channel}>{source.channelLabel}</span>
        ) : variant === "compact" ? (
          <span className={styles.channel}>{source.toolName}</span>
        ) : null}
      </span>
    </span>
  );
}

/**
 * Provenance d'un groupe d'alertes (même périphérique) : la provenance commune s'il n'y en
 * a qu'une, sinon les logos des outils concernés côte à côte.
 */
export function SupervisionAlertSourceGroup({ alerts = [], size = "md", variant = "stack" }) {
  const locale = useAppLocale();
  const list = Array.isArray(alerts) ? alerts.filter(Boolean) : [];
  const seen = new Map();
  for (const alert of list) {
    const source = describeAlertSource(alert, locale);
    const key = `${source.tool}|${source.channel || ""}`;
    if (!seen.has(key)) seen.set(key, { alert, source });
  }
  const distinct = [...seen.values()];
  if (!distinct.length) return null;
  if (distinct.length === 1) {
    return <SupervisionAlertSource alert={distinct[0].alert} size={size} variant={variant} />;
  }
  const tools = new Map();
  for (const { source } of distinct) {
    if (!tools.has(source.tool)) tools.set(source.tool, source);
  }
  const label = distinct
    .map(({ source }) => [source.toolName, source.channelLabel].filter(Boolean).join(" · "))
    .join("\n");
  return (
    <span className={`${styles.source} ${styles.group}`} title={label}>
      <span className={styles.logos} aria-hidden>
        {[...tools.values()].map((source) => (
          <AlertSourceLogo
            key={source.tool}
            meta={source.meta}
            size={size === "lg" ? "md" : "sm"}
          />
        ))}
      </span>
      <span className={styles.srOnly}>{label.replace(/\n/g, ", ")}</span>
    </span>
  );
}
