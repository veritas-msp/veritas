/** Actions d’une alerte (menu de ligne, panneau de détail, action principale). */

/** Entrées du menu d'une alerte selon son état (partagé avec le panneau de détail). */
export function buildAlertMenuEntries(
  item,
  n2,
  handlers,
  { busy = false, resyncBusy = false } = {},
) {
  const wf = item?.workflowStatus || "open";
  const isChild = Boolean(item?.isMergeChild);
  const linkedTicketId = item?.linkedTicketId || item?.alertState?.linkedTicketId || null;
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
  if (!isChild && wf === "acked") {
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
  if (!isChild && (wf === "acked" || wf === "linked")) {
    entries.push({
      key: "resolve",
      icon: "mdi:check-circle-outline",
      label: m.resolve,
      disabled: busy,
      onClick: () => handlers.onResolve?.(item),
    });
    entries.push({
      key: "release",
      icon: "mdi:account-arrow-left-outline",
      label: m.release,
      disabled: busy,
      onClick: () => handlers.onUnack?.(item),
    });
  }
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
  entries.push({ key: "sep2", separator: true });
  entries.push({
    key: "maintenance",
    icon: "mdi:traffic-cone",
    label: m.maintenance,
    disabled: busy,
    onClick: () => handlers.onMaintenance?.(item),
  });
  if (!isChild) {
    entries.push({
      key: "ignore",
      icon: "mdi:bell-off-outline",
      label: m.ignore,
      danger: true,
      disabled: busy,
      onClick: () => handlers.onIgnore?.(item),
    });
  }
  return entries.filter((entry, i, list) => {
    if (!entry.separator) return true;
    const prev = list[i - 1];
    return i > 0 && prev && !prev.separator && i < list.length - 1;
  });
}

/** Action principale visible sur la ligne, selon l'état de l'alerte. */
export function primaryAction(item, n2) {
  const wf = item?.workflowStatus || "open";
  if (item?.isMergeChild) return null;
  if (wf === "open")
    return { kind: "take", label: n2.primary?.take, icon: "mdi:hand-back-right-outline" };
  if (wf === "acked" || wf === "linked")
    return { kind: "resolve", label: n2.primary?.resolve, icon: "mdi:check" };
  return null;
}

export function initials(name) {
  return String(name || "")
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}
