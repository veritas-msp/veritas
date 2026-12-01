/** Actions d’une alerte (menu de ligne, panneau de détail, action principale). */

/**
 * Alerte tenue par la supervision (Checkmk) : elle se ferme d'elle-même quand le service
 * repasse OK. Pas de « Résoudre » à la main ; pour la faire taire, on la met en pause.
 */
export function isMonitoringAlert(item) {
  const id = String(item?.queueItemId || item?.alertState?.queueItemId || item?.id || "");
  return id.startsWith("mk:");
}

function linkedTicketIdOf(item) {
  return item?.linkedTicketId || item?.alertState?.linkedTicketId || null;
}

/** Entrées du menu d'une alerte selon son état (partagé avec le panneau de détail). */
export function buildAlertMenuEntries(
  item,
  n2,
  handlers,
  { busy = false, resyncBusy = false } = {},
) {
  // Alerte de démonstration : rien à faire dessus, aucun appel au serveur.
  if (item?.isTest) return [];
  const wf = item?.workflowStatus || "open";
  const isChild = Boolean(item?.isMergeChild);
  const monitoring = isMonitoringAlert(item);
  const linkedTicketId = linkedTicketIdOf(item);
  const canOpenDevice = Boolean(
    item?.equipment || item?.equipmentId || item?.alertState?.equipmentId,
  );
  const m = n2.menu || {};
  const entries = [];
  if (handlers.onSelect) {
    entries.push({
      key: "details",
      icon: "mdi:card-text-outline",
      label: m.details,
      onClick: () => handlers.onSelect(item),
    });
  }
  // Les 3 gestes du N2 : prendre (bouton principal), ticket, pause.
  if (!isChild && !linkedTicketId) {
    entries.push({
      key: "ticket",
      icon: "mdi:ticket-outline",
      label: m.ticket,
      disabled: busy,
      onClick: () => handlers.onTicketSupport?.(item),
    });
  }
  if (linkedTicketId) {
    entries.push({
      key: "openTicket",
      icon: "mdi:open-in-new",
      label: m.openTicket,
      onClick: () => handlers.onOpenTicket?.(item),
    });
  }
  if (!isChild && monitoring && handlers.onMaintenance) {
    entries.push({
      key: "pause",
      icon: "mdi:pause-circle-outline",
      label: m.pause,
      disabled: busy,
      onClick: () => handlers.onMaintenance(item),
    });
  }
  if (!isChild && !monitoring && (wf === "acked" || wf === "linked")) {
    entries.push({
      key: "resolve",
      icon: "mdi:check-circle-outline",
      label: m.resolve,
      disabled: busy,
      onClick: () => handlers.onResolve?.(item),
    });
  }
  if (!isChild && wf === "acked") {
    entries.push({
      key: "release",
      icon: "mdi:account-arrow-left-outline",
      label: m.release,
      disabled: busy,
      onClick: () => handlers.onUnack?.(item),
    });
  }
  if (!isChild && !monitoring && handlers.onIgnore) {
    entries.push({
      key: "ignore",
      icon: "mdi:bell-off-outline",
      label: m.ignore,
      danger: true,
      disabled: busy,
      onClick: () => handlers.onIgnore(item),
    });
  }
  // Le reste : consultation et outils.
  entries.push({ key: "sep1", separator: true });
  if (canOpenDevice) {
    entries.push({
      key: "device",
      icon: "mdi:devices",
      label: m.device,
      onClick: () => handlers.onOpenDevice?.(item),
    });
  }
  entries.push({
    key: "history",
    icon: "mdi:history",
    label: m.history,
    onClick: () => handlers.onOpenHistory?.(item.title || ""),
  });
  if (item?.hostName && handlers.onResync) {
    entries.push({
      key: "resync",
      icon: "mdi:sync",
      label: m.resync,
      disabled: busy || resyncBusy,
      onClick: () => handlers.onResync(item),
    });
  }
  if (isChild) {
    entries.push({
      key: "unmerge",
      icon: "mdi:source-branch-minus",
      label: m.unmerge,
      disabled: busy,
      onClick: () => handlers.onUnmerge?.(item),
    });
  }
  return entries.filter((entry, i, list) => {
    if (!entry.separator) return true;
    const prev = list[i - 1];
    return i > 0 && prev && !prev.separator && i < list.length - 1;
  });
}

/**
 * Action principale visible sur la ligne : la prochaine étape.
 * À traiter → Je prends · pris sans ticket → Ticket · ticket lié → rien (la supervision ferme).
 * Hors supervision (contrats, sauvegardes…), une alerte prise se résout à la main.
 */
export function primaryAction(item, n2) {
  const wf = item?.workflowStatus || "open";
  if (item?.isMergeChild || item?.isTest) return null;
  if (wf === "open")
    return { kind: "take", label: n2.primary?.take, icon: "mdi:hand-back-right-outline" };
  if (!isMonitoringAlert(item)) {
    if (wf === "acked" || wf === "linked")
      return { kind: "resolve", label: n2.primary?.resolve, icon: "mdi:check" };
    return null;
  }
  if (wf === "acked" && !linkedTicketIdOf(item))
    return { kind: "ticket", label: n2.primary?.ticket, icon: "mdi:ticket-outline" };
  return null;
}

/** Lance l'action principale avec les handlers de la file ou du panneau. */
export function runPrimaryAction(primary, item, handlers = {}) {
  if (!primary || !item) return;
  if (primary.kind === "take") handlers.onAck?.(item);
  else if (primary.kind === "ticket") handlers.onTicketSupport?.(item);
  else handlers.onResolve?.(item);
}

export function initials(name) {
  return String(name || "")
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}
