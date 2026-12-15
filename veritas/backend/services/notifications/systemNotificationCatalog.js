const SYSTEM_NOTIFICATION_DEFS = [
  {
    key: "auth.password_reset",
    group: "auth",
    channels: ["email"],
    recipients: "user",
    // Sans cet e-mail, « Mot de passe oublié » ne fonctionne pas : il ne se désactive pas.
    essential: true,
    defaultEnabled: true,
    defaultEmail: true,
    defaultInApp: false,
    defaultSubject: "Réinitialisation de votre mot de passe Veritas",
    defaultTitle: "Mot de passe oublié",
    defaultBody:
      "<p>Bonjour{{#user.username}} {{user.username}}{{/user.username}},</p><p>Vous avez demandé la réinitialisation de votre mot de passe Veritas.</p><p><a href=\"{{resetLink}}\">Choisir un nouveau mot de passe</a></p><p>Ce lien expire dans 15 minutes.</p><p>Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail.</p>",
    variables: ["resetLink", "user.email", "user.username"],
  },
  {
    key: "auth.password_changed",
    group: "auth",
    channels: ["email"],
    recipients: "user",
    defaultEnabled: true,
    defaultEmail: true,
    defaultInApp: false,
    defaultSubject: "Votre mot de passe Veritas a été modifié",
    defaultTitle: "Mot de passe modifié",
    defaultBody:
      "<p>Bonjour,</p><p>Votre mot de passe a été mis à jour avec succès.</p><p>Si vous n'êtes pas à l'origine de ce changement, contactez immédiatement votre administrateur.</p>",
    variables: ["user.email", "user.username"],
  },
  {
    // Compte agent créé avec « Envoyer une invitation » : l'agent choisit son mot de passe.
    key: "auth.agent_invite",
    group: "auth",
    channels: ["email"],
    recipients: "user",
    essential: true,
    defaultEnabled: true,
    defaultEmail: true,
    defaultInApp: false,
    defaultSubject: "Votre accès à Veritas est prêt",
    defaultTitle: "Bienvenue dans l'équipe",
    defaultBody:
      "<p>Bonjour{{#user.username}} {{user.username}}{{/user.username}},</p><p>Un compte Veritas vient d'être créé pour vous{{#inviter.username}} par {{inviter.username}}{{/inviter.username}}, avec l'adresse <strong>{{user.email}}</strong>.</p><p><a href=\"{{activateLink}}\">Choisir mon mot de passe</a></p><p>Ce lien est valable 72 heures. Passé ce délai, utilisez « Mot de passe oublié » sur la page de connexion.</p>",
    variables: ["activateLink", "user.email", "user.username", "inviter.username"],
  },
  {
    key: "auth.portal_invite",
    group: "auth",
    channels: ["email"],
    recipients: "contact",
    essential: true,
    defaultEnabled: true,
    defaultEmail: true,
    defaultInApp: false,
    defaultSubject: "Activez votre accès au portail client Veritas",
    defaultTitle: "Invitation portail",
    defaultBody:
      '<p>Bonjour{{#contact.prenom}} {{contact.prenom}}{{/contact.prenom}},</p><p>Votre prestataire vous a ouvert un accès au portail client Veritas.</p><p><a href="{{activateLink}}">Activer mon accès</a></p><p>Ce lien expire dans 72 heures.</p>',
    variables: ["activateLink", "contact.prenom", "contact.nom", "contact.email"],
  },
  {
    // Invitation d'une personne qui n'a pas encore de fiche contact : elle s'inscrit elle-même.
    key: "auth.portal_welcome",
    group: "auth",
    channels: ["email"],
    recipients: "contact",
    defaultEnabled: true,
    defaultEmail: true,
    defaultInApp: false,
    defaultSubject: "Bienvenue sur l'espace client {{entreprise.nom}}",
    defaultTitle: "Bienvenue sur le portail",
    defaultBody:
      '<p>Bonjour{{#contact.prenom}} {{contact.prenom}}{{/contact.prenom}},</p><p>Vous êtes invité(e){{#inviter.username}} par {{inviter.username}}{{/inviter.username}} à rejoindre l\'espace client de <strong>{{entreprise.nom}}</strong> : suivez vos demandes, vos équipements et vos documents au même endroit.</p><p><a href="{{signupLink}}">Créer mon accès</a></p><p>Vous renseignerez vous-même vos coordonnées, modifiables ensuite depuis votre espace. Ce lien est valable 7 jours.</p>',
    variables: [
      "signupLink",
      "entreprise.nom",
      "contact.prenom",
      "contact.email",
      "inviter.username",
    ],
  },
  {
    key: "tickets.created_ack",
    group: "tickets",
    channels: ["email"],
    recipients: "requester",
    defaultEnabled: false,
    defaultEmail: false,
    defaultInApp: false,
    defaultSubject: "Ticket #{{ticket.ticket_number}} — nous avons bien reçu votre demande",
    defaultTitle: "Accusé de création",
    defaultBody:
      "<p>Bonjour{{#requester.prenom}} {{requester.prenom}}{{/requester.prenom}},</p><p>Votre demande a bien été enregistrée.</p><p><strong>Ticket #{{ticket.ticket_number}}</strong> — {{ticket.title}}</p><p>Entreprise : {{entreprise.nom}}</p><p>Nous revenons vers vous dès que possible.</p>",
    variables: [
      "ticket.ticket_number",
      "ticket.title",
      "ticket.status",
      "ticket.priority",
      "entreprise.nom",
      "requester.prenom",
      "requester.nom",
      "requester.email",
    ],
  },
  {
    key: "tickets.assigned",
    group: "tickets",
    channels: ["email", "inapp"],
    recipients: "assignees",
    inAppKey: "ticket_assigned",
    inAppFields: [],
    defaultEnabled: false,
    defaultEmail: false,
    defaultInApp: false,
    defaultSubject: "Ticket #{{ticket.ticket_number}} vous a été assigné",
    defaultTitle: "Ticket assigné",
    defaultBody:
      "<p>Bonjour {{user.username}},</p><p>Le ticket <strong>#{{ticket.ticket_number}} — {{ticket.title}}</strong> vous a été assigné.</p><p>Entreprise : {{entreprise.nom}}</p><p>Assigné par : {{agent.username}}</p>",
    defaultInAppTitle: "Assignation · #{{ticket.ticket_number}}",
    defaultInAppBody: "Vous avez été assigné au ticket {{ticket.title}}.",
    variables: [
      "ticket.ticket_number",
      "ticket.title",
      "ticket.status",
      "entreprise.nom",
      "user.username",
      "user.email",
      "agent.username",
    ],
  },
  {
    key: "tickets.updated",
    group: "tickets",
    channels: ["email", "inapp"],
    recipients: "assignees",
    inAppKey: "ticket_updated",
    inAppFields: ["notifyAssignees", "notifyWatchers"],
    defaultEnabled: false,
    defaultEmail: false,
    defaultInApp: false,
    defaultSubject: "Ticket #{{ticket.ticket_number}} mis à jour",
    defaultTitle: "Ticket mis à jour",
    defaultBody:
      "<p>Bonjour {{user.username}},</p><p>Le ticket <strong>#{{ticket.ticket_number}} — {{ticket.title}}</strong> a été mis à jour.</p><p>Statut : {{ticket.status}}</p><p>Champs modifiés : {{changedFields}}</p>",
    defaultInAppTitle: "Mise à jour · #{{ticket.ticket_number}}",
    defaultInAppBody: "Le ticket {{ticket.title}} a été mis à jour.",
    variables: [
      "ticket.ticket_number",
      "ticket.title",
      "ticket.status",
      "entreprise.nom",
      "changedFields",
      "user.username",
    ],
  },
  {
    key: "tickets.created",
    group: "tickets",
    channels: ["email", "inapp"],
    recipients: "assignees",
    inAppKey: "ticket_created",
    inAppFields: ["notifyAssignees", "notifyWatchers"],
    defaultEnabled: false,
    defaultEmail: false,
    defaultInApp: false,
    defaultSubject: "Nouveau ticket #{{ticket.ticket_number}} — {{ticket.title}}",
    defaultTitle: "Nouveau ticket",
    defaultBody:
      "<p>Bonjour {{user.username}},</p><p>Un nouveau ticket vous concerne : <strong>#{{ticket.ticket_number}} — {{ticket.title}}</strong></p><p>Entreprise : {{entreprise.nom}}</p>",
    defaultInAppTitle: "Nouveau ticket · #{{ticket.ticket_number}}",
    defaultInAppBody: "Un nouveau ticket a été créé : {{ticket.title}}.",
    variables: [
      "ticket.ticket_number",
      "ticket.title",
      "ticket.status",
      "entreprise.nom",
      "user.username",
    ],
  },
  {
    key: "tickets.commented",
    group: "tickets",
    channels: ["email", "inapp"],
    recipients: "assignees",
    inAppKey: "ticket_commented",
    inAppFields: ["notifyAssignees", "notifyWatchers", "excludeInternalComments"],
    defaultEnabled: false,
    defaultEmail: false,
    defaultInApp: false,
    defaultSubject: "Nouveau commentaire sur le ticket #{{ticket.ticket_number}}",
    defaultTitle: "Commentaire ticket",
    defaultBody:
      "<p>Bonjour {{user.username}},</p><p>{{comment.author}} a commenté le ticket <strong>#{{ticket.ticket_number}} — {{ticket.title}}</strong></p><p>{{comment.preview}}</p>",
    defaultInAppTitle: "Commentaire · #{{ticket.ticket_number}}",
    defaultInAppBody: "{{comment.author}} : {{comment.preview}}",
    variables: [
      "ticket.ticket_number",
      "ticket.title",
      "comment.author",
      "comment.preview",
      "entreprise.nom",
      "user.username",
    ],
  },
  {
    key: "tickets.mentioned",
    group: "tickets",
    channels: ["inapp"],
    recipients: "mentioned",
    inAppKey: "ticket_mentioned",
    inAppFields: ["excludeInternalComments"],
    defaultEnabled: true,
    defaultEmail: false,
    defaultInApp: true,
    defaultSubject: "Mention sur le ticket #{{ticket.ticket_number}}",
    defaultTitle: "Mention ticket",
    defaultBody:
      "<p>Bonjour {{user.username}},</p><p>{{comment.author}} vous a mentionné sur le ticket <strong>#{{ticket.ticket_number}} — {{ticket.title}}</strong></p><p>{{comment.preview}}</p>",
    defaultInAppTitle: "Mention · #{{ticket.ticket_number}}",
    defaultInAppBody: "{{comment.author}} vous a mentionné : {{comment.preview}}",
    variables: [
      "ticket.ticket_number",
      "ticket.title",
      "comment.author",
      "comment.preview",
      "entreprise.nom",
      "user.username",
    ],
  },
  {
    key: "tickets.resolved",
    group: "tickets",
    channels: ["email", "inapp"],
    recipients: "assignees",
    inAppKey: "ticket_resolved",
    inAppFields: ["notifyAssignees", "notifyWatchers"],
    defaultEnabled: false,
    defaultEmail: false,
    defaultInApp: false,
    defaultSubject: "Ticket #{{ticket.ticket_number}} résolu",
    defaultTitle: "Ticket résolu",
    defaultBody:
      "<p>Bonjour {{user.username}},</p><p>Le ticket <strong>#{{ticket.ticket_number}} — {{ticket.title}}</strong> a été marqué comme résolu.</p>",
    defaultInAppTitle: "Résolu · #{{ticket.ticket_number}}",
    defaultInAppBody: "Le ticket {{ticket.title}} est résolu.",
    variables: [
      "ticket.ticket_number",
      "ticket.title",
      "ticket.status",
      "entreprise.nom",
      "user.username",
    ],
  },
  {
    key: "tickets.satisfaction",
    group: "tickets",
    channels: ["email", "inapp"],
    recipients: "assignees",
    inAppKey: "ticket_satisfaction",
    inAppFields: ["notifyAssignees", "notifyWatchers"],
    defaultEnabled: false,
    defaultEmail: false,
    defaultInApp: false,
    defaultSubject: "Avis client sur le ticket #{{ticket.ticket_number}}",
    defaultTitle: "Satisfaction client",
    defaultBody:
      "<p>Bonjour {{user.username}},</p><p>{{satisfaction.author}} a noté le ticket <strong>#{{ticket.ticket_number}}</strong> : {{satisfaction.rating}}/5</p><p>{{satisfaction.message}}</p>",
    defaultInAppTitle: "Avis client · #{{ticket.ticket_number}}",
    defaultInAppBody: "{{satisfaction.author}} · {{satisfaction.rating}}/5",
    variables: [
      "ticket.ticket_number",
      "ticket.title",
      "satisfaction.author",
      "satisfaction.rating",
      "satisfaction.message",
      "user.username",
    ],
  },
  {
    key: "tickets.validation_requested",
    group: "tickets",
    channels: ["email", "inapp"],
    recipients: "validator",
    inAppKey: "ticket_validation_requested",
    defaultEnabled: false,
    defaultEmail: false,
    defaultInApp: false,
    defaultSubject: "Validation demandée — ticket #{{ticket.ticket_number}}",
    defaultTitle: "Validation demandée",
    defaultBody:
      "<p>Bonjour {{user.username}},</p><p>{{agent.username}} vous demande de valider le ticket <strong>#{{ticket.ticket_number}} — {{ticket.title}}</strong></p><p>{{validation.message}}</p>",
    defaultInAppTitle: "Validation · #{{ticket.ticket_number}}",
    defaultInAppBody: "{{agent.username}} demande votre validation.",
    variables: [
      "ticket.ticket_number",
      "ticket.title",
      "agent.username",
      "validation.message",
      "user.username",
    ],
  },
  {
    key: "tickets.validation_responded",
    group: "tickets",
    channels: ["email", "inapp"],
    recipients: "requester_agent",
    inAppKey: "ticket_validation_responded",
    defaultEnabled: false,
    defaultEmail: false,
    defaultInApp: false,
    defaultSubject: "Réponse de validation — ticket #{{ticket.ticket_number}}",
    defaultTitle: "Validation répondue",
    defaultBody:
      "<p>Bonjour {{user.username}},</p><p>{{validation.validator}} a {{validation.decision}} le ticket <strong>#{{ticket.ticket_number}} — {{ticket.title}}</strong></p><p>{{validation.message}}</p>",
    defaultInAppTitle: "Validation · #{{ticket.ticket_number}}",
    defaultInAppBody: "{{validation.validator}} : {{validation.decision}}",
    variables: [
      "ticket.ticket_number",
      "ticket.title",
      "validation.validator",
      "validation.decision",
      "validation.message",
      "user.username",
    ],
  },
  {
    key: "planning.event_created",
    group: "planning",
    channels: ["email", "inapp"],
    recipients: "assignees",
    defaultEnabled: false,
    defaultEmail: false,
    defaultInApp: false,
    defaultSubject: "Nouvel événement : {{event.title}}",
    defaultTitle: "Événement planifié",
    defaultBody:
      "<p>Bonjour {{user.username}},</p><p>Un événement vous a été attribué.</p><p><strong>{{event.title}}</strong></p><p>Type : {{event.type}}</p><p>Début : {{event.start}}</p><p>Fin : {{event.end}}</p><p>Entreprise : {{entreprise.nom}}</p>",
    defaultInAppTitle: "Événement · {{event.title}}",
    defaultInAppBody: "Un événement vous a été attribué le {{event.start}}.",
    variables: [
      "event.title",
      "event.type",
      "event.start",
      "event.end",
      "event.description",
      "entreprise.nom",
      "user.username",
      "user.email",
      "agent.username",
    ],
  },
  {
    key: "planning.tour_published",
    group: "planning",
    channels: ["email", "inapp"],
    recipients: "assignees",
    defaultEnabled: true,
    defaultEmail: false,
    defaultInApp: true,
    defaultSubject: "Votre tournée du {{tour.date}}",
    defaultTitle: "Tournée publiée",
    defaultBody:
      "<p>Bonjour {{user.username}},</p><p>Votre tournée du <strong>{{tour.date}}</strong> est prête : {{tour.stops_count}} arrêt(s), départ à {{tour.start_time}} ({{tour.start_label}}), fin prévue vers {{tour.end_time}}.</p><p>{{tour.stops_summary}}</p><p>Le détail est dans Planning › Tournée.</p>",
    defaultInAppTitle: "Tournée du {{tour.date}}",
    defaultInAppBody: "{{tour.stops_count}} arrêt(s) · départ {{tour.start_time}}",
    variables: [
      "tour.date",
      "tour.start_time",
      "tour.start_label",
      "tour.end_time",
      "tour.stops_count",
      "tour.stops_summary",
      "user.username",
      "user.email",
      "agent.username",
    ],
  },
  {
    key: "documents.vault_shared",
    group: "documents",
    channels: ["email", "inapp"],
    recipients: "portal_users",
    defaultEnabled: false,
    defaultEmail: false,
    defaultInApp: false,
    defaultSubject: "Nouveau document dans votre coffre-fort — {{document.file_name}}",
    defaultTitle: "Document ajouté au coffre-fort",
    defaultBody:
      '<p>Bonjour,</p><p>Un nouveau document a été partagé avec votre entreprise sur le portail client.</p><p><strong>{{document.file_name}}</strong></p><p>Catégorie : {{document.category}}</p><p>Entreprise : {{entreprise.nom}}</p><p><a href="{{portalLink}}">Ouvrir mon coffre-fort</a></p>',
    defaultInAppTitle: "Document · {{document.file_name}}",
    defaultInAppBody: "Un document a été ajouté au coffre-fort de {{entreprise.nom}}.",
    variables: [
      "document.file_name",
      "document.category",
      "document.description",
      "entreprise.nom",
      "portalLink",
    ],
  },
  {
    key: "vault.access_shared",
    group: "documents",
    channels: ["email", "inapp"],
    recipients: "contact",
    defaultEnabled: false,
    defaultEmail: false,
    defaultInApp: false,
    defaultSubject: "Un accès vous a été partagé — {{secret.title}}",
    defaultTitle: "Partage d'accès portail",
    defaultBody:
      '<p>Bonjour{{#contact.prenom}} {{contact.prenom}}{{/contact.prenom}},</p><p>Un accès sécurisé vient d\'être partagé avec vous sur le portail client.</p><p><strong>{{secret.title}}</strong></p><p>{{secret.description}}</p><p>Entreprise : {{entreprise.nom}}</p><p><a href="{{portalLink}}">Consulter mon coffre-fort</a></p>',
    defaultInAppTitle: "Accès partagé · {{secret.title}}",
    defaultInAppBody: "Un accès sécurisé vous a été partagé.",
    variables: [
      "secret.title",
      "secret.description",
      "secret.expires_at",
      "secret.max_views",
      "contact.prenom",
      "contact.nom",
      "contact.email",
      "entreprise.nom",
      "portalLink",
    ],
  },
  {
    // Abonnés d'une entreprise, d'un contact ou d'un périphérique : activité sur ses tickets.
    key: "subscriptions.ticket_activity",
    group: "subscriptions",
    channels: ["email"],
    recipients: "subscribers",
    defaultEnabled: true,
    defaultEmail: true,
    defaultInApp: false,
    defaultSubject: "{{event.label}} · #{{ticket.ticket_number}} — {{ticket.title}}",
    defaultTitle: "{{event.label}}",
    defaultBody:
      '<p>Bonjour {{user.username}},</p><p>Vous suivez {{subscription.typeLabel}} <strong>{{subscription.name}}</strong> : il y a du nouveau sur un de ses tickets.</p><p><strong>#{{ticket.ticket_number}} — {{ticket.title}}</strong><br />Entreprise : {{entreprise.nom}}<br />Statut : {{ticket.status}}</p>{{#comment.preview}}<p>{{comment.author}} : {{comment.preview}}</p>{{/comment.preview}}<p style="color:#6b7a90;font-size:13px;">Vous recevez cet e-mail car vous êtes abonné(e) à {{subscription.typeLabel}} {{subscription.name}}. Pour ne plus le recevoir, désabonnez-vous depuis sa fiche.</p>',
    variables: [
      "event.label",
      "subscription.typeLabel",
      "subscription.name",
      "ticket.ticket_number",
      "ticket.title",
      "ticket.status",
      "entreprise.nom",
      "comment.author",
      "comment.preview",
      "user.username",
    ],
  },
  {
    // Réponse publique d'un agent envoyée au demandeur d'un ticket arrivé par e-mail.
    // Activée dans Administration › Collecte mail (« Répondre par e-mail ») ; l'objet garde
    // toujours « [Ticket #n] », qui ramène la réponse du client dans le bon ticket.
    key: "tickets.reply_requester",
    group: "exchanges",
    channels: ["email"],
    recipients: "requester",
    essential: true,
    defaultEnabled: true,
    defaultEmail: true,
    defaultInApp: false,
    defaultSubject: "Re: {{ticket.title}} [Ticket #{{ticket.ticket_number}}]",
    defaultTitle: "Re: {{ticket.title}} [Ticket #{{ticket.ticket_number}}]",
    defaultBody:
      '<div>{{{reply.content}}}</div><p style="margin:18px 0 0;color:#5c6b82;font-size:13px;">{{reply.author}}<br />Ticket #{{ticket.ticket_number}} · {{ticket.title}}</p><p style="margin:12px 0 0;color:#8a97ab;font-size:12px;">Répondez simplement à cet e-mail pour compléter votre demande.</p>',
    variables: [
      "reply.content",
      "reply.author",
      "ticket.ticket_number",
      "ticket.title",
      "entreprise.nom",
      "requester.prenom",
      "requester.nom",
    ],
  },
  {
    // Rapport KPI (envoi manuel ou planifié), PDF en pièce jointe.
    key: "reports.kpi",
    group: "reports",
    channels: ["email"],
    recipients: "custom",
    essential: true,
    defaultEnabled: true,
    defaultEmail: true,
    defaultInApp: false,
    defaultSubject: "Rapport KPI {{organisation.nom}} — {{report.period}}",
    defaultTitle: "Rapport KPI",
    defaultBody:
      '<p>Bonjour,</p><p>Veuillez trouver ci-joint le rapport KPI pour la période demandée.</p><p style="color:#5c6b82;font-size:13px;">{{organisation.nom}} · {{report.period}}{{#report.scope}} · {{report.scope}}{{/report.scope}}</p>',
    variables: ["report.period", "report.scope", "organisation.nom"],
  },
];

