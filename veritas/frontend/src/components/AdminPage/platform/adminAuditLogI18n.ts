export interface AuditLogCopy {
  title: string;
  description: string;
  scopeHint: string;
  searchPlaceholder: string;
  periods: Record<"1d" | "7d" | "30d" | "90d" | "all", string>;
  allUsers: string;
  allTypes: string;
  allActions: string;
  allOrigins: string;
  origins: Record<"agents" | "portal" | "system" | "external", string>;
  operations: Record<"INSERT" | "UPDATE" | "DELETE", string>;
  columns: Record<"date" | "by" | "action" | "element" | "company" | "details", string>;
  sources: Record<string, string>;
  tasks: Record<string, string>;
  system: string;
  deletedUser: string;
  impersonatedBy: string;
  reset: string;
  exportCsv: string;
  retention: string;
  forever: string;
  days: string;
  range: string;
  empty: string;
  emptyAll: string;
  loadError: string;
  fieldCount: string;
  more: string;
  historyOf: string;
  clearHistory: string;
  detailWhen: string;
  detailBy: string;
  detailOrigin: string;
  detailCompany: string;
  detailElement: string;
  detailRequest: string;
  detailIp: string;
  detailRequestId: string;
  field: string;
  before: string;
  after: string;
  value: string;
  createdValues: string;
  deletedValues: string;
  changedValues: string;
  noFields: string;
  redacted: string;
  yes: string;
  no: string;
  related: string;
  showHistory: string;
  close: string;
  retentionTitle: string;
  retentionDescription: string;
  retentionLabel: string;
  retentionChoices: Record<string, string>;
  retentionStats: string;
  retentionEmpty: string;
  save: string;
  saved: string;
}

const fr: AuditLogCopy = {
  title: "Journal des modifications",
  description:
    "Chaque création, modification et suppression faite dans Veritas : par qui, quand, d'où, et les valeurs avant / après.",
  scopeHint:
    "Les synchronisations automatiques (Checkmk, Proxmox, agents RMM…) ne figurent ici que lorsqu'elles touchent les tickets, entreprises, contacts, utilisateurs ou le planning. Les mots de passe, clés et jetons sont masqués.",
  searchPlaceholder: "Rechercher un élément, une valeur, un e-mail, une adresse…",
  periods: {
    "1d": "Dernières 24 h",
    "7d": "7 derniers jours",
    "30d": "30 derniers jours",
    "90d": "90 derniers jours",
    all: "Tout l'historique",
  },
  allUsers: "Tous les utilisateurs",
  allTypes: "Tous les éléments",
  allActions: "Toutes les actions",
  allOrigins: "Toutes les origines",
  origins: {
    agents: "Agents",
    portal: "Portail client",
    system: "Tâches automatiques",
    external: "Webhooks, formulaires, agents RMM",
  },
  operations: { INSERT: "Création", UPDATE: "Modification", DELETE: "Suppression" },
  columns: {
    date: "Date",
    by: "Par",
    action: "Action",
    element: "Élément",
    company: "Entreprise",
    details: "Champs",
  },
  sources: {
    user: "Agent",
    portal: "Portail client",
    system: "Tâche automatique",
    webhook: "Webhook",
    public: "Formulaire public",
    rmm_agent: "Agent RMM",
    auth: "Connexion",
    setup: "Installation",
    anonymous: "Sans session",
  },
  tasks: {
    mail_collector: "Collecte des e-mails",
    supervision: "Supervision",
    "system-checkmk": "Synchro Checkmk",
  },
  system: "Système",
  deletedUser: "Utilisateur supprimé",
  impersonatedBy: "via {name}",
  reset: "Réinitialiser",
  exportCsv: "Exporter (CSV)",
  retention: "Conservation : {value}",
  forever: "illimitée",
  days: "{n} jours",
  range: "{start}–{end} sur {total}",
  empty: "Aucune modification ne correspond à ces filtres.",
  emptyAll: "Aucune modification enregistrée pour l'instant.",
  loadError: "Impossible de charger le journal.",
  fieldCount: "{n} champs",
  more: "+{n}",
  historyOf: "Historique : {label}",
  clearHistory: "Revenir à tout le journal",
  detailWhen: "Date",
  detailBy: "Par",
  detailOrigin: "Origine",
  detailCompany: "Entreprise",
  detailElement: "Élément",
  detailRequest: "Requête",
  detailIp: "Adresse IP",
  detailRequestId: "ID de requête",
  field: "Champ",
  before: "Avant",
  after: "Après",
  value: "Valeur",
  createdValues: "Valeurs à la création",
  deletedValues: "Valeurs au moment de la suppression",
  changedValues: "Champs modifiés",
  noFields: "Aucun champ renseigné.",
  redacted: "Valeur masquée",
  yes: "Oui",
  no: "Non",
  related: "Dans la même action ({n})",
  showHistory: "Historique de cet élément",
  close: "Fermer",
  retentionTitle: "Conservation du journal",
  retentionDescription:
    "Les entrées plus anciennes que cette durée sont supprimées automatiquement (vérification toutes les 6 heures).",
  retentionLabel: "Durée de conservation",
  retentionChoices: {
    "30": "30 jours",
    "90": "3 mois",
    "180": "6 mois",
    "365": "1 an",
    "730": "2 ans",
    "1825": "5 ans",
    "0": "Illimitée",
  },
  retentionStats: "{total} entrées enregistrées, la plus ancienne du {date}.",
  retentionEmpty: "Aucune entrée enregistrée pour l'instant.",
  save: "Enregistrer",
  saved: "Durée de conservation enregistrée.",
};

