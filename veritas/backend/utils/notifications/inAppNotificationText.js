/**
 * Texte enregistré avec chaque notification de la cloche (titre + corps), dans la langue par
 * défaut de l'application. L'interface affiche sa propre rédaction, dans la langue de chaque
 * utilisateur, à partir du type et du `payload` : ce texte sert de repli (type inconnu, client
 * plus ancien) et de trace lisible en base.
 */
const TEXTS = {
  fr: {
    ticket: "Ticket",
    client: "Le client",
    system: "Veritas",
    ticket_commented: (p) => ({
      title: `${p.isInternal ? "Note interne" : "Nouveau message"} · ${p.ticketLabel}`,
      body: p.preview ? `${p.actorName} : ${p.preview}` : `${p.actorName} a répondu sur le ticket.`,
    }),
    ticket_mentioned: (p) => ({
      title: `Mention · ${p.ticketLabel}`,
      body: p.preview
        ? `${p.actorName} vous a mentionné : ${p.preview}`
        : `${p.actorName} vous a mentionné.`,
    }),
    ticket_assigned: (p) => ({
      title: `Ticket assigné · ${p.ticketLabel}`,
      body: p.actorName
        ? `${p.actorName} vous a assigné ce ticket.`
        : "Ce ticket vous a été assigné.",
    }),
    ticket_created: (p) => ({
      title: `Nouveau ticket · ${p.ticketLabel}`,
      body: p.unassigned
        ? `Ticket non assigné${p.clientName ? ` · ${p.clientName}` : ""}.`
        : `Nouveau ticket${p.clientName ? ` · ${p.clientName}` : ""}.`,
    }),
    ticket_updated: (p) => ({
      title: `Ticket mis à jour · ${p.ticketLabel}`,
      body: p.newStatus ? `Nouveau statut : ${p.newStatus}.` : "Le ticket a été mis à jour.",
    }),
    ticket_resolved: (p) => ({
      title: `Ticket résolu · ${p.ticketLabel}`,
      body: p.actorName ? `Résolu par ${p.actorName}.` : "Le ticket a été résolu.",
    }),
    ticket_satisfaction: (p) => ({
      title: `Avis client · ${p.ticketLabel}`,
      body: `${p.actorName} · ${p.averageRating}/5${p.preview ? ` — ${p.preview}` : ""}`,
    }),
    ticket_validation_requested: (p) => ({
      title: `Validation demandée · ${p.ticketLabel}`,
      body: p.preview
        ? `${p.actorName} : ${p.preview}`
        : `${p.actorName} vous demande de valider ce ticket.`,
    }),
    ticket_validation_responded: (p) => ({
      title: `${p.approved ? "Validation acceptée" : "Validation refusée"} · ${p.ticketLabel}`,
      body: p.preview
        ? `${p.actorName} : ${p.preview}`
        : `${p.actorName} a ${p.approved ? "accepté" : "refusé"} la validation.`,
    }),
    ticket_side_conversation: (p) => ({
      title: `Conversation annexe · ${p.ticketLabel}`,
      body: p.preview
        ? `${p.actorName} : ${p.preview}`
        : `${p.actorName}${p.subject ? ` · ${p.subject}` : ""}`,
    }),
    planning_event_assigned: (p) => ({
      title: `Intervention planifiée · ${p.eventTitle || "Planning"}`,
      body:
        [p.startLabel, p.clientName].filter(Boolean).join(" · ") ||
        "Un créneau vous a été attribué.",
    }),
    planning_tour_published: (p) => ({
      title: `Tournée publiée · ${p.tourDateLabel || ""}`.trim(),
      body: `${p.stopsCount || 0} visite(s)${p.actorName ? ` · publiée par ${p.actorName}` : ""}`,
    }),
  },
  en: {
    ticket: "Ticket",
    client: "The client",
    system: "Veritas",
    ticket_commented: (p) => ({
      title: `${p.isInternal ? "Internal note" : "New message"} · ${p.ticketLabel}`,
      body: p.preview ? `${p.actorName}: ${p.preview}` : `${p.actorName} replied on the ticket.`,
    }),
    ticket_mentioned: (p) => ({
      title: `Mention · ${p.ticketLabel}`,
      body: p.preview
        ? `${p.actorName} mentioned you: ${p.preview}`
        : `${p.actorName} mentioned you.`,
    }),
    ticket_assigned: (p) => ({
      title: `Ticket assigned · ${p.ticketLabel}`,
      body: p.actorName
        ? `${p.actorName} assigned this ticket to you.`
        : "This ticket was assigned to you.",
    }),
    ticket_created: (p) => ({
      title: `New ticket · ${p.ticketLabel}`,
      body: p.unassigned
        ? `Unassigned ticket${p.clientName ? ` · ${p.clientName}` : ""}.`
        : `New ticket${p.clientName ? ` · ${p.clientName}` : ""}.`,
    }),
    ticket_updated: (p) => ({
      title: `Ticket updated · ${p.ticketLabel}`,
      body: p.newStatus ? `New status: ${p.newStatus}.` : "The ticket was updated.",
    }),
    ticket_resolved: (p) => ({
      title: `Ticket resolved · ${p.ticketLabel}`,
      body: p.actorName ? `Resolved by ${p.actorName}.` : "The ticket was resolved.",
    }),
    ticket_satisfaction: (p) => ({
      title: `Customer feedback · ${p.ticketLabel}`,
      body: `${p.actorName} · ${p.averageRating}/5${p.preview ? ` — ${p.preview}` : ""}`,
    }),
    ticket_validation_requested: (p) => ({
      title: `Validation requested · ${p.ticketLabel}`,
      body: p.preview
        ? `${p.actorName}: ${p.preview}`
        : `${p.actorName} asked you to validate this ticket.`,
    }),
    ticket_validation_responded: (p) => ({
      title: `${p.approved ? "Validation approved" : "Validation rejected"} · ${p.ticketLabel}`,
      body: p.preview
        ? `${p.actorName}: ${p.preview}`
        : `${p.actorName} ${p.approved ? "approved" : "rejected"} the validation.`,
    }),
    ticket_side_conversation: (p) => ({
      title: `Side conversation · ${p.ticketLabel}`,
      body: p.preview
        ? `${p.actorName}: ${p.preview}`
        : `${p.actorName}${p.subject ? ` · ${p.subject}` : ""}`,
    }),
    planning_event_assigned: (p) => ({
      title: `Scheduled job · ${p.eventTitle || "Planning"}`,
      body:
        [p.startLabel, p.clientName].filter(Boolean).join(" · ") || "A slot was assigned to you.",
    }),
    planning_tour_published: (p) => ({
      title: `Route published · ${p.tourDateLabel || ""}`.trim(),
      body: `${p.stopsCount || 0} visit(s)${p.actorName ? ` · published by ${p.actorName}` : ""}`,
    }),
  },
};

