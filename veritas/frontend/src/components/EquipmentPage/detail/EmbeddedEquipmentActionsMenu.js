import { useMemo } from "react";
import DetailActionBar, { menuGroupsFromItems } from "../../shared/DetailActionBar/DetailActionBar";

/**
 * Bouton « … » des lignes de tableau (matériel, cybersécurité) : même apparence que le
 * menu « Plus » des fiches. Les séparateurs (`{ type: "divider" }`) découpent le menu en
 * sections ; un seul menu ouvert à la fois, piloté par le tableau (openMenuKey).
 *
 * items: [{ id, icon, label, hint?, onClick, disabled?, active?, danger?, proOnly?, animId? }
 *         | { type: "divider", title? }]
 */
export default function EmbeddedEquipmentActionsMenu({
  menuKey,
  openMenuKey,
  onOpenChange,
  items = [],
  isPro = false,
  label = "Actions",
}) {
  const groups = useMemo(() => menuGroupsFromItems(items, { isPro }), [items, isPro]);

  if (!groups.length) return null;
  return (
    <DetailActionBar
      variant="compact"
      groups={groups}
      more={{ title: label, menuAria: label }}
      menuOpen={openMenuKey === menuKey}
      onMenuOpenChange={(next) => onOpenChange?.(next ? menuKey : null)}
    />
  );
}
