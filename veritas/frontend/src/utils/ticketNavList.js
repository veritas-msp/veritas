/**
 * Ordre de la dernière liste de tickets affichée, pour passer d'un ticket au suivant
 * depuis la fiche sans revenir à la liste. Gardé pour la session de l'onglet.
 */
const STORAGE_KEY = "veritas_ticket_nav_list";
const MAX_ITEMS = 500;

/** @param {string} family "support" | "sales" */
function keyFor(family) {
  return `${STORAGE_KEY}:${family || "support"}`;
}

/**
 * @param {Array<{ id: any, ticket_number?: any, title?: string }>} tickets
 * @param {string} [family]
 */
export function saveTicketNavList(tickets, family = "support") {
  try {
    const items = (Array.isArray(tickets) ? tickets : [])
      .filter((ticket) => ticket && ticket.id != null)
      .slice(0, MAX_ITEMS)
      .map((ticket) => ({
        id: ticket.id,
        ticketNumber: ticket.ticket_number ?? null,
        title: ticket.title || "",
      }));
    sessionStorage.setItem(keyFor(family), JSON.stringify(items));
  } catch {
    /* storage unavailable: no previous / next navigation */
  }
}

/**
 * @param {any} ticketId
 * @param {string} [family]
 * @returns {{ index: number, total: number, prev: any, next: any } | null}
 */
export function getTicketNavNeighbors(ticketId, family = "support") {
  if (ticketId == null) return null;
  let items = [];
  try {
    items = JSON.parse(sessionStorage.getItem(keyFor(family)) || "[]");
  } catch {
    return null;
  }
  if (!Array.isArray(items) || items.length < 2) return null;
  const index = items.findIndex((item) => String(item.id) === String(ticketId));
  if (index === -1) return null;
  return {
    index,
    total: items.length,
    prev: index > 0 ? items[index - 1] : null,
    next: index < items.length - 1 ? items[index + 1] : null,
  };
}