/** Thèmes de la page Administration › E-mails › Modèles, dans l'ordre d'affichage. */
const SYSTEM_NOTIFICATION_GROUP_ORDER = [
  "auth",
  "tickets",
  "subscriptions",
  "exchanges",
  "planning",
  "documents",
  "reports",
];

/** Catalogue lu par l'administration : une seule source pour les modèles par défaut. */
export function getSystemNotificationCatalogPayload() {
  return {
    groups: SYSTEM_NOTIFICATION_GROUP_ORDER,
    items: SYSTEM_NOTIFICATION_DEFS.map((def) => ({
      key: def.key,
      group: def.group,
      channels: def.channels,
      recipients: def.recipients,
      essential: Boolean(def.essential),
      inAppKey: def.inAppKey || null,
      inAppFields: def.inAppFields || [],
      variables: def.variables || [],
      defaults: {
        enabled: def.essential ? true : def.defaultEnabled === true,
        emailEnabled:
          def.channels.includes("email") && (def.essential || def.defaultEmail === true),
        inAppEnabled: def.channels.includes("inapp") && def.defaultInApp === true,
        subject: def.defaultSubject,
        title: def.defaultTitle,
        body: def.defaultBody,
        inAppTitle: def.defaultInAppTitle || def.defaultTitle,
        inAppBody: def.defaultInAppBody || "",
      },
    })),
  };
}