const en: AuditLogCopy = {
  title: "Audit log",
  description:
    "Every creation, change and deletion made in Veritas: by whom, when, from where, and the values before / after.",
  scopeHint:
    "Automatic syncs (Checkmk, Proxmox, RMM agents…) only show here when they touch tickets, companies, contacts, users or the planning. Passwords, keys and tokens are hidden.",
  searchPlaceholder: "Search an item, a value, an e-mail, an address…",
  periods: {
    "1d": "Last 24 hours",
    "7d": "Last 7 days",
    "30d": "Last 30 days",
    "90d": "Last 90 days",
    all: "All history",
  },
  allUsers: "All users",
  allTypes: "All items",
  allActions: "All actions",
  allOrigins: "All origins",
  origins: {
    agents: "Agents",
    portal: "Client portal",
    system: "Automatic tasks",
    external: "Webhooks, forms, RMM agents",
  },
  operations: { INSERT: "Created", UPDATE: "Changed", DELETE: "Deleted" },
  columns: {
    date: "Date",
    by: "By",
    action: "Action",
    element: "Item",
    company: "Company",
    details: "Fields",
  },
  sources: {
    user: "Agent",
    portal: "Client portal",
    system: "Automatic task",
    webhook: "Webhook",
    public: "Public form",
    rmm_agent: "RMM agent",
    auth: "Sign-in",
    setup: "Setup",
    anonymous: "No session",
  },
  tasks: {
    mail_collector: "Mail collection",
    supervision: "Monitoring",
    "system-checkmk": "Checkmk sync",
  },
  system: "System",
  deletedUser: "Deleted user",
  impersonatedBy: "via {name}",
  reset: "Reset",
  exportCsv: "Export (CSV)",
  retention: "Retention: {value}",
  forever: "unlimited",
  days: "{n} days",
  range: "{start}–{end} of {total}",
  empty: "No change matches these filters.",
  emptyAll: "No change recorded yet.",
  loadError: "Unable to load the audit log.",
  fieldCount: "{n} fields",
  more: "+{n}",
  historyOf: "History: {label}",
  clearHistory: "Back to the whole log",
  detailWhen: "Date",
  detailBy: "By",
  detailOrigin: "Origin",
  detailCompany: "Company",
  detailElement: "Item",
  detailRequest: "Request",
  detailIp: "IP address",
  detailRequestId: "Request ID",
  field: "Field",
  before: "Before",
  after: "After",
  value: "Value",
  createdValues: "Values when created",
  deletedValues: "Values when deleted",
  changedValues: "Changed fields",
  noFields: "No field filled in.",
  redacted: "Hidden value",
  yes: "Yes",
  no: "No",
  related: "In the same action ({n})",
  showHistory: "History of this item",
  close: "Close",
  retentionTitle: "Audit log retention",
  retentionDescription:
    "Entries older than this are deleted automatically (checked every 6 hours).",
  retentionLabel: "Keep entries for",
  retentionChoices: {
    "30": "30 days",
    "90": "3 months",
    "180": "6 months",
    "365": "1 year",
    "730": "2 years",
    "1825": "5 years",
    "0": "Unlimited",
  },
  retentionStats: "{total} entries recorded, the oldest from {date}.",
  retentionEmpty: "No entry recorded yet.",
  save: "Save",
  saved: "Retention saved.",
};

