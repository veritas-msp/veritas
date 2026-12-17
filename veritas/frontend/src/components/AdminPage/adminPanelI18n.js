import { createLocaleGetter } from "../../i18n/translate";
// Ordre pensé pour l'utilisateur : réglages globaux, équipe, clients, support,
// messagerie & notifications, supervision, données, puis plateforme technique.
// Tout ce qui touche aux e-mails (envoi SMTP, collecte, notifications) est regroupé
// dans « Messagerie & notifications ». Les clés (= routes /admin/<clé>) restent stables :
// déplacer un menu ne change pas son URL.
const ADMIN_NAV_STRUCTURE = [
  {
    id: "general",
    icon: "mdi:cog-outline",
    items: [
      { key: "general", icon: "mdi:cog-outline" },
      { key: "login-branding", icon: "mdi:palette-outline" },
      { key: "reports", icon: "mdi:file-document-outline" },
      { key: "tech-news-feeds", icon: "mdi:rss" },
    ],
  },
  {
    id: "organization",
    icon: "mdi:account-group-outline",
    items: [
      { key: "users", icon: "mdi:account-group-outline" },
      { key: "permissions", icon: "mdi:shield-key-outline" },
    ],
  },
  {
    id: "clients",
    icon: "mdi:office-building-outline",
    items: [
      { key: "clients", icon: "mdi:office-building-outline" },
      { key: "fiche-config", icon: "mdi:tune-variant" },
      { key: "client-portal", icon: "mdi:monitor-dashboard" },
    ],
  },
  {
    id: "tickets",
    icon: "mdi:ticket-outline",
    items: [
      { key: "tickets", icon: "mdi:ticket-outline" },
      { key: "service-settings", icon: "mdi:briefcase-edit-outline" },
      { key: "sla", icon: "mdi:timer-cog-outline" },
      { key: "support-credits", icon: "mdi:ticket-confirmation-outline" },
    ],
  },
  {
    id: "communication",
    icon: "mdi:email-multiple-outline",
    items: [
      { key: "smtp", icon: "mdi:email-fast-outline" },
      { key: "emails", icon: "mdi:email-edit-outline" },
      { key: "mail-collect", icon: "mdi:email-outline" },
      { key: "notifications", icon: "mdi:bell-badge-outline" },
    ],
  },
  {
    id: "supervision",
    icon: "mdi:monitor-eye",
    items: [
      { key: "rmm", icon: "mdi:laptop-account" },
      { key: "supervision-alerts", icon: "mdi:bell-cog-outline" },
      { key: "notification-sounds", icon: "mdi:bell-ring-outline" },
    ],
  },
  {
    id: "data",
    icon: "mdi:database-cog-outline",
    items: [
      { key: "integrations", icon: "mdi:link-variant" },
      { key: "injection", icon: "mdi:database-import-outline" },
      { key: "equipment-purge", icon: "mdi:delete-sweep-outline" },
    ],
  },
  {
    id: "platform",
    icon: "mdi:server-outline",
    items: [
      { key: "server", icon: "mdi:server-outline" },
      // Qui a changé quoi, et quand : toutes les créations, modifications et suppressions.
      { key: "audit-log", icon: "mdi:clipboard-text-clock-outline" },
      { key: "updates", icon: "mdi:arrow-up-bold-circle-outline" },
      // À côté de « Mise à jour » : c'est le bandeau qui prévient les utilisateurs avant.
      { key: "maintenance", icon: "mdi:bullhorn-outline" },
      { key: "license", icon: "mdi:key-variant" },
    ],
  },
];
const ADMIN_PANEL_COPY = {
  fr: {
    sections: {
      general: "Général",
      organization: "Équipe & accès",
      clients: "Clients",
      tickets: "Support & prestations",
      communication: "Messagerie & notifications",
      supervision: "Supervision",
      data: "Intégrations & données",
      platform: "Plateforme",
      account: "Compte",
    },
    items: {
      general: {
        label: "Paramètres généraux",
        description: "Langue, apparence, organisation et guide",
      },
      "login-branding": {
        label: "Page de connexion",
        description: "Logo, couleurs et textes agent / client",
      },
      reports: {
        label: "Rapports",
        description: "Modèles, identité, coordonnées, en-tête et pied de page",
      },
      "tech-news-feeds": {
        label: "Fil tech & cybersécurité",
        description: "Sources RSS du fil d'actualités de l'accueil",
      },
      users: {
        label: "Collaborateurs",
        description: "Comptes, équipes et planning",
      },
      permissions: {
        label: "Profils & droits",
        description: "Profils, accès aux pages et droits d’action",
      },
      teams: {
        label: "Équipes",
        description: "Groupes d'agents pour tickets et planning",
      },
      planning: {
        label: "Planning",
        description: "Types d'événements du calendrier",
      },
      clients: {
        label: "Fiches entreprise",
        description: "Liste et gestion des clients",
      },
      "client-portal": {
        label: "Accès portail client",
        description: "Comptes du portail self-service",
      },
      "support-credits": {
        label: "Carnets tickets",
        description: "Crédits support prépayés par client",
      },
      sla: {
        label: "SLA",
        description: "Mode de calcul, horaires, heures / semaine et activation par entreprise",
      },
      "fiche-config": {
        label: "Configuration fiche",
        description: "Options contrat et familles matériel",
      },
      "contract-modules": {
        label: "Options contrat",
        description: "Modules visibles sur la fiche",
      },
      "equipment-families": {
        label: "Familles matériel",
        description: "Types d'équipements et champs",
      },
      tickets: {
        label: "Paramètres support",
        description: "Formulaires, catégories, vues, modèles, macros et solutions",
      },
      "service-settings": {
        label: "Paramètres prestations",
        description: "Formulaires, catégories et vues des prestations",
      },
      "mail-collect": {
        label: "Collecte mail",
        description: "Boîtes mail et tri des emails entrants",
      },
      emails: {
        label: "E-mails",
        description: "Apparence, modèles et règles d'envoi des e-mails",
      },
      notifications: {
        label: "Notifications",
        description: "Connecteurs Teams / webhooks et journal d'envoi",
      },
      maintenance: {
        label: "Message de maintenance",
        description: "Bandeau affiché aux utilisateurs",
      },
      "supervision-alerts": {
        label: "Règles d'alerte",
        description: "Alertes créées par famille de périphériques (Checkmk, RMM, échéances)",
      },
      "notification-sounds": {
        label: "Sons des alertes",
        description: "Sons et animation des alertes du centre de supervision",
      },
      injection: {
        label: "Injection de données",
        description: "Import CSV en masse (entreprises, contacts, documents…)",
      },
      "equipment-purge": {
        label: "Purge équipements",
        description: "Suppression en masse multi-entreprises",
      },
      rmm: {
        label: "RMM · Agents",
        description: "Déploiement, enrôlement, scripts et consommations",
      },
      "supervision-alert-rules": {
        label: "Seuils par type de périphérique",
        description: "Critères par type de périphérique (CheckMK, RMM…)",
      },
      integrations: {
        label: "Intégrations",
        description: "Connecteurs et synchronisations",
      },
      ai: {
        label: "IA · Copilote",
        description: "Quotas, fonctionnalités et journal d'usage",
      },
      updates: {
        label: "Mise à jour",
        description: "Version installée, mises à jour et journal",
      },
      license: {
        label: "Licence Pro",
        description: "Activation et abonnement Veritas",
      },
      "audit-log": {
        label: "Journal des modifications",
        description: "Qui a créé, modifié ou supprimé quoi, et quand",
      },
      server: {
        label: "Serveur & sauvegardes",
        description: "Base de données et sauvegardes",
      },
      smtp: {
        label: "Envoi des e-mails",
        description: "Serveur SMTP, identifiants, expéditeur et e-mail de test",
      },
    },
    searchPlaceholder: "Rechercher un menu…",
    updateAvailable: "Mise à jour disponible",
    clearSearch: "Effacer la recherche",
    noResults: "Aucun menu ne correspond à « {query} ».",
    adminSubtitle: "Administration",
    accessDenied: "Accès réservé aux administrateurs.",
  },
  en: {
    sections: {
      general: "General",
      organization: "Team & access",
      clients: "Clients",
      tickets: "Support & services",
      communication: "Email & notifications",
      supervision: "Monitoring",
      data: "Integrations & data",
      platform: "Platform",
      account: "Account",
    },
    items: {
      general: {
        label: "General settings",
        description: "Language, appearance, organization and guide",
      },
      "login-branding": {
        label: "Login page",
        description: "Logo, colors, and agent / client copy",
      },
      reports: {
        label: "Reports",
        description: "Templates, branding, contact details, header and footer",
      },
      "tech-news-feeds": {
        label: "Tech & security feed",
        description: "RSS sources shown on the home page",
      },
      users: {
        label: "Staff",
        description: "Accounts, teams and planning",
      },
      permissions: {
        label: "Profiles & rights",
        description: "Profiles, page access and action rights",
      },
      teams: {
        label: "Teams",
        description: "Agent groups for tickets and scheduling",
      },
      planning: {
        label: "Scheduling",
        description: "Calendar event types",
      },
      clients: {
        label: "Company records",
        description: "Client list and management",
      },
      "client-portal": {
        label: "Client portal access",
        description: "Self-service portal accounts",
      },
      "support-credits": {
        label: "Ticket packs",
        description: "Prepaid support credits per client",
      },
      sla: {
        label: "SLA",
        description: "Calculation mode, opening hours, hours / week and per-enterprise activation",
      },
      "fiche-config": {
        label: "Record configuration",
        description: "Contract options and equipment families",
      },
      "contract-modules": {
        label: "Contract options",
        description: "Modules visible on the record",
      },
      "equipment-families": {
        label: "Equipment families",
        description: "Equipment types and fields",
      },
      tickets: {
        label: "Support settings",
        description: "Forms, categories, views, templates, macros and solutions",
      },
      "service-settings": {
        label: "Service settings",
        description: "Forms, categories and views for services",
      },
      "mail-collect": {
        label: "Mail collection",
        description: "Mailboxes and inbound email routing",
      },
      emails: {
        label: "E-mails",
        description: "Appearance, templates and sending rules",
      },
      notifications: {
        label: "Notifications",
        description: "Teams / webhook connectors and delivery log",
      },
      maintenance: {
        label: "Maintenance message",
        description: "Banner shown to users",
      },
      "supervision-alerts": {
        label: "Alert rules",
        description: "Supervision alerts raised per device family",
      },
      "notification-sounds": {
        label: "Alert sounds",
        description: "Sounds and animation of supervision centre alerts",
      },
      injection: {
        label: "Data injection",
        description: "Bulk CSV import (companies, contacts, documents…)",
      },
      "equipment-purge": {
        label: "Equipment purge",
        description: "Bulk delete across companies",
      },
      rmm: {
        label: "RMM · Agents",
        description: "Deployment, enrollment, scripts and usage",
      },
      "supervision-alert-rules": {
        label: "Alert rules",
        description: "Native alert criteria (CheckMK, RMM…)",
      },
      integrations: {
        label: "Integrations",
        description: "Connectors and synchronizations",
      },
      ai: {
        label: "AI · Copilot",
        description: "Quotas, features and usage journal",
      },
      updates: {
        label: "Updates",
        description: "Installed version, updates and log",
      },
      license: {
        label: "Pro license",
        description: "Veritas activation and subscription",
      },
      "audit-log": {
        label: "Audit log",
        description: "Who created, changed or deleted what, and when",
      },
      server: {
        label: "Server & backups",
        description: "Database and backups",
      },
      smtp: {
        label: "Outgoing email",
        description: "SMTP server, credentials, sender and test email",
      },
    },
    searchPlaceholder: "Search menu…",
    updateAvailable: "Update available",
    clearSearch: "Clear search",
    noResults: "No menu matches « {query} ».",
    adminSubtitle: "Administration",
    accessDenied: "Access restricted to administrators.",
  },
  de: {
    sections: {
      general: "Allgemein",
      organization: "Team & Zugriff",
      clients: "Kunden",
      tickets: "Support & Leistungen",
      communication: "E-Mail & Benachrichtigungen",
      supervision: "Überwachung",
      data: "Integrationen & Daten",
      platform: "Plattform",
      account: "Konto",
    },
    items: {
      general: {
        label: "Allgemeine Einstellungen",
        description: "Sprache, Darstellung, Organisation und Guide",
      },
      "login-branding": {
        label: "Anmeldeseite",
        description: "Logo, Farben und Texte Agent / Kunde",
      },
      reports: {
        label: "Berichte",
        description: "Vorlagen, Branding, Kontaktdaten, Kopf- und Fußzeile",
      },
      "tech-news-feeds": {
        label: "Tech- & Security-Feed",
        description: "RSS-Quellen auf der Startseite",
      },
      users: {
        label: "Mitarbeiter",
        description: "Konten, Teams und Planung",
      },
      permissions: {
        label: "Profile & Rechte",
        description: "Profile, Seitenzugriff und Aktionsrechte",
      },
      teams: {
        label: "Teams",
        description: "Agentengruppen für Tickets und Planung",
      },
      planning: {
        label: "Planung",
        description: "Ereignistypen im Kalender",
      },
      clients: {
        label: "Unternehmensakten",
        description: "Kundenliste und Verwaltung",
      },
      "client-portal": {
        label: "Kundenportal-Zugang",
        description: "Self-Service-Portal-Konten",
      },
      "support-credits": {
        label: "Ticket-Pakete",
        description: "Prepaid-Support-Guthaben pro Kunde",
      },
      sla: {
        label: "SLA",
        description:
          "Berechnungsmodus, Öffnungszeiten, Stunden / Woche und Aktivierung pro Unternehmen",
      },
      "fiche-config": {
        label: "Akten-Konfiguration",
        description: "Inhalt auf Kundenakten",
      },
      "contract-modules": {
        label: "Vertragsoptionen",
        description: "Auf der Akte sichtbare Module",
      },
      "equipment-families": {
        label: "Gerätefamilien",
        description: "Gerätetypen und Felder",
      },
      tickets: {
        label: "Support-Einstellungen",
        description: "Formulare, Kategorien, Ansichten, Vorlagen, Makros und Lösungen",
      },
      "service-settings": {
        label: "Service-Einstellungen",
        description: "Formulare, Kategorien und Ansichten für Leistungen",
      },
      "mail-collect": {
        label: "Mail-Sammlung",
        description: "Postfächer und eingehende E-Mails",
      },
      "notifications-inapp": {
        label: "In-App-Benachrichtigungen",
        description: "Sidebar-Glocke und Alerts bei zugewiesenen Tickets",
      },
      emails: {
        label: "E-Mails",
        description: "Erscheinungsbild, Vorlagen und Versandregeln",
      },
      notifications: {
        label: "Benachrichtigungen",
        description: "Teams-/Webhook-Connectoren und Versandprotokoll",
      },
      maintenance: {
        label: "Wartungsnachricht",
        description: "Banner für Benutzer",
      },
      "supervision-alerts": {
        label: "Alarmregeln",
        description: "Überwachungsalarme je Gerätefamilie",
      },
      "notification-sounds": {
        label: "Alarmtöne",
        description: "Töne der Überwachungszentrale (neuer Alarm, gelöst…)",
      },
      injection: {
        label: "Datenimport",
        description: "Massen-CSV-Import (Unternehmen, Kontakte, Dokumente…)",
      },
      "equipment-purge": {
        label: "Gerätebereinigung",
        description: "Massenlöschung über mehrere Unternehmen",
      },
      rmm: {
        label: "RMM · Agenten",
        description: "Überwachte Endpunkte und Enrollment",
      },
      "supervision-alert-rules": {
        label: "Alarmregeln",
        description: "Kriterien für native Alarme (CheckMK, RMM…)",
      },
      integrations: {
        label: "Integrationen",
        description: "Connectoren und Synchronisationen",
      },
      ai: {
        label: "KI · Copilot",
        description: "Kontingente, Funktionen und Nutzungsprotokoll",
      },
      updates: {
        label: "Aktualisierung",
        description: "Installierte Version, Updates und Protokoll",
      },
      license: {
        label: "Pro-Lizenz",
        description: "Veritas-Aktivierung und Abonnement",
      },
      "audit-log": {
        label: "Änderungsprotokoll",
        description: "Wer wann was erstellt, geändert oder gelöscht hat",
      },
      server: {
        label: "Server & Sicherungen",
        description: "Datenbank und Sicherungen",
      },
      smtp: {
        label: "E-Mail-Versand",
        description: "SMTP-Server, Zugangsdaten, Absender und Test-E-Mail",
      },
    },
    searchPlaceholder: "Menü suchen…",
    updateAvailable: "Update verfügbar",
    clearSearch: "Suche löschen",
    noResults: "Kein Menü entspricht « {query} ».",
    adminSubtitle: "Administration",
    accessDenied: "Zugang nur für Administratoren.",
  },
  it: {
    sections: {
      general: "Generale",
      organization: "Team e accessi",
      clients: "Clienti",
      tickets: "Supporto e servizi",
      communication: "Email e notifiche",
      supervision: "Supervisione",
      data: "Integrazioni e dati",
      platform: "Piattaforma",
      account: "Account",
    },
    items: {
      general: {
        label: "Impostazioni generali",
        description: "Lingua, aspetto, organizzazione e guida",
      },
      "login-branding": {
        label: "Pagina di accesso",
        description: "Logo, colori e testi agente / cliente",
      },
      reports: {
        label: "Rapporti",
        description: "Modelli, identità, recapiti, intestazione e piè di pagina",
      },
      "tech-news-feeds": {
        label: "Feed tech e sicurezza",
        description: "Fonti RSS mostrate in home",
      },
      users: {
        label: "Collaboratori",
        description: "Account, team e pianificazione",
      },
      permissions: {
        label: "Profili e diritti",
        description: "Profili, accesso alle pagine e diritti di azione",
      },
      teams: {
        label: "Team",
        description: "Gruppi di agenti per ticket e pianificazione",
      },
      planning: {
        label: "Planning",
        description: "Tipi di evento del calendario",
      },
      clients: {
        label: "Schede azienda",
        description: "Elenco e gestione clienti",
      },
      "client-portal": {
        label: "Accesso portale clienti",
        description: "Account del portale self-service",
      },
      "support-credits": {
        label: "Carnet ticket",
        description: "Crediti supporto prepagati per cliente",
      },
      sla: {
        label: "SLA",
        description: "Modalità di calcolo, orari, ore / settimana e attivazione per azienda",
      },
      "fiche-config": {
        label: "Configurazione scheda",
        description: "Opzioni contratto e famiglie attrezzature",
      },
      "contract-modules": {
        label: "Opzioni contratto",
        description: "Moduli visibili sulla scheda",
      },
      "equipment-families": {
        label: "Famiglie hardware",
        description: "Tipi di equipaggiamento e campi",
      },
      tickets: {
        label: "Impostazioni supporto",
        description: "Moduli, categorie, viste, modelli, macro e soluzioni",
      },
      "service-settings": {
        label: "Impostazioni servizi",
        description: "Moduli, categorie e viste dei servizi",
      },
      "mail-collect": {
        label: "Raccolta mail",
        description: "Caselle e smistamento email in entrata",
      },
      "notifications-inapp": {
        label: "Notifiche in-app",
        description: "Campanella sidebar e alert sui ticket assegnati",
      },
      emails: {
        label: "E-mail",
        description: "Aspetto, modelli e regole di invio",
      },
      notifications: {
        label: "Notifiche",
        description: "Connettori Teams / webhook e registro invii",
      },
      maintenance: {
        label: "Messaggio di manutenzione",
        description: "Banner mostrato agli utenti",
      },
      "supervision-alerts": {
        label: "Regole di allarme",
        description: "Allarmi di monitoraggio per famiglia di dispositivi",
      },
      "notification-sounds": {
        label: "Suoni degli avvisi",
        description: "Suoni del centro di supervisione (nuovo avviso, risolto…)",
      },
      injection: {
        label: "Iniezione dati",
        description: "Import CSV di massa (aziende, contatti, documenti…)",
      },
      "equipment-purge": {
        label: "Pulizia apparecchiature",
        description: "Eliminazione di massa multi-azienda",
      },
      rmm: {
        label: "RMM · Agenti",
        description: "Postazioni supervisionate e enrollment",
      },
      "supervision-alert-rules": {
        label: "Regole avvisi",
        description: "Criteri avvisi nativi (CheckMK, RMM…)",
      },
      integrations: {
        label: "Integrazioni",
        description: "Connettori e sincronizzazioni",
      },
      ai: {
        label: "IA · Copilota",
        description: "Quote, funzionalità e diario d'uso",
      },
      updates: {
        label: "Aggiornamenti",
        description: "Versione installata, aggiornamenti e registro",
      },
      license: {
        label: "Licenza Pro",
        description: "Attivazione e abbonamento Veritas",
      },
      "audit-log": {
        label: "Registro delle modifiche",
        description: "Chi ha creato, modificato o eliminato cosa, e quando",
      },
      server: {
        label: "Server e backup",
        description: "Database e backup",
      },
      smtp: {
        label: "Invio email",
        description: "Server SMTP, credenziali, mittente ed email di prova",
      },
    },
    searchPlaceholder: "Cerca un menu…",
    updateAvailable: "Aggiornamento disponibile",
    clearSearch: "Cancella ricerca",
    noResults: "Nessun menu corrisponde a « {query} ».",
    adminSubtitle: "Amministrazione",
    accessDenied: "Accesso riservato agli amministratori.",
  },
  es: {
    sections: {
      general: "General",
      organization: "Equipo y accesos",
      clients: "Clientes",
      tickets: "Soporte y servicios",
      communication: "Correo y notificaciones",
      supervision: "Supervisión",
      data: "Integraciones y datos",
      platform: "Plataforma",
      account: "Cuenta",
    },
    items: {
      general: {
        label: "Ajustes generales",
        description: "Idioma, apariencia, organización y guía",
      },
      "login-branding": {
        label: "Página de inicio de sesión",
        description: "Logo, colores y textos agente / cliente",
      },
      reports: {
        label: "Informes",
        description: "Plantillas, identidad, datos de contacto, encabezado y pie",
      },
      "tech-news-feeds": {
        label: "Feed tech y ciberseguridad",
        description: "Fuentes RSS en la página de inicio",
      },
      users: {
        label: "Colaboradores",
        description: "Cuentas, equipos y planificación",
      },
      permissions: {
        label: "Perfiles y derechos",
        description: "Perfiles, acceso a páginas y derechos de acción",
      },
      teams: {
        label: "Equipos",
        description: "Grupos de agentes para tickets y planificación",
      },
      planning: {
        label: "Planning",
        description: "Tipos de evento del calendario",
      },
      clients: {
        label: "Fichas de empresa",
        description: "Lista y gestión de clientes",
      },
      "client-portal": {
        label: "Acceso portal cliente",
        description: "Cuentas del portal self-service",
      },
      "support-credits": {
        label: "Carnets de tickets",
        description: "Créditos de soporte prepagados por cliente",
      },
      sla: {
        label: "SLA",
        description: "Modo de cálculo, horarios, horas / semana y activación por empresa",
      },
      "fiche-config": {
        label: "Configuración de ficha",
        description: "Contenido mostrado en las fichas cliente",
      },
      "contract-modules": {
        label: "Opciones de contrato",
        description: "Módulos visibles en la ficha",
      },
      "equipment-families": {
        label: "Familias de hardware",
        description: "Tipos de equipos y campos",
      },
      tickets: {
        label: "Ajustes de soporte",
        description: "Formularios, categorías, vistas, plantillas, macros y soluciones",
      },
      "service-settings": {
        label: "Ajustes de servicios",
        description: "Formularios, categorías y vistas de servicios",
      },
      "mail-collect": {
        label: "Recogida de correo",
        description: "Buzones y clasificación de emails entrantes",
      },
      "notifications-inapp": {
        label: "Notificaciones in-app",
        description: "Campana sidebar y alertas en tickets asignados",
      },
      emails: {
        label: "Correos",
        description: "Apariencia, plantillas y reglas de envío",
      },
      notifications: {
        label: "Notificaciones",
        description: "Conectores Teams / webhooks y registro de envíos",
      },
      maintenance: {
        label: "Mensaje de mantenimiento",
        description: "Banner mostrado a los usuarios",
      },
      "supervision-alerts": {
        label: "Reglas de alerta",
        description: "Alertas de supervisión por familia de dispositivos",
      },
      "notification-sounds": {
        label: "Sonidos de alertas",
        description: "Sonidos del centro de supervisión (nueva alerta, resuelta…)",
      },
      injection: {
        label: "Inyección de datos",
        description: "Importación CSV masiva (empresas, contactos, documentos…)",
      },
      "equipment-purge": {
        label: "Purga de equipos",
        description: "Eliminación masiva multi-empresa",
      },
      rmm: {
        label: "RMM · Agentes",
        description: "Equipos supervisados y enrolamiento",
      },
      "supervision-alert-rules": {
        label: "Reglas de alerta",
        description: "Criterios de alertas nativas (CheckMK, RMM…)",
      },
      integrations: {
        label: "Integraciones",
        description: "Conectores y sincronizaciones",
      },
      ai: {
        label: "IA · Copiloto",
        description: "Cuotas, funciones y diario de uso",
      },
      updates: {
        label: "Actualizaciones",
        description: "Versión instalada, actualizaciones y registro",
      },
      license: {
        label: "Licencia Pro",
        description: "Activación y suscripción Veritas",
      },
      "audit-log": {
        label: "Registro de cambios",
        description: "Quién creó, modificó o eliminó qué, y cuándo",
      },
      server: {
        label: "Servidor y copias",
        description: "Base de datos y copias de seguridad",
      },
      smtp: {
        label: "Envío de correos",
        description: "Servidor SMTP, credenciales, remitente y correo de prueba",
      },
    },
    searchPlaceholder: "Buscar un menú…",
    updateAvailable: "Actualización disponible",
    clearSearch: "Borrar búsqueda",
    noResults: "Ningún menú coincide con « {query} ».",
    adminSubtitle: "Administración",
    accessDenied: "Acceso reservado a administradores.",
  },
};
export const getAdminPanelCopy = createLocaleGetter(ADMIN_PANEL_COPY);
function localizeNavItem(item, copy) {
  const meta = copy.items[item.key] || {
    label: item.key,
    description: "",
  };
  const localized = {
    ...item,
    label: meta.label,
    description: meta.description,
  };
  if (item.children) {
    localized.children = item.children.map((child) => localizeNavItem(child, copy));
  }
  return localized;
}
export function buildAdminNavSections(locale) {
  const copy = getAdminPanelCopy(locale);
  return ADMIN_NAV_STRUCTURE.map((section) => ({
    id: section.id,
    title: copy.sections[section.id],
    icon: section.icon || null,
    items: section.items.map((item) => localizeNavItem(item, copy)),
  }));
}
export function findParentGroupKey(tabKey) {
  for (const section of ADMIN_NAV_STRUCTURE) {
    for (const item of section.items) {
      if (item.children?.some((child) => child.key === tabKey)) {
        return item.key;
      }
    }
  }
  return null;
}
export function flattenNavItems(items) {
  return items.flatMap((item) => (item.children ? item.children : [item]));
}