export function getSystemNotificationDef(key) {
  return SYSTEM_NOTIFICATION_DEFS.find((item) => item.key === key) || null;
}

function getByPath(source, path) {
  return String(path || "")
    .split(".")
    .reduce((acc, part) => (acc == null ? undefined : acc[part]), source);
}

function escapeTemplateHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * {{a.b}} insère une valeur, {{#a}}…{{/a}} n'affiche le bloc que si elle existe.
 * Avec `escapeHtml` (corps et titre des e-mails), les valeurs sont échappées : un titre de
 * ticket ne peut pas injecter de HTML. {{{a.b}}} insère une valeur déjà en HTML, telle quelle.
 */
export function renderSystemTemplate(content = "", context = {}, { escapeHtml = false } = {}) {
  const src = String(content || "");
  const withConditionals = src.replace(
    /\{\{#([\w.]+)\}\}([\s\S]*?)\{\{\/\1\}\}/g,
    (_m, token, inner) => {
      const value = getByPath(context, token);
      if (value === null || value === undefined || value === false || String(value).trim() === "")
        return "";
      return inner;
    },
  );
  const withRaw = withConditionals.replace(/\{\{\{\s*([\w.]+)\s*\}\}\}/g, (_m, token) => {
    const value = getByPath(context, token);
    return value === null || value === undefined ? "" : String(value);
  });
  return withRaw.replace(/\{\{\s*([^}#/][^}]*)\s*\}\}/g, (_m, tokenRaw) => {
    const token = String(tokenRaw || "").trim();
    const value = getByPath(context, token);
    if (value === null || value === undefined || String(value) === "") return "";
    return escapeHtml ? escapeTemplateHtml(value) : String(value);
  });
}

function pickFlag(value, fallback) {
  return typeof value === "boolean" ? value : fallback === true;
}

function normalizeSystemNotification(def, raw = {}) {
  const item = raw && typeof raw === "object" ? raw : {};
  return {
    key: def.key,
    // Un e-mail essentiel (mot de passe oublié, invitations) part toujours : seul son texte change.
    enabled: def.essential ? true : pickFlag(item.enabled, def.defaultEnabled),
    emailEnabled: def.channels.includes("email")
      ? def.essential || pickFlag(item.emailEnabled, def.defaultEmail)
      : false,
    inAppEnabled: def.channels.includes("inapp")
      ? pickFlag(item.inAppEnabled, def.defaultInApp)
      : false,
    subject: String(item.subject || "").trim() || def.defaultSubject,
    title: String(item.title || "").trim() || def.defaultTitle,
    body: String(item.body || item.content || "").trim() || def.defaultBody,
    inAppTitle: String(item.inAppTitle || "").trim() || def.defaultInAppTitle || def.defaultTitle,
    inAppBody: String(item.inAppBody || "").trim() || def.defaultInAppBody || "",
  };
}

export function normalizeSystemNotifications(raw = {}) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return Object.fromEntries(
    SYSTEM_NOTIFICATION_DEFS.map((def) => [
      def.key,
      normalizeSystemNotification(def, source[def.key]),
    ]),
  );
}