const de: AuditLogCopy = {
  title: "Änderungsprotokoll",
  description:
    "Jede Erstellung, Änderung und Löschung in Veritas: von wem, wann, woher, mit den Werten vorher / nachher.",
  scopeHint:
    "Automatische Synchronisierungen (Checkmk, Proxmox, RMM-Agenten…) erscheinen hier nur, wenn sie Tickets, Unternehmen, Kontakte, Benutzer oder die Planung betreffen. Passwörter, Schlüssel und Token werden ausgeblendet.",
  searchPlaceholder: "Element, Wert, E-Mail, Adresse suchen…",
  periods: {
    "1d": "Letzte 24 Stunden",
    "7d": "Letzte 7 Tage",
    "30d": "Letzte 30 Tage",
    "90d": "Letzte 90 Tage",
    all: "Gesamter Verlauf",
  },
  allUsers: "Alle Benutzer",
  allTypes: "Alle Elemente",
  allActions: "Alle Aktionen",
  allOrigins: "Alle Herkünfte",
  origins: {
    agents: "Agenten",
    portal: "Kundenportal",
    system: "Automatische Aufgaben",
    external: "Webhooks, Formulare, RMM-Agenten",
  },
  operations: { INSERT: "Erstellt", UPDATE: "Geändert", DELETE: "Gelöscht" },
  columns: {
    date: "Datum",
    by: "Von",
    action: "Aktion",
    element: "Element",
    company: "Unternehmen",
    details: "Felder",
  },
  sources: {
    user: "Agent",
    portal: "Kundenportal",
    system: "Automatische Aufgabe",
    webhook: "Webhook",
    public: "Öffentliches Formular",
    rmm_agent: "RMM-Agent",
    auth: "Anmeldung",
    setup: "Installation",
    anonymous: "Ohne Sitzung",
  },
  tasks: {
    mail_collector: "E-Mail-Abruf",
    supervision: "Überwachung",
    "system-checkmk": "Checkmk-Synchronisierung",
  },
  system: "System",
  deletedUser: "Gelöschter Benutzer",
  impersonatedBy: "über {name}",
  reset: "Zurücksetzen",
  exportCsv: "Exportieren (CSV)",
  retention: "Aufbewahrung: {value}",
  forever: "unbegrenzt",
  days: "{n} Tage",
  range: "{start}–{end} von {total}",
  empty: "Keine Änderung entspricht diesen Filtern.",
  emptyAll: "Noch keine Änderung erfasst.",
  loadError: "Das Protokoll konnte nicht geladen werden.",
  fieldCount: "{n} Felder",
  more: "+{n}",
  historyOf: "Verlauf: {label}",
  clearHistory: "Zurück zum gesamten Protokoll",
  detailWhen: "Datum",
  detailBy: "Von",
  detailOrigin: "Herkunft",
  detailCompany: "Unternehmen",
  detailElement: "Element",
  detailRequest: "Anfrage",
  detailIp: "IP-Adresse",
  detailRequestId: "Anfrage-ID",
  field: "Feld",
  before: "Vorher",
  after: "Nachher",
  value: "Wert",
  createdValues: "Werte bei der Erstellung",
  deletedValues: "Werte bei der Löschung",
  changedValues: "Geänderte Felder",
  noFields: "Kein Feld ausgefüllt.",
  redacted: "Ausgeblendeter Wert",
  yes: "Ja",
  no: "Nein",
  related: "In derselben Aktion ({n})",
  showHistory: "Verlauf dieses Elements",
  close: "Schließen",
  retentionTitle: "Aufbewahrung des Protokolls",
  retentionDescription: "Ältere Einträge werden automatisch gelöscht (Prüfung alle 6 Stunden).",
  retentionLabel: "Aufbewahrungsdauer",
  retentionChoices: {
    "30": "30 Tage",
    "90": "3 Monate",
    "180": "6 Monate",
    "365": "1 Jahr",
    "730": "2 Jahre",
    "1825": "5 Jahre",
    "0": "Unbegrenzt",
  },
  retentionStats: "{total} Einträge erfasst, der älteste vom {date}.",
  retentionEmpty: "Noch kein Eintrag erfasst.",
  save: "Speichern",
  saved: "Aufbewahrungsdauer gespeichert.",
};

