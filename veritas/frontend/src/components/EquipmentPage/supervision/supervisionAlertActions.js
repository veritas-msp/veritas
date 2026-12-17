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

/** L'alerte est reliée à un projet (« Créer un ticket » › Projet), pas à un ticket. */
export function isProjectLink(item) {
  const kind = item?.linkedTicketKind || item?.alertState?.linkedTicketKind || "";
  return String(kind).toLowerCase() === "project";
}

/** Entrées du menu d'une alerte selon son état (partagé avec le panneau de détail). */
export function buildAlertMenuEntries(item, n2, handlers, { busy = false } = {}) {
  // Alerte de démonstration : rien à faire dessus, aucun appel au serveur.
  if (item?.isTest) return [];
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
      label: item?.intervention ? m.journal || m.details : m.details,
      onClick: () => handlers.onSelect(item),
    });
  }
  // Le suivi (notes, actions) s'ouvre dans sa fenêtre, pas dans l'alerte.
  if (!isChild && item?.intervention && handlers.onOpenFollow) {
    entries.push({
      key: "follow",
      icon: "mdi:clipboard-text-outline",
      label: m.follow || "Ouvrir le suivi",
      onClick: () => handlers.onOpenFollow(item),
    });
  }
  if (linkedTicketId) {
    const project = isProjectLink(item);
    entries.push({
      key: "openTicket",
      icon: project ? "lucide:square-pen" : "mdi:open-in-new",
      label: project ? m.openProject || "Ouvrir le projet" : m.openTicket,
      onClick: () => handlers.onOpenTicket?.(item),
    });
  } else if (!isChild && handlers.onCreateTicket) {
    // Une suite concrète à l'alerte : ticket de support, de prestation ou projet.
    entries.push({
      key: "createTicket",
      icon: "mdi:ticket-outline",
      label: m.ticket || "Créer un ticket",
      onClick: () => handlers.onCreateTicket(item),
    });
  }
  if (!isChild && monitoring && handlers.onMaintenance) {
    entries.push({
      key: "pause",
      icon: "mdi:traffic-cone",
      label: m.pause,
      disabled: busy,
      onClick: () => handlers.onMaintenance(item),
    });
  }
  // Le reste : consultation.
  entries.push({ key: "sep1", separator: true });
  // Relire l'équipement dans Checkmk maintenant : c'est l'outil qui dit si le problème tient
  // encore, l'alerte n'est jamais fermée à la main.
  if (monitoring && handlers.onRefresh) {
    entries.push({
      key: "refresh",
      icon: busy ? "mdi:loading" : "mdi:refresh",
      label: m.refresh || "Rafraîchir le statut",
      hint: m.refreshHint,
      disabled: busy,
      onClick: () => handlers.onRefresh(item),
    });
  }
  if (canOpenDevice) {
    entries.push({
      key: "device",
      icon: "mdi:devices",
      label: m.device,
      hint: m.deviceHint,
      onClick: () => handlers.onOpenDevice?.(item),
    });
  }
  entries.push({
    key: "history",
    icon: "mdi:history",
    label: m.history,
    onClick: () => handlers.onOpenHistory?.(item.title || ""),
  });
  // Administrateurs : fermer à la main une alerte qu'aucun outil ne fermera plus
  // (périphérique supprimé ou sorti de la supervision). Elle revient si le problème tient.
  if (!isChild && handlers.onForceClose) {
    entries.push({ key: "sep2", separator: true });
    entries.push({
      key: "forceClose",
      icon: "mdi:close-circle-outline",
      label: m.forceClose || "Clore l'alerte",
      hint: m.forceCloseHint,
      danger: true,
      disabled: busy,
      onClick: () => handlers.onForceClose(item),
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
 * Sans suivi → « Créer un suivi » · avec suivi → « Suivi » (ouvre sa fenêtre).
 * Une alerte ne se ferme jamais à la main : seul l'outil de supervision la résout.
 */
export function primaryAction(item, n2, { canTake = true } = {}) {
  const wf = item?.workflowStatus || "open";
  if (item?.isMergeChild || item?.isTest) return null;
  if (wf === "open") {
    // Lecture seule : rien à lancer tant que personne n'a pris l'alerte.
    if (!canTake) return null;
    return {
      kind: "take",
      label: n2.primary?.take || "Créer un suivi",
      icon: "mdi:clipboard-plus-outline",
    };
  }
  return {
    kind: "follow",
    label: n2.primary?.follow || "Suivi",
    icon: "mdi:clipboard-text-outline",
  };
}

/** Lance l'action principale avec les handlers de la file ou du panneau. */
export function runPrimaryAction(primary, item, handlers = {}) {
  if (!primary || !item) return;
  if (primary.kind === "take") handlers.onAck?.(item);
  else if (primary.kind === "follow") (handlers.onOpenFollow || handlers.onSelect)?.(item);
}

export function initials(name) {
  return String(name || "")
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}