export function pickNotificationTextLocale(locale) {
  return String(locale || "")
    .toLowerCase()
    .startsWith("fr")
    ? "fr"
    : "en";
}

export function buildTicketLabel(payload = {}, locale = "fr") {
  const texts = TEXTS[pickNotificationTextLocale(locale)];
  const hasNumber = payload.ticketNumber != null && String(payload.ticketNumber).trim() !== "";
  const title = String(payload.ticketTitle || "").trim();
  // « #16 Imprimante en panne » : le titre de la notification a déjà son « · ».
  if (hasNumber) return title ? `#${payload.ticketNumber} ${title}` : `#${payload.ticketNumber}`;
  return title || texts.ticket;
}

/** { title, body } d'une notification, `payload` tel qu'enregistré. */
export function buildInAppNotificationText(type, payload = {}, locale = "fr") {
  const texts = TEXTS[pickNotificationTextLocale(locale)];
  const render = texts[type];
  const actorName =
    String(payload.actorName || "").trim() ||
    (payload.actorKind === "client" ? texts.client : texts.system);
  const params = {
    ...payload,
    actorName,
    ticketLabel: buildTicketLabel(payload, locale),
    approved: payload.decision === "approved",
  };
  const result = render ? render(params) : { title: type, body: "" };
  return {
    title: String(result.title || type).slice(0, 250),
    body: String(result.body || "").slice(0, 2000),
  };
}