const it: AuditLogCopy = {
  title: "Registro delle modifiche",
  description:
    "Ogni creazione, modifica ed eliminazione fatta in Veritas: da chi, quando, da dove, con i valori prima / dopo.",
  scopeHint:
    "Le sincronizzazioni automatiche (Checkmk, Proxmox, agenti RMM…) compaiono qui solo quando toccano ticket, aziende, contatti, utenti o la pianificazione. Password, chiavi e token sono nascosti.",
  searchPlaceholder: "Cerca un elemento, un valore, un'e-mail, un indirizzo…",
  periods: {
    "1d": "Ultime 24 ore",
    "7d": "Ultimi 7 giorni",
    "30d": "Ultimi 30 giorni",
    "90d": "Ultimi 90 giorni",
    all: "Tutta la cronologia",
  },
  allUsers: "Tutti gli utenti",
  allTypes: "Tutti gli elementi",
  allActions: "Tutte le azioni",
  allOrigins: "Tutte le origini",
  origins: {
    agents: "Agenti",
    portal: "Portale clienti",
    system: "Attività automatiche",
    external: "Webhook, moduli, agenti RMM",
  },
  operations: { INSERT: "Creazione", UPDATE: "Modifica", DELETE: "Eliminazione" },
  columns: {
    date: "Data",
    by: "Da",
    action: "Azione",
    element: "Elemento",
    company: "Azienda",
    details: "Campi",
  },
  sources: {
    user: "Agente",
    portal: "Portale clienti",
    system: "Attività automatica",
    webhook: "Webhook",
    public: "Modulo pubblico",
    rmm_agent: "Agente RMM",
    auth: "Accesso",
    setup: "Installazione",
    anonymous: "Senza sessione",
  },
  tasks: {
    mail_collector: "Raccolta e-mail",
    supervision: "Monitoraggio",
    "system-checkmk": "Sincronizzazione Checkmk",
  },
  system: "Sistema",
  deletedUser: "Utente eliminato",
  impersonatedBy: "tramite {name}",
  reset: "Reimposta",
  exportCsv: "Esporta (CSV)",
  retention: "Conservazione: {value}",
  forever: "illimitata",
  days: "{n} giorni",
  range: "{start}–{end} di {total}",
  empty: "Nessuna modifica corrisponde a questi filtri.",
  emptyAll: "Nessuna modifica registrata per ora.",
  loadError: "Impossibile caricare il registro.",
  fieldCount: "{n} campi",
  more: "+{n}",
  historyOf: "Cronologia: {label}",
  clearHistory: "Torna a tutto il registro",
  detailWhen: "Data",
  detailBy: "Da",
  detailOrigin: "Origine",
  detailCompany: "Azienda",
  detailElement: "Elemento",
  detailRequest: "Richiesta",
  detailIp: "Indirizzo IP",
  detailRequestId: "ID richiesta",
  field: "Campo",
  before: "Prima",
  after: "Dopo",
  value: "Valore",
  createdValues: "Valori alla creazione",
  deletedValues: "Valori all'eliminazione",
  changedValues: "Campi modificati",
  noFields: "Nessun campo compilato.",
  redacted: "Valore nascosto",
  yes: "Sì",
  no: "No",
  related: "Nella stessa azione ({n})",
  showHistory: "Cronologia di questo elemento",
  close: "Chiudi",
  retentionTitle: "Conservazione del registro",
  retentionDescription:
    "Le voci più vecchie vengono eliminate automaticamente (controllo ogni 6 ore).",
  retentionLabel: "Durata di conservazione",
  retentionChoices: {
    "30": "30 giorni",
    "90": "3 mesi",
    "180": "6 mesi",
    "365": "1 anno",
    "730": "2 anni",
    "1825": "5 anni",
    "0": "Illimitata",
  },
  retentionStats: "{total} voci registrate, la più vecchia del {date}.",
  retentionEmpty: "Nessuna voce registrata per ora.",
  save: "Salva",
  saved: "Durata di conservazione salvata.",
};

const es: AuditLogCopy = {
  title: "Registro de cambios",
  description:
    "Cada creación, modificación y eliminación hecha en Veritas: quién, cuándo, desde dónde y los valores antes / después.",
  scopeHint:
    "Las sincronizaciones automáticas (Checkmk, Proxmox, agentes RMM…) solo aparecen aquí cuando afectan a tickets, empresas, contactos, usuarios o la planificación. Las contraseñas, claves y tokens se ocultan.",
  searchPlaceholder: "Buscar un elemento, un valor, un correo, una dirección…",
  periods: {
    "1d": "Últimas 24 horas",
    "7d": "Últimos 7 días",
    "30d": "Últimos 30 días",
    "90d": "Últimos 90 días",
    all: "Todo el historial",
  },
  allUsers: "Todos los usuarios",
  allTypes: "Todos los elementos",
  allActions: "Todas las acciones",
  allOrigins: "Todos los orígenes",
  origins: {
    agents: "Agentes",
    portal: "Portal de clientes",
    system: "Tareas automáticas",
    external: "Webhooks, formularios, agentes RMM",
  },
  operations: { INSERT: "Creación", UPDATE: "Modificación", DELETE: "Eliminación" },
  columns: {
    date: "Fecha",
    by: "Por",
    action: "Acción",
    element: "Elemento",
    company: "Empresa",
    details: "Campos",
  },
  sources: {
    user: "Agente",
    portal: "Portal de clientes",
    system: "Tarea automática",
    webhook: "Webhook",
    public: "Formulario público",
    rmm_agent: "Agente RMM",
    auth: "Inicio de sesión",
    setup: "Instalación",
    anonymous: "Sin sesión",
  },
  tasks: {
    mail_collector: "Recogida de correo",
    supervision: "Supervisión",
    "system-checkmk": "Sincronización Checkmk",
  },
  system: "Sistema",
  deletedUser: "Usuario eliminado",
  impersonatedBy: "vía {name}",
  reset: "Restablecer",
  exportCsv: "Exportar (CSV)",
  retention: "Conservación: {value}",
  forever: "ilimitada",
  days: "{n} días",
  range: "{start}–{end} de {total}",
  empty: "Ningún cambio coincide con estos filtros.",
  emptyAll: "Todavía no hay cambios registrados.",
  loadError: "No se pudo cargar el registro.",
  fieldCount: "{n} campos",
  more: "+{n}",
  historyOf: "Historial: {label}",
  clearHistory: "Volver a todo el registro",
  detailWhen: "Fecha",
  detailBy: "Por",
  detailOrigin: "Origen",
  detailCompany: "Empresa",
  detailElement: "Elemento",
  detailRequest: "Solicitud",
  detailIp: "Dirección IP",
  detailRequestId: "ID de solicitud",
  field: "Campo",
  before: "Antes",
  after: "Después",
  value: "Valor",
  createdValues: "Valores al crear",
  deletedValues: "Valores al eliminar",
  changedValues: "Campos modificados",
  noFields: "Ningún campo rellenado.",
  redacted: "Valor oculto",
  yes: "Sí",
  no: "No",
  related: "En la misma acción ({n})",
  showHistory: "Historial de este elemento",
  close: "Cerrar",
  retentionTitle: "Conservación del registro",
  retentionDescription:
    "Las entradas más antiguas se eliminan automáticamente (comprobación cada 6 horas).",
  retentionLabel: "Duración de conservación",
  retentionChoices: {
    "30": "30 días",
    "90": "3 meses",
    "180": "6 meses",
    "365": "1 año",
    "730": "2 años",
    "1825": "5 años",
    "0": "Ilimitada",
  },
  retentionStats: "{total} entradas registradas, la más antigua del {date}.",
  retentionEmpty: "Todavía no hay entradas registradas.",
  save: "Guardar",
  saved: "Duración de conservación guardada.",
};

const COPY: Record<string, AuditLogCopy> = { fr, en, de, it, es };

export function getAuditLogCopy(locale: string | null | undefined): AuditLogCopy {
  return COPY[String(locale || "fr").slice(0, 2)] ?? fr;
}

export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    values[key] === undefined ? match : String(values[key]),
  );
}
