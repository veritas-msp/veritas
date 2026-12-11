import { createLocaleGetter, interpolate } from "../../i18n/translate";
import { COLLECTOR_FORM_SECTIONS, COLLECTOR_PROVIDER_PRESETS } from "./collectorConstants";
import { INGESTION_RULE_FORM_SECTIONS, RULE_ACTION_OPTIONS } from "./ingestionRuleConstants";
import {
  MAIL_CRITERION_FIELD_OPTIONS,
  MAIL_CRITERION_OPERATOR_OPTIONS,
  normalizeExclusionFilterRoot,
  normalizeIngestionAction,
} from "../../utils/mailIngestionRules";
import {
  ORPHAN_REPLY_BEHAVIOR_OPTIONS,
  UNMATCHED_BEHAVIOR_OPTIONS,
} from "../../utils/mailCollectSettingsConstants";
const ADMIN_MAIL_COLLECT_COPY = {
  fr: {
    tabs: {
      collectors: "Collecteurs",
      "email-ingestion": "Règles de collecte",
      "mail-collect-options": "Paramètres",
    },
    common: {
      loading: "Chargement de la collecte mail…",
      loadingShort: "Chargement…",
      saving: "Enregistrement…",
      save: "Enregistrer",
      close: "Fermer",
      cancel: "Annuler",
      active: "Actif",
      inactive: "Inactif",
      minSuffix: "min",
      collectorFallback: "Collecteur",
      ruleFallback: "Règle",
      ruleUntitled: "Règle sans nom",
      newRuleName: "Nouvelle règle",
      proSuffix: " (Pro)",
      browseFolders: "Parcourir les dossiers",
      comingSoon: "Bientôt",
      notAvailable: "Non disponible",
      test: "Tester",
      addRule: "Ajouter une règle",
      yes: "Oui",
      no: "Non",
      value: "Valeur",
      field: "Champ",
      operator: "Opérateur",
      group: "Groupe",
      rule: "Règle",
      and: "ET",
      or: "OU",
      proOnly: "Pro",
    },
    collectors: {
      title: "Boîtes mail à collecter",
      description:
        "Connexions IMAP/POP3, fréquence de récupération et journaux d'absorption des emails entrants.",
      addBtn: "Ajouter une adresse mail",
      empty: "Aucune adresse mail configurée",
      columns: {
        name: "NOM",
        server: "SERVEUR",
        protocol: "PROTOCOLE",
        folder: "DOSSIER",
        interval: "RÉGULARITÉ",
        active: "ACTIF",
        collected: "COLLECTÉS",
        validated: "VALIDÉS",
        ignored: "IGNORÉS",
        logs: "LOGS",
        actions: "ACTIONS",
      },
      actions: {
        forceFetch: "Forcer la récupération",
        viewLogs: "Voir les logs",
        edit: "Modifier le collecteur",
        delete: "Supprimer le collecteur",
      },
    },
    rules: {
      title: "Tri des emails entrants",
      description:
        "Règles évaluées dans l'ordre pour créer un ticket, ignorer un message ou y répondre automatiquement.",
      testBtn: "Tester",
      addBtn: "Ajouter une règle",
      empty: "Aucune règle de collecte pour le moment.",
      clickToEdit: "Cliquer pour modifier la règle",
      moveUp: "Monter la règle",
      moveDown: "Descendre la règle",
      delete: "Supprimer la règle",
      columns: {
        order: "ORDRE",
        name: "NOM",
        collector: "COLLECTEUR",
        criteria: "CRITÈRES",
        action: "ACTION",
        active: "ACTIF",
        delete: "SUPPR.",
      },
    },
    options: {
      loading: "Chargement des paramètres…",
      cardTitle: "Paramètres de collecte",
      cardDescription:
        "Ces options s'appliquent à tous les collecteurs. Les règles décident quels emails sont acceptés ; ces paramètres définissent le comportement ensuite.",
      groups: {
        thread: {
          title: "Réponses & doublons",
          description: "Comment traiter les réponses clients et les messages déjà vus",
        },
        filing: {
          title: "Classement des mails",
          description: "Déplacement vers les dossiers Acceptés / Refusés du collecteur",
        },
        unmatched: {
          title: "Sans règle correspondante",
          description: "Comportement si aucun critère de règle ne matche",
        },
        logs: {
          title: "Journal",
          description: "Rétention des logs affichés sur chaque collecteur",
        },
      },
      replyByEmail: {
        label: "Envoyer les réponses des agents par e-mail",
        hint: "Sur un ticket arrivé par e-mail, chaque réponse publique part chez le demandeur, dans le même fil. Sa réponse revient dans le ticket.",
      },
      threadReplies: {
        label: "Rattacher les réponses au ticket existant",
        hint: "Si un client répond à un mail de ticket, Veritas ajoute un commentaire au ticket au lieu d'en créer un nouveau.",
      },
      deduplicate: {
        label: "Ignorer les emails déjà traités",
        hint: "Chaque Message-ID n'est traité qu'une fois (rescans, renvois).",
      },
      orphanReply: {
        label: "Réponse sans ticket lié",
        hintFallback:
          "Quand le mail ressemble à une réponse mais qu'aucun ticket Veritas n'est trouvé.",
        ariaLabel: "Comportement si la réponse ne correspond à aucun ticket",
      },
      moveOnSuccess: {
        label: "Déplacer les mails acceptés",
        hint: "Après ticket créé, commentaire rattaché ou règle « ignorer » → dossier Mails acceptés.",
      },
      moveOnReject: {
        label: "Déplacer les mails refusés",
        hint: "Échecs, réponses orphelines refusées, etc. → dossier Mails refusés.",
      },
      markSeen: {
        label: "Marquer comme lu après traitement",
        hint: "Utile si les dossiers de classement ne sont pas configurés, ou en secours.",
      },
      unmatched: {
        label: "Email sans règle",
        hintFallback: "Par défaut le mail reste en boîte jusqu'à qu'une règle le prenne.",
        ariaLabel: "Comportement si aucune règle ne correspond",
      },
      maxLogEntries: {
        label: "Événements max. par collecteur",
        hint: "Au-delà, les plus anciens logs sont effacés.",
        ariaLabel: "Nombre maximal d'événements de journal par collecteur",
      },
      footerHint:
        "Rappel : sans règle de collecte active, aucun ticket n'est créé. Configurez aussi les dossiers Acceptés / Refusés sur chaque collecteur.",
    },
    orphanReply: {
      refuse: {
        label: "Refuser",
        subtitle: "Classer dans Mails refusés",
      },
      ignore: {
        label: "Laisser",
        subtitle: "Rester dans la boîte de réception",
      },
      create_ticket: {
        label: "Créer un ticket",
        subtitle: "Nouveau ticket même sans fil trouvé",
      },
    },
    unmatchedMail: {
      leave: {
        label: "Laisser",
        subtitle: "Rester en boîte pour le prochain passage",
      },
      mark_seen: {
        label: "Marquer lu",
        subtitle: "Rester en boîte, marqué comme lu",
      },
      refuse: {
        label: "Refuser",
        subtitle: "Déplacer vers Mails refusés",
      },
    },
    toast: {
      loadError: "Impossible de charger la configuration de collecte mail",
      saveError: "Erreur lors de l'enregistrement",
      saveSuccess: "Paramètres de collecte mail enregistrés",
      ruleSaveError: "Erreur lors de la sauvegarde des règles de collecte",
      ruleDeleteError: "Erreur lors de la suppression de la règle",
      ruleTestError: "Erreur lors du test de règles.",
      ruleAdded: "Règle de collecte ajoutée",
      ruleUpdated: "Règle de collecte mise à jour",
      ruleDeleted: "Règle de collecte supprimée",
      imapTestSuccess: "Connexion IMAP réussie.",
      imapTestError: "Erreur lors du test de connexion.",
      imapConnectionFailed: "Connexion IMAP impossible.",
      forceFetchSuccess: "Récupération forcée : {attached} rattaché(s), {ignored} ignoré(s)",
      forceFetchError: "Erreur pendant la récupération forcée.",
      forceFetchFailed: "Récupération forcée impossible.",
      foldersError: "Erreur lors du chargement des dossiers.",
      foldersFailed: "Impossible de récupérer les dossiers.",
      emailRequired: "L'adresse e-mail est requise",
      serverRequired: "Le serveur IMAP est requis",
      passwordRequired: "Le mot de passe est requis",
      passwordRequiredOnLoginChange: "Ré-entrez le mot de passe : l'identifiant IMAP a changé",
      collectorSaveError: "Erreur lors de la sauvegarde du collecteur",
      collectorAdded: "Adresse mail ajoutée",
      collectorUpdated: "Boîte mail mise à jour",
      collectorDeleted: "Boîte mail supprimée",
      collectorDeleteError: "Erreur lors de la suppression de la boîte mail",
      proActionError: "L'action prestations/services est réservée à Veritas Pro.",
      rulesTestFailed: "Test des règles impossible.",
    },
    collectorForm: {
      sources: {
        mailboxLabel: "Adresse de la boîte",
        mailboxPlaceholder: "support@votre-domaine.fr",
        mailboxHint:
          "La boîte que les clients écrivent. Les réponses des agents repartent avec cette adresse en réponse.",
        tenantIdLabel: "ID de l'annuaire (tenant)",
        clientIdLabel: "ID d'application (client)",
        clientSecretLabel: "Secret client",
        m365Help:
          "Dans Entra ID : Inscriptions d'applications › Nouvelle inscription, puis API autorisées › Microsoft Graph › Autorisations d'application › Mail.ReadWrite, et « Accorder le consentement administrateur ». Créez un secret dans Certificats et secrets.",
        googleAuthLabel: "Connexion",
        googleAuthServiceAccount: "Compte de service (Workspace)",
        googleAuthOauth: "OAuth (Gmail personnel)",
        serviceAccountLabel: "Clé JSON du compte de service",
        serviceAccountPlaceholder:
          "Collez le contenu du fichier .json téléchargé depuis Google Cloud",
        gmailHelp:
          "Google Cloud : activez l'API Gmail, créez un compte de service et sa clé JSON. Console d'administration Workspace › Sécurité › Contrôle des API › Délégation au niveau du domaine : autorisez son ID client pour https://www.googleapis.com/auth/gmail.modify.",
        refreshTokenLabel: "Jeton de rafraîchissement (refresh token)",
        oauthClientIdLabel: "ID client OAuth",
        oauthClientSecretLabel: "Secret client OAuth",
        folderHintGmail: "Libellé Gmail (INBOX pour la boîte de réception).",
        urlTitle: "URL de réception",
        urlPending: "L'URL secrète est créée à l'enregistrement du collecteur.",
        urlHint: "Gardez-la secrète : toute personne qui la connaît peut créer des tickets.",
        copyUrl: "Copier",
        urlCopied: "URL copiée",
        webhookHelp:
          "Envoyez un POST JSON à cette URL. Champs : email (obligatoire), name, title, description, externalId ; threadId et ticketNumber pour compléter une demande existante ; fields pour des champs libres ; attachments [{ filename, contentType, contentBase64 }].",
        inboundHelp:
          "Mailgun : Routes › Forward vers cette URL. SendGrid : Inbound Parse (cochez « POST the raw, full MIME message »). Postmark : Inbound webhook. Brevo : Inbound parsing. Les pièces jointes Brevo ne sont pas récupérées.",
        replyAddressLabel: "Adresse de réponse",
        replyAddressPlaceholder: "support@votre-domaine.fr",
        replyAddressHint:
          "Adresse que le client voit en répondant aux e-mails des agents. Elle doit arriver dans un collecteur pour que la réponse revienne au ticket.",
        defaultActionLabel: "Créer un ticket même sans règle",
        defaultActionHint:
          "Sans règle d'ingestion correspondante, le message crée un ticket support au lieu d'être laissé de côté.",
      },
      eyebrow: "Collecte mail",
      createTitle: "Ajouter une adresse mail",
      editTitle: "Modifier {name}",
      editTitleFallback: "Modifier la boîte mail",
      createSubtitle:
        "Choisissez la messagerie, saisissez l’adresse et le mot de passe. C’est tout.",
      editSubtitle: "Modifiez la connexion ou les options de collecte.",
      sectionsAria: "Formulaire boîte mail",
      providerTitle: "Messagerie",
      providerDesc: "Sélectionnez votre fournisseur pour préremplir le serveur.",
      accountTitle: "Compte",
      connectionDefaultTitle: "Connexion",
      connectionDefaultDesc: "Renseignez l’adresse et le mot de passe de la boîte.",
      emailLabel: "Adresse e-mail",
      emailPlaceholder: "support@entreprise.fr",
      emailHint:
        "Adresse complète de la boîte à collecter (ex. support@entreprise.fr). Pour un IMAP maison, l’identifiant serveur peut aussi être un login court.",
      passwordLabel: "Mot de passe",
      passwordPlaceholder: "••••••••",
      passwordHint: "Mot de passe de la boîte, ou mot de passe d’application (Gmail, Microsoft…).",
      passwordKeepPlaceholder: "Laisser vide pour conserver",
      passwordKeepHint: "Laissez vide pour garder le mot de passe déjà enregistré.",
      identityTitle: "Boîte scannée",
      identityMissingLogin: "(adresse manquante)",
      identityMissingServer: "(serveur manquant)",
      serverLabel: "Serveur IMAP",
      serverPlaceholder: "imap.entreprise.fr",
      serverPresetHint: "Serveur défini automatiquement selon la messagerie choisie.",
      securityLabel: "Sécurité",
      securityHint: "TLS = STARTTLS (port 143). SSL = TLS immédiat (port 993).",
      connectionStringLabel: "Chaîne de connexion",
      connectionStringHint: "Générée automatiquement.",
      nameLabel: "Nom affiché",
      namePlaceholder: "Ex. Support client",
      advancedToggle: "Options avancées",
      portLabel: "Port IMAP",
      portPlaceholder: "993",
      certLabel: "Certificat serveur",
      testingConnection: "Test en cours…",
      testConnection: "Tester la connexion",
      peekMailbox: "Voir les mails",
      peekingMailbox: "Chargement des mails…",
      ingestionDescBefore: "Les critères d'acceptation se configurent dans l'onglet ",
      ingestionDescTab: "Règles de collecte",
      ingestionDescAfter: ".",
      statusLabel: "Collecteur actif",
      statusHint: "Désactivez pour suspendre la collecte sans supprimer la configuration.",
      scanFolderTitle: "Dossier à scanner",
      inboxLabel: "Dossier scanné",
      inboxPlaceholder: "INBOX",
      moveFolderTitle: "Classement après traitement",
      moveFolderHint: "Optionnel. Les dossiers doivent déjà exister dans la boîte.",
      acceptedLabel: "Mails acceptés",
      acceptedPlaceholder: "INBOX/Traités",
      refusedLabel: "Mails refusés",
      refusedPlaceholder: "INBOX/Refusés",
      behaviorTitle: "Comportement",
      autoIngestLabel: "Collecte automatique",
      unreadOnlyLabel: "Non lus uniquement",
      unreadOnlyHint: "Activé = ignore les messages déjà lus.",
      intervalLabel: "Fréquence de vérification",
      intervalHintOne: "Toutes les {minutes} minute",
      intervalHintMany: "Toutes les {minutes} minutes",
      createBtn: "Ajouter l’adresse",
      footerHint: "Les dossiers et la fréquence se règlent dans les options avancées.",
      nextBtn: "Continuer",
      backBtn: "Retour",
      stepOf: "Étape {current} sur {total}",
      moreProviders: "Autres messageries",
      hideProviders: "Masquer les autres",
      logConnectionSuccess: "Test de connexion réussi.",
      logConnectionFailed: "Test de connexion échoué : {error}",
      logFoldersSuccess: "Liste des dossiers récupérée depuis la boîte mail.",
      logFoldersFailed: "Récupération des dossiers échouée : {error}",
      unknownError: "erreur inconnue",
    },
    collectorLogs: {
      eyebrow: "Journal d'activité",
      title: "Logs · {name}",
      subtitle: "Historique des connexions, récupérations et erreurs pour ce collecteur.",
      entryOne: "entrée",
      entryMany: "entrées",
      errorOne: "erreur",
      errorMany: "erreurs",
      emptyTitle: "Aucun log enregistré",
      emptyDesc:
        "Les événements apparaîtront ici après les tests de connexion, les récupérations forcées ou les cycles automatiques.",
      footerRecent: "Du plus récent au plus ancien",
      footerNone: "Aucune activité récente",
      levels: {
        success: "OK",
        error: "Err.",
        warning: "Alerte",
        info: "Info",
      },
    },
    collectorFolders: {
      eyebrow: "Boîte distante",
      title: "Sélectionner un dossier",
      subtitle: "Parcourez les dossiers disponibles sur le serveur mail connecté.",
      loading: "Chargement des dossiers…",
      empty: "Aucun dossier trouvé. Vérifiez la connexion et les identifiants du collecteur.",
    },
    collectorPeek: {
      eyebrow: "Aperçu boîte",
      title: "Mails du dossier",
      subtitle: "Vérifiez le contenu réel du dossier IMAP.",
      folderLabel: "Dossier",
      unreadOnlyLabel: "Non lus uniquement",
      reload: "Actualiser",
      folderMeta: "Dossier {folder}",
      countMeta: "{shown} affiché(s) · {total} dans le dossier · {unseen} non lu(s)",
      loading: "Chargement des mails…",
      empty: "Aucun message dans ce dossier avec ces filtres.",
      seen: "Lu",
      unseen: "Non lu",
      footerHint: "Lecture seule — aucun mail n’est modifié.",
      loadError: "Impossible de lire les mails de la boîte.",
    },
    ingestionRuleForm: {
      eyebrow: "Règles de collecte",
      createTitle: "Nouvelle règle de collecte",
      editTitle: "Modifier {name}",
      editTitleFallback: "Modifier la règle",
      createSubtitle:
        "Sans règle active, aucun email n'est traité. Définissez quand et comment agir.",
      editSubtitle: "Ajustez l'action exécutée lorsque les critères correspondent.",
      sectionsAria: "Sections de la règle",
      statusLabel: "Règle active",
      statusHint:
        "Seules les règles actives peuvent déclencher une action sur les emails collectés.",
      collectorLabel: "Collecteur concerné",
      collectorAll: "Tous les collecteurs",
      collectorHint: "Sans règle correspondante, les emails restent dans la boîte sans action.",
      nameLabel: "Nom de la règle",
      namePlaceholder: "Ex. Support général / Prestations clients",
      actionLabel: "Action si correspondance",
      proActionHint: "Réservé à Veritas Pro · ticket prestations / services.",
      criteriaHintBefore:
        "Enchaînez règles et groupes avec ET / OU. Sans aucun critère, la règle s'applique à ",
      criteriaHintBold: "tous les emails",
      criteriaHintAfter: ". Les règles sont évaluées dans l'ordre du tableau admin.",
      criteriaEmpty: "Aucun critère · tous les emails déclencheront cette action.",
      addCriterion: "Ajouter un critère",
      groupElements: "{count} élément(s)",
      groupHint: "Les règles de ce groupe sont évaluées ensemble, comme entre parenthèses.",
      addRuleInGroup: "Règle dans le groupe",
      addSubgroup: "Sous-groupe",
      selectNodeHint: "Sélectionnez une règle ou un groupe dans la liste.",
      addRuleBtn: "Ajouter une règle",
      addGroupBtn: "Ajouter un groupe",
      footerAllEmails: "Critères : tous les emails",
      footerCriteriaOne: "1 critère",
      footerCriteriaMany: "{count} critères",
      createBtn: "Créer la règle",
    },
    ingestionRuleTest: {
      eyebrow: "Simulation",
      title: "Tester les règles de collecte",
      subtitle: "Saisissez un email fictif pour voir quelle règle serait appliquée en premier.",
      collectorLabel: "Simuler pour le collecteur",
      collectorAll: "Tous les collecteurs (règles globales uniquement)",
      fromLabel: "Email expéditeur",
      fromPlaceholder: "contact@client.fr",
      fromNameLabel: "Nom expéditeur",
      fromNamePlaceholder: "Nom visible de l'expéditeur",
      subjectLabel: "Objet du mail",
      subjectPlaceholder: "Objet du mail de test",
      bodyLabel: "Contenu du mail",
      bodyPlaceholder: "Corps du mail de test",
      matchTitle: "Règle appliquée : {name}",
      noMatchTitle: "Aucune règle ne correspond",
      matchSub: "{count} règle(s) validée(s) sur l'échantillon testé.",
      noMatchSub: "Aucune règle active ne valide cet email de test.",
      footerResult: "Résultat basé sur les règles actuellement enregistrées",
      footerNoTest: "Aucun test lancé",
      testing: "Test en cours…",
      runTest: "Lancer le test",
    },
    providers: {
      "m365-graph": {
        label: "Microsoft 365",
        hint: "Recommandé · API Microsoft Graph",
        connectionTitle: "Microsoft 365",
        connectionDescription:
          "Lit la boîte par l'API Microsoft Graph, sans mot de passe ni IMAP : une application Entra ID avec la permission Mail.ReadWrite (application) suffit.",
      },
      "gmail-api": {
        label: "Gmail / Google Workspace",
        hint: "API Gmail",
        connectionTitle: "Gmail / Google Workspace",
        connectionDescription:
          "Lit la boîte par l'API Gmail : compte de service avec délégation au domaine (Workspace) ou jeton OAuth (Gmail perso).",
      },
      webhook: {
        label: "Webhook / API",
        hint: "Formulaires, chatbot, supervision",
        connectionTitle: "Webhook / API",
        connectionDescription:
          "Vos outils envoient un JSON à une URL secrète : chaque envoi crée un ticket ou complète celui de la conversation.",
      },
      "inbound-email": {
        label: "E-mail entrant poussé",
        hint: "Mailgun, SendGrid, Postmark, Brevo",
        connectionTitle: "E-mail entrant poussé",
        connectionDescription:
          "Votre fournisseur d'e-mail pousse chaque message reçu vers une URL secrète : pas de boîte à relever.",
      },
      "imap-pop3": {
        label: "IMAP / POP3",
        hint: "Configuration manuelle",
        connectionTitle: "Connexion IMAP manuelle",
        connectionDescription: "Identifiant IMAP (ex. helpdesk), mot de passe et serveur.",
      },
      gmail: {
        label: "Gmail",
        hint: "Compte Google",
        connectionTitle: "Connexion Gmail",
        connectionDescription: "Connexion au compte Google via IMAP.",
        comingSoon: "Bientôt",
      },
      "outlook-com": {
        label: "Outlook.com",
        hint: "Boîte Microsoft",
        connectionTitle: "Connexion Outlook.com",
        connectionDescription: "Connexion à la boîte Microsoft personnelle.",
        comingSoon: "Bientôt",
      },
      o365: {
        label: "Microsoft 365",
        hint: "Tenant Office 365",
        connectionTitle: "Connexion Microsoft 365",
        connectionDescription: "Connexion au tenant Office 365.",
        comingSoon: "Bientôt",
      },
      ovh: {
        label: "OVH",
        hint: "Mail OVH / MX Plan",
        connectionTitle: "Connexion OVH",
        connectionDescription: "Connexion à la messagerie OVH / MX Plan.",
        comingSoon: "Bientôt",
      },
      exchange: {
        label: "Exchange",
        hint: "Serveur Exchange",
        connectionTitle: "Connexion Exchange",
        connectionDescription: "Connexion au serveur Microsoft Exchange.",
        comingSoon: "Bientôt",
      },
      yahoo: {
        label: "Yahoo Mail",
        hint: "Compte Yahoo",
        connectionTitle: "Connexion Yahoo Mail",
        connectionDescription: "Connexion au compte Yahoo.",
        comingSoon: "Bientôt",
      },
      icloud: {
        label: "iCloud Mail",
        hint: "Compte Apple",
        connectionTitle: "Connexion iCloud Mail",
        connectionDescription: "Connexion au compte Apple iCloud.",
        comingSoon: "Bientôt",
      },
      zoho: {
        label: "Zoho Mail",
        hint: "Compte Zoho",
        connectionTitle: "Connexion Zoho Mail",
        connectionDescription: "Connexion au compte Zoho Mail.",
        comingSoon: "Bientôt",
      },
      "proton-mail": {
        label: "Proton Mail",
        hint: "Via Proton Bridge",
        connectionTitle: "Connexion Proton Mail",
        connectionDescription: "Connexion via Proton Bridge (IMAP local).",
        comingSoon: "Bientôt",
      },
    },
    collectorFormSections: {
      provider: {
        label: "Type de boîte",
        description: "Choisissez votre messagerie",
      },
      connection: {
        label: "Connexion",
        description: "Identifiants et serveur",
      },
      ingestion: {
        label: "Absorption",
        description: "Dossiers et fréquence",
      },
    },
    ingestionRuleFormSections: {
      general: {
        label: "Paramètres",
        description: "Nom, action et statut",
      },
      criteria: {
        label: "Critères",
        description: "Conditions de correspondance",
      },
    },
    ruleActions: {
      create_ticket_support: {
        label: "Créer un ticket support",
      },
      create_ticket_services: {
        label: "Créer un ticket prestations / services",
      },
      attach_comment: {
        label: "Rattacher à un ticket existant (réponse)",
      },
      ignore_mail: {
        label: "Ignorer",
      },
      create_ticket: {
        label: "Créer un ticket support",
      },
    },
    ruleHelpers: {
      allCollectors: "Tous les collecteurs",
      deletedCollector: "Collecteur supprimé",
    },
    mailCriteria: {
      fields: {
        subject: {
          label: "Objet",
        },
        body: {
          label: "Contenu",
        },
        fromAddress: {
          label: "Email expéditeur",
        },
        fromName: {
          label: "Nom expéditeur",
        },
        fromDomain: {
          label: "Domaine expéditeur",
        },
        toAddresses: {
          label: "Destinataires (À)",
        },
        ccAddresses: {
          label: "Copie (Cc)",
        },
        replyToAddress: {
          label: "Reply-To",
        },
        isReply: {
          label: "Réponse / transfert (RE/FW)",
        },
      },
      operators: {
        contains: {
          label: "contient",
        },
        not_contains: {
          label: "ne contient pas",
        },
        equals: {
          label: "est égal à",
        },
        not_equals: {
          label: "n'est pas égal à",
        },
        starts_with: {
          label: "commence par",
        },
        ends_with: {
          label: "se termine par",
        },
        is_empty: {
          label: "est vide",
        },
        is_not_empty: {
          label: "n'est pas vide",
        },
        in: {
          label: "contient une des valeurs (liste)",
        },
        not_in: {
          label: "ne contient aucune des valeurs",
        },
      },
      allEmails: "Tous les emails",
      allEmailsNoCriteria: "Tous les emails (aucun critère)",
      valuePlaceholder: "Valeur à comparer",
      listPlaceholder: "valeur1, valeur2, …",
      isReplyYes: "Oui (RE/FW)",
      isReplyNo: "Non",
    },
    certOptions: {
      noValidate: "Accepter les certificats auto-signés",
      validate: "Vérifier le certificat",
    },
    securityOptions: {
      tls: "TLS (STARTTLS)",
      ssl: "SSL",
      none: "Aucune",
    },
  },
  en: {
    tabs: {
      collectors: "Collectors",
      "email-ingestion": "Collection rules",
      "mail-collect-options": "Settings",
    },
    common: {
      loading: "Loading mail collection…",
      loadingShort: "Loading…",
      saving: "Saving…",
      save: "Save",
      close: "Close",
      cancel: "Cancel",
      active: "Active",
      inactive: "Inactive",
      minSuffix: "min",
      collectorFallback: "Collector",
      ruleFallback: "Rule",
      ruleUntitled: "Untitled rule",
      newRuleName: "New rule",
      proSuffix: " (Pro)",
      browseFolders: "Browse folders",
      comingSoon: "Coming soon",
      notAvailable: "Not available",
      test: "Test",
      addRule: "Add rule",
      yes: "Yes",
      no: "No",
      value: "Value",
      field: "Field",
      operator: "Operator",
      group: "Group",
      rule: "Rule",
      and: "AND",
      or: "OR",
      proOnly: "Pro",
    },
    collectors: {
      title: "Mailboxes to collect",
      description: "IMAP/POP3 connections, fetch frequency and logs for incoming email ingestion.",
      addBtn: "Add email address",
      empty: "No email address configured",
      columns: {
        name: "NAME",
        server: "SERVER",
        protocol: "PROTOCOL",
        folder: "FOLDER",
        interval: "INTERVAL",
        active: "ACTIVE",
        collected: "COLLECTED",
        validated: "ACCEPTED",
        ignored: "IGNORED",
        logs: "LOGS",
        actions: "ACTIONS",
      },
      actions: {
        forceFetch: "Force fetch",
        viewLogs: "View logs",
        edit: "Edit collector",
        delete: "Delete collector",
      },
    },
    rules: {
      title: "Incoming email routing",
      description:
        "Rules evaluated in order to create a ticket, ignore a message or attach a reply automatically.",
      testBtn: "Test",
      addBtn: "Add rule",
      empty: "No collection rules yet.",
      clickToEdit: "Click to edit rule",
      moveUp: "Move rule up",
      moveDown: "Move rule down",
      delete: "Delete rule",
      columns: {
        order: "ORDER",
        name: "NAME",
        collector: "COLLECTOR",
        criteria: "CRITERIA",
        action: "ACTION",
        active: "ACTIVE",
        delete: "DEL.",
      },
    },
    options: {
      loading: "Loading settings…",
      cardTitle: "Collection settings",
      cardDescription:
        "These options apply to all collectors. Rules decide which emails are accepted; these settings define what happens next.",
      groups: {
        thread: {
          title: "Replies & duplicates",
          description: "How to handle client replies and already-seen messages",
        },
        filing: {
          title: "Mail filing",
          description: "Move to the collector Accepted / Rejected folders",
        },
        unmatched: {
          title: "No matching rule",
          description: "Behavior when no rule criteria match",
        },
        logs: {
          title: "Activity log",
          description: "Log retention shown on each collector",
        },
      },
      replyByEmail: {
        label: "Email agents' replies",
        hint: "On a ticket that came in by email, every public reply goes to the requester in the same thread. Their answer comes back into the ticket.",
      },
      threadReplies: {
        label: "Attach replies to the existing ticket",
        hint: "If a client replies to a ticket email, Veritas adds a comment instead of creating a new ticket.",
      },
      deduplicate: {
        label: "Ignore emails already processed",
        hint: "Each Message-ID is processed only once (rescans, resends).",
      },
      orphanReply: {
        label: "Reply with no linked ticket",
        hintFallback: "When the message looks like a reply but no Veritas ticket is found.",
        ariaLabel: "Behavior when a reply matches no ticket",
      },
      moveOnSuccess: {
        label: "Move accepted emails",
        hint: "After ticket created, comment attached, or ignore rule → Accepted folder.",
      },
      moveOnReject: {
        label: "Move rejected emails",
        hint: "Failures, refused orphan replies, etc. → Rejected folder.",
      },
      markSeen: {
        label: "Mark as read after processing",
        hint: "Useful when filing folders are not set, or as a fallback.",
      },
      unmatched: {
        label: "Email with no rule",
        hintFallback: "By default the email stays in the inbox until a rule matches.",
        ariaLabel: "Behavior when no rule matches",
      },
      maxLogEntries: {
        label: "Max events per collector",
        hint: "Beyond this limit, the oldest logs are deleted.",
        ariaLabel: "Maximum log events per collector",
      },
      footerHint:
        "Reminder: without an active collection rule, no ticket is created. Also configure Accepted / Rejected folders on each collector.",
    },
    orphanReply: {
      refuse: {
        label: "Refuse",
        subtitle: "Move to Rejected emails",
      },
      ignore: {
        label: "Leave",
        subtitle: "Keep in the inbox",
      },
      create_ticket: {
        label: "Create ticket",
        subtitle: "New ticket even if no thread is found",
      },
    },
    unmatchedMail: {
      leave: {
        label: "Leave",
        subtitle: "Stay in inbox for the next poll",
      },
      mark_seen: {
        label: "Mark read",
        subtitle: "Stay in inbox, marked as read",
      },
      refuse: {
        label: "Refuse",
        subtitle: "Move to Rejected emails",
      },
    },
    toast: {
      loadError: "Unable to load mail collection configuration",
      saveError: "Error while saving",
      saveSuccess: "Mail collection settings saved",
      ruleSaveError: "Error saving collection rules",
      ruleDeleteError: "Error deleting rule",
      ruleTestError: "Error testing rules.",
      ruleAdded: "Collection rule added",
      ruleUpdated: "Collection rule updated",
      ruleDeleted: "Collection rule deleted",
      imapTestSuccess: "IMAP connection successful.",
      imapTestError: "Error testing connection.",
      imapConnectionFailed: "IMAP connection failed.",
      forceFetchSuccess: "Force fetch: {attached} attached, {ignored} ignored",
      forceFetchError: "Error during force fetch.",
      forceFetchFailed: "Force fetch failed.",
      foldersError: "Error loading folders.",
      foldersFailed: "Unable to retrieve folders.",
      emailRequired: "Email address is required",
      serverRequired: "IMAP server is required",
      passwordRequired: "Password is required",
      passwordRequiredOnLoginChange: "Re-enter the password: the IMAP login has changed",
      collectorSaveError: "Error saving collector",
      collectorAdded: "Email address added",
      collectorUpdated: "Mailbox updated",
      collectorDeleted: "Mailbox deleted",
      collectorDeleteError: "Error deleting mailbox",
      proActionError: "The services ticket action requires Veritas Pro.",
      rulesTestFailed: "Rule test failed.",
    },
    collectorForm: {
      sources: {
        mailboxLabel: "Mailbox address",
        mailboxPlaceholder: "support@your-domain.com",
        mailboxHint: "The mailbox clients write to. Agents' replies use it as the reply address.",
        tenantIdLabel: "Directory (tenant) ID",
        clientIdLabel: "Application (client) ID",
        clientSecretLabel: "Client secret",
        m365Help:
          'In Entra ID: App registrations › New registration, then API permissions › Microsoft Graph › Application permissions › Mail.ReadWrite, and "Grant admin consent". Create a secret under Certificates & secrets.',
        googleAuthLabel: "Sign-in",
        googleAuthServiceAccount: "Service account (Workspace)",
        googleAuthOauth: "OAuth (personal Gmail)",
        serviceAccountLabel: "Service account JSON key",
        serviceAccountPlaceholder:
          "Paste the content of the .json file downloaded from Google Cloud",
        gmailHelp:
          "Google Cloud: enable the Gmail API, create a service account and its JSON key. Workspace Admin console › Security › API controls › Domain-wide delegation: allow its client ID for https://www.googleapis.com/auth/gmail.modify.",
        refreshTokenLabel: "Refresh token",
        oauthClientIdLabel: "OAuth client ID",
        oauthClientSecretLabel: "OAuth client secret",
        folderHintGmail: "Gmail label (INBOX for the inbox).",
        urlTitle: "Receiving URL",
        urlPending: "The secret URL is created when the collector is saved.",
        urlHint: "Keep it secret: anyone who knows it can create tickets.",
        copyUrl: "Copy",
        urlCopied: "URL copied",
        webhookHelp:
          "Send a JSON POST to this URL. Fields: email (required), name, title, description, externalId; threadId and ticketNumber to add to an existing request; fields for free-form fields; attachments [{ filename, contentType, contentBase64 }].",
        inboundHelp:
          'Mailgun: Routes › Forward to this URL. SendGrid: Inbound Parse (tick "POST the raw, full MIME message"). Postmark: Inbound webhook. Brevo: Inbound parsing. Brevo attachments are not retrieved.',
        replyAddressLabel: "Reply address",
        replyAddressPlaceholder: "support@your-domain.com",
        replyAddressHint:
          "Address the client sees when replying to agents' emails. It must reach a collector for the reply to come back to the ticket.",
        defaultActionLabel: "Create a ticket even without a rule",
        defaultActionHint:
          "With no matching ingestion rule, the message creates a support ticket instead of being left aside.",
      },
      eyebrow: "Mail collection",
      createTitle: "Add an email address",
      editTitle: "Edit {name}",
      editTitleFallback: "Edit mailbox",
      createSubtitle: "Pick the provider, enter the address and password. That’s it.",
      editSubtitle: "Update the connection or collection options.",
      sectionsAria: "Mailbox form",
      providerTitle: "Mail provider",
      providerDesc: "Select your provider to prefill the server.",
      accountTitle: "Account",
      connectionDefaultTitle: "Connection",
      connectionDefaultDesc: "Enter the mailbox address and password.",
      emailLabel: "Email address",
      emailPlaceholder: "support@company.com",
      emailHint:
        "Full mailbox address to collect (e.g. support@company.com). For on-prem IMAP, a short login is also fine.",
      passwordLabel: "Password",
      passwordPlaceholder: "••••••••",
      passwordHint: "Mailbox password, or an app password (Gmail, Microsoft…).",
      passwordKeepPlaceholder: "Leave blank to keep current",
      passwordKeepHint: "Leave blank to keep the password already saved.",
      identityTitle: "Mailbox being scanned",
      identityMissingLogin: "(address missing)",
      identityMissingServer: "(server missing)",
      serverLabel: "IMAP server",
      serverPlaceholder: "imap.company.com",
      serverPresetHint: "Server is set automatically from the selected provider.",
      securityLabel: "Security",
      securityHint: "TLS = STARTTLS (port 143). SSL = implicit TLS (port 993).",
      connectionStringLabel: "Connection string",
      connectionStringHint: "Generated automatically.",
      nameLabel: "Display name",
      namePlaceholder: "e.g. Customer support",
      advancedToggle: "Advanced options",
      portLabel: "IMAP port",
      portPlaceholder: "993",
      certLabel: "Server certificate",
      testingConnection: "Testing…",
      testConnection: "Test connection",
      peekMailbox: "View emails",
      peekingMailbox: "Loading emails…",
      ingestionDescBefore: "Acceptance criteria are configured in the ",
      ingestionDescTab: "Collection rules",
      ingestionDescAfter: " tab.",
      statusLabel: "Collector active",
      statusHint: "Disable to suspend collection without deleting the configuration.",
      scanFolderTitle: "Folder to scan",
      inboxLabel: "Scanned folder",
      inboxPlaceholder: "INBOX",
      moveFolderTitle: "Filing after processing",
      moveFolderHint: "Optional. Folders must already exist in the mailbox.",
      acceptedLabel: "Accepted emails",
      acceptedPlaceholder: "INBOX/Processed",
      refusedLabel: "Rejected emails",
      refusedPlaceholder: "INBOX/Rejected",
      behaviorTitle: "Behaviour",
      autoIngestLabel: "Automatic collection",
      unreadOnlyLabel: "Unread only",
      unreadOnlyHint: "On = skip already-read messages.",
      intervalLabel: "Check frequency",
      intervalHintOne: "Every {minutes} minute",
      intervalHintMany: "Every {minutes} minutes",
      createBtn: "Add address",
      footerHint: "Folders and frequency can be set in advanced options.",
      nextBtn: "Continue",
      backBtn: "Back",
      stepOf: "Step {current} of {total}",
      moreProviders: "Other providers",
      hideProviders: "Hide others",
      logConnectionSuccess: "Connection test successful.",
      logConnectionFailed: "Connection test failed: {error}",
      logFoldersSuccess: "Folder list retrieved from the mailbox.",
      logFoldersFailed: "Folder retrieval failed: {error}",
      unknownError: "unknown error",
    },
    collectorLogs: {
      eyebrow: "Activity log",
      title: "Logs · {name}",
      subtitle: "Connection, fetch and error history for this collector.",
      entryOne: "entry",
      entryMany: "entries",
      errorOne: "error",
      errorMany: "errors",
      emptyTitle: "No logs recorded",
      emptyDesc:
        "Events will appear here after connection tests, force fetches or automatic cycles.",
      footerRecent: "Newest first",
      footerNone: "No recent activity",
      levels: {
        success: "OK",
        error: "Err.",
        warning: "Warn",
        info: "Info",
      },
    },
    collectorFolders: {
      eyebrow: "Remote mailbox",
      title: "Select a folder",
      subtitle: "Browse folders available on the connected mail server.",
      loading: "Loading folders…",
      empty: "No folders found. Check the connection and collector credentials.",
    },
    collectorPeek: {
      eyebrow: "Mailbox preview",
      title: "Folder emails",
      subtitle: "Verify the real IMAP folder contents.",
      folderLabel: "Folder",
      unreadOnlyLabel: "Unread only",
      reload: "Refresh",
      folderMeta: "Folder {folder}",
      countMeta: "{shown} shown · {total} in folder · {unseen} unread",
      loading: "Loading emails…",
      empty: "No messages in this folder with these filters.",
      seen: "Read",
      unseen: "Unread",
      footerHint: "Read-only — no email is modified.",
      loadError: "Unable to read mailbox emails.",
    },
    ingestionRuleForm: {
      eyebrow: "Collection rules",
      createTitle: "New collection rule",
      editTitle: "Edit {name}",
      editTitleFallback: "Edit rule",
      createSubtitle: "Without an active rule, no email is processed. Define when and how to act.",
      editSubtitle: "Adjust the action executed when criteria match.",
      sectionsAria: "Rule sections",
      statusLabel: "Rule active",
      statusHint: "Only active rules can trigger an action on collected emails.",
      collectorLabel: "Target collector",
      collectorAll: "All collectors",
      collectorHint: "Without a matching rule, emails remain in the mailbox with no action.",
      nameLabel: "Rule name",
      namePlaceholder: "E.g. General support / Client services",
      actionLabel: "Action on match",
      proActionHint: "Requires Veritas Pro · services ticket.",
      criteriaHintBefore:
        "Chain rules and groups with AND / OR. With no criteria, the rule applies to ",
      criteriaHintBold: "all emails",
      criteriaHintAfter: ". Rules are evaluated in admin table order.",
      criteriaEmpty: "No criteria · all emails will trigger this action.",
      addCriterion: "Add criterion",
      groupElements: "{count} item(s)",
      groupHint: "Rules in this group are evaluated together, like parentheses.",
      addRuleInGroup: "Rule in group",
      addSubgroup: "Subgroup",
      selectNodeHint: "Select a rule or group in the list.",
      addRuleBtn: "Add rule",
      addGroupBtn: "Add group",
      footerAllEmails: "Criteria: all emails",
      footerCriteriaOne: "1 criterion",
      footerCriteriaMany: "{count} criteria",
      createBtn: "Create rule",
    },
    ingestionRuleTest: {
      eyebrow: "Simulation",
      title: "Test collection rules",
      subtitle: "Enter a sample email to see which rule would apply first.",
      collectorLabel: "Simulate for collector",
      collectorAll: "All collectors (global rules only)",
      fromLabel: "Sender email",
      fromPlaceholder: "contact@client.com",
      fromNameLabel: "Sender name",
      fromNamePlaceholder: "Visible sender name",
      subjectLabel: "Email subject",
      subjectPlaceholder: "Test email subject",
      bodyLabel: "Email body",
      bodyPlaceholder: "Test email body",
      matchTitle: "Rule applied: {name}",
      noMatchTitle: "No matching rule",
      matchSub: "{count} rule(s) matched on the test sample.",
      noMatchSub: "No active rule validates this test email.",
      footerResult: "Result based on currently saved rules",
      footerNoTest: "No test run yet",
      testing: "Testing…",
      runTest: "Run test",
    },
    providers: {
      "m365-graph": {
        label: "Microsoft 365",
        hint: "Recommended · Microsoft Graph API",
        connectionTitle: "Microsoft 365",
        connectionDescription:
          "Reads the mailbox through Microsoft Graph, with no password or IMAP: an Entra ID app with the Mail.ReadWrite (application) permission is enough.",
      },
      "gmail-api": {
        label: "Gmail / Google Workspace",
        hint: "Gmail API",
        connectionTitle: "Gmail / Google Workspace",
        connectionDescription:
          "Reads the mailbox through the Gmail API: a service account with domain-wide delegation (Workspace) or an OAuth token (personal Gmail).",
      },
      webhook: {
        label: "Webhook / API",
        hint: "Forms, chatbot, monitoring",
        connectionTitle: "Webhook / API",
        connectionDescription:
          "Your tools post JSON to a secret URL: each post creates a ticket or adds to the one of its conversation.",
      },
      "inbound-email": {
        label: "Pushed inbound email",
        hint: "Mailgun, SendGrid, Postmark, Brevo",
        connectionTitle: "Pushed inbound email",
        connectionDescription:
          "Your email provider pushes each message it receives to a secret URL: no mailbox to poll.",
      },
      "imap-pop3": {
        label: "IMAP / POP3",
        hint: "Manual setup",
        connectionTitle: "Manual IMAP connection",
        connectionDescription: "IMAP login (e.g. helpdesk), password and server.",
      },
      gmail: {
        label: "Gmail",
        hint: "Google account",
        connectionTitle: "Gmail connection",
        connectionDescription: "Connect a Google account via IMAP.",
        comingSoon: "Coming soon",
      },
      "outlook-com": {
        label: "Outlook.com",
        hint: "Microsoft mailbox",
        connectionTitle: "Outlook.com connection",
        connectionDescription: "Connect a personal Microsoft mailbox.",
        comingSoon: "Coming soon",
      },
      o365: {
        label: "Microsoft 365",
        hint: "Office 365 tenant",
        connectionTitle: "Microsoft 365 connection",
        connectionDescription: "Connect an Office 365 tenant.",
        comingSoon: "Coming soon",
      },
      ovh: {
        label: "OVH",
        hint: "OVH / MX Plan mail",
        connectionTitle: "OVH connection",
        connectionDescription: "Connect OVH / MX Plan mail.",
        comingSoon: "Coming soon",
      },
      exchange: {
        label: "Exchange",
        hint: "Exchange server",
        connectionTitle: "Exchange connection",
        connectionDescription: "Connect a Microsoft Exchange server.",
        comingSoon: "Coming soon",
      },
      yahoo: {
        label: "Yahoo Mail",
        hint: "Yahoo account",
        connectionTitle: "Yahoo Mail connection",
        connectionDescription: "Connect a Yahoo account.",
        comingSoon: "Coming soon",
      },
      icloud: {
        label: "iCloud Mail",
        hint: "Apple account",
        connectionTitle: "iCloud Mail connection",
        connectionDescription: "Connect an Apple iCloud account.",
        comingSoon: "Coming soon",
      },
      zoho: {
        label: "Zoho Mail",
        hint: "Zoho account",
        connectionTitle: "Zoho Mail connection",
        connectionDescription: "Connect a Zoho Mail account.",
        comingSoon: "Coming soon",
      },
      "proton-mail": {
        label: "Proton Mail",
        hint: "Via Proton Bridge",
        connectionTitle: "Proton Mail connection",
        connectionDescription: "Connect via Proton Bridge (local IMAP).",
        comingSoon: "Coming soon",
      },
    },
    collectorFormSections: {
      provider: {
        label: "Mailbox type",
        description: "Choose your mail provider",
      },
      connection: {
        label: "Connection",
        description: "Credentials and server",
      },
      ingestion: {
        label: "Ingestion",
        description: "Folders and frequency",
      },
    },
    ingestionRuleFormSections: {
      general: {
        label: "Settings",
        description: "Name, action and status",
      },
      criteria: {
        label: "Criteria",
        description: "Matching conditions",
      },
    },
    ruleActions: {
      create_ticket_support: {
        label: "Create support ticket",
      },
      create_ticket_services: {
        label: "Create services ticket",
      },
      attach_comment: {
        label: "Attach to existing ticket (reply)",
      },
      ignore_mail: {
        label: "Ignore",
      },
      create_ticket: {
        label: "Create support ticket",
      },
    },
    ruleHelpers: {
      allCollectors: "All collectors",
      deletedCollector: "Deleted collector",
    },
    mailCriteria: {
      fields: {
        subject: {
          label: "Subject",
        },
        body: {
          label: "Body",
        },
        fromAddress: {
          label: "Sender email",
        },
        fromName: {
          label: "Sender name",
        },
        fromDomain: {
          label: "Sender domain",
        },
        toAddresses: {
          label: "Recipients (To)",
        },
        ccAddresses: {
          label: "Copy (Cc)",
        },
        replyToAddress: {
          label: "Reply-To",
        },
        isReply: {
          label: "Reply / forward (RE/FW)",
        },
      },
      operators: {
        contains: {
          label: "contains",
        },
        not_contains: {
          label: "does not contain",
        },
        equals: {
          label: "equals",
        },
        not_equals: {
          label: "does not equal",
        },
        starts_with: {
          label: "starts with",
        },
        ends_with: {
          label: "ends with",
        },
        is_empty: {
          label: "is empty",
        },
        is_not_empty: {
          label: "is not empty",
        },
        in: {
          label: "contains one of (list)",
        },
        not_in: {
          label: "contains none of the values",
        },
      },
      allEmails: "All emails",
      allEmailsNoCriteria: "All emails (no criteria)",
      valuePlaceholder: "Value to compare",
      listPlaceholder: "value1, value2, …",
      isReplyYes: "Yes (RE/FW)",
      isReplyNo: "No",
    },
    certOptions: {
      noValidate: "Accept self-signed certificates",
      validate: "Verify certificate",
    },
    securityOptions: {
      tls: "TLS (STARTTLS)",
      ssl: "SSL",
      none: "None",
    },
  },
  de: {
    tabs: {
      collectors: "Collectoren",
      "email-ingestion": "Sammelregeln",
      "mail-collect-options": "Einstellungen",
    },
    common: {
      loading: "Mail-Sammlung wird geladen…",
      loadingShort: "Laden…",
      saving: "Speichern…",
      save: "Speichern",
      close: "Schließen",
      cancel: "Abbrechen",
      active: "Aktiv",
      inactive: "Inaktiv",
      minSuffix: "Min",
      collectorFallback: "Collector",
      ruleFallback: "Regel",
      ruleUntitled: "Regel ohne Namen",
      newRuleName: "Neue Regel",
      proSuffix: " (Pro)",
      browseFolders: "Ordner durchsuchen",
      comingSoon: "Demnächst",
      notAvailable: "Nicht verfügbar",
      test: "Testen",
      addRule: "Regel hinzufügen",
      yes: "Ja",
      no: "Nein",
      value: "Wert",
      field: "Feld",
      operator: "Operator",
      group: "Gruppe",
      rule: "Regel",
      and: "UND",
      or: "ODER",
      proOnly: "Pro",
    },
    collectors: {
      title: "Zu sammelnde Postfächer",
      description: "IMAP/POP3-Verbindungen, Abrufintervall und Protokolle für eingehende E-Mails.",
      addBtn: "Collector hinzufügen",
      empty: "Kein Collector konfiguriert",
      columns: {
        name: "NAME",
        server: "SERVER",
        protocol: "PROTOKOLL",
        folder: "ORDNER",
        interval: "INTERVALL",
        active: "AKTIV",
        collected: "GESAMMELT",
        validated: "AKZEPTIERT",
        ignored: "IGNORIERT",
        logs: "LOGS",
        actions: "AKTIONEN",
      },
      actions: {
        forceFetch: "Abruf erzwingen",
        viewLogs: "Logs anzeigen",
        edit: "Collector bearbeiten",
        delete: "Collector löschen",
      },
    },
    rules: {
      title: "Eingehende E-Mails sortieren",
      description:
        "Regeln werden der Reihe nach ausgewertet, um Tickets zu erstellen, Nachrichten zu ignorieren oder Antworten zuzuordnen.",
      testBtn: "Testen",
      addBtn: "Regel hinzufügen",
      empty: "Noch keine Sammelregeln.",
      clickToEdit: "Klicken zum Bearbeiten",
      moveUp: "Regel nach oben",
      moveDown: "Regel nach unten",
      delete: "Regel löschen",
      columns: {
        order: "REIHENF.",
        name: "NAME",
        collector: "COLLECTOR",
        criteria: "KRITERIEN",
        action: "AKTION",
        active: "AKTIV",
        delete: "LÖSCH.",
      },
    },
    options: {
      loading: "Einstellungen werden geladen…",
      cardTitle: "Sammlungseinstellungen",
      cardDescription:
        "Diese Optionen gelten für alle Collector. Die Sammelregeln entscheiden weiterhin, welche E-Mails akzeptiert werden.",
      groups: {
        thread: {
          title: "E-Mail-Verarbeitung",
          description: "Ticket-Antworten und Doppelte-Vermeidung",
        },
        logs: {
          title: "Aktivitätsprotokoll",
          description: "Verlauf in den Logs jedes Collectors",
        },
        filing: {
          title: "Ablage der E-Mails",
          description: "Verschieben in die Ordner Angenommen / Abgelehnt des Collectors",
        },
        unmatched: {
          title: "Ohne passende Regel",
          description: "Verhalten, wenn kein Regelkriterium zutrifft",
        },
      },
      replyByEmail: {
        label: "Antworten der Agenten per E-Mail senden",
        hint: "Bei einem per E-Mail eingegangenen Ticket geht jede öffentliche Antwort im selben Verlauf an den Anfragenden. Seine Antwort kommt ins Ticket zurück.",
      },
      threadReplies: {
        label: "Antworten als Kommentar zum Ticket hinzufügen",
        hint: "Beispiel: Der Kunde antwortet auf eine Ticket-Benachrichtigung. Veritas findet das Ticket und fügt die Antwort als Kommentar hinzu, statt ein neues Ticket zu erstellen.",
      },
      deduplicate: {
        label: "Bereits verarbeitete E-Mails ignorieren",
        hint: "Jede E-Mail hat eine eindeutige ID. Wenn Veritas sie bereits gespeichert hat, wird sie übersprungen — verhindert ein zweites Ticket bei erneutem Scan oder erneuter Zustellung.",
      },
      orphanReply: {
        label: "Wenn die Antwort zu keinem Ticket passt",
        hintFallback:
          "Seltener Fall: Die E-Mail wirkt wie eine Antwort, aber Veritas findet das Originalticket nicht (gelöscht, anderes Postfach usw.).",
        ariaLabel: "Verhalten, wenn eine Antwort zu keinem Ticket passt",
      },
      maxLogEntries: {
        label: "Ereignisse pro Collector behalten",
        hint: "Über diesem Limit werden die ältesten Ereignisse automatisch gelöscht.",
        ariaLabel: "Maximale Protokollereignisse pro Collector",
      },
      footerHint:
        "Hinweis: Eine E-Mail wird nur verarbeitet, wenn sie einer aktiven Sammelregel entspricht. Ohne Regel wird nichts erstellt und die Nachricht bleibt im Posteingang.",
      moveOnSuccess: {
        label: "Angenommene E-Mails verschieben",
        hint: "Nach erstelltem Ticket, angehängtem Kommentar oder Regel „ignorieren“ → Ordner Angenommene E-Mails.",
      },
      moveOnReject: {
        label: "Abgelehnte E-Mails verschieben",
        hint: "Fehler, abgelehnte verwaiste Antworten usw. → Ordner Abgelehnte E-Mails.",
      },
      markSeen: {
        label: "Nach Verarbeitung als gelesen markieren",
        hint: "Nützlich, wenn keine Ablageordner konfiguriert sind, oder als Rückfall.",
      },
      unmatched: {
        label: "E-Mail ohne Regel",
        hintFallback: "Standardmäßig bleibt die E-Mail im Postfach, bis eine Regel greift.",
        ariaLabel: "Verhalten, wenn keine Regel zutrifft",
      },
    },
    orphanReply: {
      ignore: {
        label: "Nichts tun",
        subtitle: "E-Mail im Posteingang belassen, ohne Ticket zu erstellen",
      },
      refuse: {
        label: "Als abgelehnt ablegen",
        subtitle: "E-Mail in den konfigurierten Ablehnungsordner des Collectors verschieben",
      },
      create_ticket: {
        label: "Ticket erstellen",
        subtitle: "Neues Ticket, auch ohne gefundenen Verlauf",
      },
    },
    toast: {
      loadError: "Mail-Sammlungskonfiguration konnte nicht geladen werden",
      saveError: "Fehler beim Speichern",
      saveSuccess: "Mail-Sammlungseinstellungen gespeichert",
      ruleSaveError: "Fehler beim Speichern der Sammelregeln",
      ruleDeleteError: "Fehler beim Löschen der Regel",
      ruleTestError: "Fehler beim Testen der Regeln.",
      ruleAdded: "Sammelregel hinzugefügt",
      ruleUpdated: "Sammelregel aktualisiert",
      ruleDeleted: "Sammelregel gelöscht",
      imapTestSuccess: "IMAP-Verbindung erfolgreich.",
      imapTestError: "Fehler beim Verbindungstest.",
      imapConnectionFailed: "IMAP-Verbindung fehlgeschlagen.",
      forceFetchSuccess: "Erzwungener Abruf: {attached} zugeordnet, {ignored} ignoriert",
      forceFetchError: "Fehler beim erzwungenen Abruf.",
      forceFetchFailed: "Erzwungener Abruf fehlgeschlagen.",
      foldersError: "Fehler beim Laden der Ordner.",
      foldersFailed: "Ordner konnten nicht abgerufen werden.",
      emailRequired: "E-Mail-Adresse ist erforderlich",
      serverRequired: "IMAP-Server ist erforderlich",
      passwordRequired: "Passwort ist erforderlich",
      collectorSaveError: "Fehler beim Speichern des Collectors",
      collectorAdded: "Collector hinzugefügt",
      collectorUpdated: "Collector aktualisiert",
      collectorDeleted: "Collector gelöscht",
      collectorDeleteError: "Fehler beim Löschen des Collectors",
      proActionError: "Die Dienstleistungs-Aktion erfordert Veritas Pro.",
      rulesTestFailed: "Regeltest fehlgeschlagen.",
      passwordRequiredOnLoginChange:
        "Geben Sie das Passwort erneut ein: Die IMAP-Kennung hat sich geändert",
    },
    collectorForm: {
      sources: {
        mailboxLabel: "Postfachadresse",
        mailboxPlaceholder: "support@ihre-domain.de",
        mailboxHint:
          "Das Postfach, an das Kunden schreiben. Antworten der Agenten verwenden es als Antwortadresse.",
        tenantIdLabel: "Verzeichnis-ID (Mandant)",
        clientIdLabel: "Anwendungs-ID (Client)",
        clientSecretLabel: "Geheimer Clientschlüssel",
        m365Help:
          "In Entra ID: App-Registrierungen › Neue Registrierung, dann API-Berechtigungen › Microsoft Graph › Anwendungsberechtigungen › Mail.ReadWrite und „Administratorzustimmung erteilen“. Erstellen Sie unter Zertifikate & Geheimnisse einen geheimen Schlüssel.",
        googleAuthLabel: "Anmeldung",
        googleAuthServiceAccount: "Dienstkonto (Workspace)",
        googleAuthOauth: "OAuth (privates Gmail)",
        serviceAccountLabel: "JSON-Schlüssel des Dienstkontos",
        serviceAccountPlaceholder:
          "Inhalt der aus Google Cloud heruntergeladenen .json-Datei einfügen",
        gmailHelp:
          "Google Cloud: Gmail API aktivieren, Dienstkonto und JSON-Schlüssel erstellen. Workspace-Admin-Konsole › Sicherheit › API-Steuerung › Domänenweite Delegierung: dessen Client-ID für https://www.googleapis.com/auth/gmail.modify zulassen.",
        refreshTokenLabel: "Aktualisierungstoken (Refresh Token)",
        oauthClientIdLabel: "OAuth-Client-ID",
        oauthClientSecretLabel: "OAuth-Clientschlüssel",
        folderHintGmail: "Gmail-Label (INBOX für den Posteingang).",
        urlTitle: "Empfangs-URL",
        urlPending: "Die geheime URL wird beim Speichern des Collectors erstellt.",
        urlHint: "Geheim halten: Wer sie kennt, kann Tickets erstellen.",
        copyUrl: "Kopieren",
        urlCopied: "URL kopiert",
        webhookHelp:
          "Senden Sie einen JSON-POST an diese URL. Felder: email (Pflicht), name, title, description, externalId; threadId und ticketNumber, um eine bestehende Anfrage zu ergänzen; fields für freie Felder; attachments [{ filename, contentType, contentBase64 }].",
        inboundHelp:
          "Mailgun: Routes › Forward an diese URL. SendGrid: Inbound Parse („POST the raw, full MIME message“ ankreuzen). Postmark: Inbound-Webhook. Brevo: Inbound Parsing. Brevo-Anhänge werden nicht abgerufen.",
        replyAddressLabel: "Antwortadresse",
        replyAddressPlaceholder: "support@ihre-domain.de",
        replyAddressHint:
          "Adresse, die der Kunde beim Antworten auf Agenten-E-Mails sieht. Sie muss in einem Collector ankommen, damit die Antwort ins Ticket zurückkommt.",
        defaultActionLabel: "Auch ohne Regel ein Ticket erstellen",
        defaultActionHint:
          "Ohne passende Eingangsregel erstellt die Nachricht ein Support-Ticket, statt liegen zu bleiben.",
      },
      eyebrow: "Mail-Sammlung",
      createTitle: "Neuer Mail-Collector",
      editTitle: "{name} bearbeiten",
      editTitleFallback: "Collector bearbeiten",
      createSubtitle:
        "Wählen Sie Ihren Anbieter und folgen Sie den Schritten zur Verbindung und Konfiguration.",
      editSubtitle: "Verbindung, gescannte Ordner und Nachbearbeitung anpassen.",
      sectionsAria: "Collector-Bereiche",
      providerTitle: "Welchen Mail-Anbieter nutzen Sie?",
      providerDesc: "Anbieter auswählen.",
      connectionDefaultTitle: "Verbindung",
      connectionDefaultDesc: "Geben Sie die unten stehenden Informationen ein.",
      emailLabel: "E-Mail-Adresse",
      emailPlaceholder: "support@unternehmen.de",
      passwordLabel: "Passwort",
      passwordPlaceholder: "••••••••",
      serverLabel: "IMAP-Server",
      serverPlaceholder: "imap.unternehmen.de",
      nameLabel: "Anzeigename (optional)",
      namePlaceholder: "Collector-Name",
      advancedToggle: "Erweiterte Optionen (Port, Zertifikat)",
      portLabel: "IMAP-Port",
      portPlaceholder: "993 (SSL standardmäßig)",
      certLabel: "Serverzertifikat",
      testingConnection: "Test läuft…",
      testConnection: "Verbindung testen",
      ingestionDescBefore:
        "Geben Sie Scan-Ordner, Zielordner und Prüfintervall an. Annahmekriterien konfigurieren Sie im Tab ",
      ingestionDescTab: "Sammelregeln",
      ingestionDescAfter: ".",
      statusLabel: "Collector aktiv",
      statusHint: "Deaktivieren, um die Sammlung ohne Löschen der Konfiguration auszusetzen.",
      scanFolderTitle: "1. Zu scannender Ordner",
      inboxLabel: "Posteingang",
      inboxPlaceholder: "INBOX",
      moveFolderTitle: "2. Wohin verarbeitete Mails verschoben werden",
      moveFolderHint:
        "Leer lassen, um die Nachricht nicht zu verschieben. Ordner müssen im Postfach existieren.",
      acceptedLabel: "Akzeptierte Mails",
      acceptedPlaceholder: "INBOX/Verarbeitet",
      refusedLabel: "Abgelehnte Mails",
      refusedPlaceholder: "INBOX/Abgelehnt",
      behaviorTitle: "3. Verhalten",
      autoIngestLabel: "Tickets automatisch erstellen",
      unreadOnlyLabel: "Nur ungelesene Nachrichten",
      intervalLabel: "Prüfintervall",
      intervalHintOne: "Prüfung alle {minutes} Minute",
      intervalHintMany: "Prüfung alle {minutes} Minuten",
      createBtn: "Collector erstellen",
      nextBtn: "Weiter",
      backBtn: "Zurück",
      stepOf: "Schritt {current} von {total}",
      moreProviders: "Andere Anbieter",
      hideProviders: "Andere Anbieter ausblenden",
      logConnectionSuccess: "Verbindungstest erfolgreich.",
      logConnectionFailed: "Verbindungstest fehlgeschlagen: {error}",
      logFoldersSuccess: "Ordnerliste vom Postfach abgerufen.",
      logFoldersFailed: "Ordnerabruf fehlgeschlagen: {error}",
      unknownError: "unbekannter Fehler",
      accountTitle: "Konto",
      emailHint:
        "Vollständige Adresse des abzurufenden Postfachs (z. B. support@firma.de). Bei eigenem IMAP-Server ist auch ein kurzer Login möglich.",
      passwordHint: "Passwort des Postfachs oder App-Passwort (Gmail, Microsoft…).",
      passwordKeepPlaceholder: "Leer lassen, um beizubehalten",
      passwordKeepHint: "Leer lassen, um das bereits gespeicherte Passwort zu behalten.",
      identityTitle: "Gescanntes Postfach",
      identityMissingLogin: "(Adresse fehlt)",
      identityMissingServer: "(Server fehlt)",
      serverPresetHint: "Server wird automatisch anhand des gewählten Anbieters festgelegt.",
      securityLabel: "Sicherheit",
      securityHint: "TLS = STARTTLS (Port 143). SSL = implizites TLS (Port 993).",
      connectionStringLabel: "Verbindungszeichenfolge",
      connectionStringHint: "Automatisch generiert.",
      peekMailbox: "E-Mails ansehen",
      peekingMailbox: "E-Mails werden geladen…",
      unreadOnlyHint: "Aktiv = bereits gelesene Nachrichten werden übersprungen.",
      footerHint: "Ordner und Häufigkeit lassen sich in den erweiterten Optionen einstellen.",
    },
    collectorLogs: {
      eyebrow: "Aktivitätsprotokoll",
      title: "Logs · {name}",
      subtitle: "Verbindungs-, Abruf- und Fehlerhistorie für diesen Collector.",
      entryOne: "Eintrag",
      entryMany: "Einträge",
      errorOne: "Fehler",
      errorMany: "Fehler",
      emptyTitle: "Keine Protokolle",
      emptyDesc:
        "Ereignisse erscheinen nach Verbindungstests, erzwungenen Abrufen oder automatischen Zyklen.",
      footerRecent: "Neueste zuerst",
      footerNone: "Keine recente Aktivität",
      levels: {
        success: "OK",
        error: "Fehl.",
        warning: "Warn.",
        info: "Info",
      },
    },
    collectorFolders: {
      eyebrow: "Remote-Postfach",
      title: "Ordner auswählen",
      subtitle: "Verfügbare Ordner auf dem verbundenen Mailserver durchsuchen.",
      loading: "Ordner werden geladen…",
      empty: "Keine Ordner gefunden. Verbindung und Zugangsdaten prüfen.",
    },
    ingestionRuleForm: {
      eyebrow: "Sammelregeln",
      createTitle: "Neue Sammelregel",
      editTitle: "{name} bearbeiten",
      editTitleFallback: "Regel bearbeiten",
      createSubtitle:
        "Ohne aktive Regel wird keine E-Mail verarbeitet. Definieren Sie wann und wie gehandelt wird.",
      editSubtitle: "Aktion bei übereinstimmenden Kriterien anpassen.",
      sectionsAria: "Regelbereiche",
      statusLabel: "Regel aktiv",
      statusHint: "Nur aktive Regeln können Aktionen auf gesammelten E-Mails auslösen.",
      collectorLabel: "Betroffener Collector",
      collectorAll: "Alle Collectoren",
      collectorHint: "Ohne passende Regel bleiben E-Mails ohne Aktion im Postfach.",
      nameLabel: "Regelname",
      namePlaceholder: "z. B. Allgemeiner Support / Kundendienste",
      actionLabel: "Aktion bei Treffer",
      proActionHint: "Erfordert Veritas Pro · Dienstleistungsticket.",
      criteriaHintBefore:
        "Regeln und Gruppen mit UND / ODER verknüpfen. Ohne Kriterien gilt die Regel für ",
      criteriaHintBold: "alle E-Mails",
      criteriaHintAfter: ". Regeln werden in Admin-Tabellenreihenfolge ausgewertet.",
      criteriaEmpty: "Keine Kriterien · alle E-Mails lösen diese Aktion aus.",
      addCriterion: "Kriterium hinzufügen",
      groupElements: "{count} Element(e)",
      groupHint: "Regeln in dieser Gruppe werden gemeinsam ausgewertet, wie in Klammern.",
      addRuleInGroup: "Regel in Gruppe",
      addSubgroup: "Untergruppe",
      selectNodeHint: "Regel oder Gruppe in der Liste auswählen.",
      addRuleBtn: "Regel hinzufügen",
      addGroupBtn: "Gruppe hinzufügen",
      footerAllEmails: "Kriterien: alle E-Mails",
      footerCriteriaOne: "1 Kriterium",
      footerCriteriaMany: "{count} Kriterien",
      createBtn: "Regel erstellen",
    },
    ingestionRuleTest: {
      eyebrow: "Simulation",
      title: "Sammelregeln testen",
      subtitle: "Geben Sie eine Beispiel-E-Mail ein, um die zuerst angewendete Regel zu sehen.",
      collectorLabel: "Simulieren für Collector",
      collectorAll: "Alle Collectoren (nur globale Regeln)",
      fromLabel: "Absender-E-Mail",
      fromPlaceholder: "kontakt@kunde.de",
      fromNameLabel: "Absendername",
      fromNamePlaceholder: "Sichtbarer Absendername",
      subjectLabel: "Betreff",
      subjectPlaceholder: "Test-Betreff",
      bodyLabel: "Inhalt",
      bodyPlaceholder: "Test-Inhalt",
      matchTitle: "Angewendete Regel: {name}",
      noMatchTitle: "Keine passende Regel",
      matchSub: "{count} Regel(n) im Testsample bestätigt.",
      noMatchSub: "Keine aktive Regel validiert diese Test-E-Mail.",
      footerResult: "Ergebnis basierend auf gespeicherten Regeln",
      footerNoTest: "Noch kein Test",
      testing: "Test läuft…",
      runTest: "Test starten",
    },
    providers: {
      "m365-graph": {
        label: "Microsoft 365",
        hint: "Empfohlen · Microsoft Graph API",
        connectionTitle: "Microsoft 365",
        connectionDescription:
          "Liest das Postfach über Microsoft Graph, ohne Passwort oder IMAP: eine Entra-ID-App mit der Berechtigung Mail.ReadWrite (Anwendung) genügt.",
      },
      "gmail-api": {
        label: "Gmail / Google Workspace",
        hint: "Gmail API",
        connectionTitle: "Gmail / Google Workspace",
        connectionDescription:
          "Liest das Postfach über die Gmail API: Dienstkonto mit domänenweiter Delegierung (Workspace) oder OAuth-Token (privates Gmail).",
      },
      webhook: {
        label: "Webhook / API",
        hint: "Formulare, Chatbot, Monitoring",
        connectionTitle: "Webhook / API",
        connectionDescription:
          "Ihre Tools senden JSON an eine geheime URL: jede Sendung erstellt ein Ticket oder ergänzt das ihrer Konversation.",
      },
      "inbound-email": {
        label: "Zugestellte eingehende E-Mail",
        hint: "Mailgun, SendGrid, Postmark, Brevo",
        connectionTitle: "Zugestellte eingehende E-Mail",
        connectionDescription:
          "Ihr E-Mail-Anbieter leitet jede empfangene Nachricht an eine geheime URL weiter: kein Postfach abzurufen.",
      },
      "imap-pop3": {
        label: "IMAP / POP3",
        hint: "Manuelle Einrichtung",
        connectionTitle: "Manuelle IMAP-Verbindung",
        connectionDescription: "Zugangsdaten des zu scannenden Postfachs eingeben.",
      },
      gmail: {
        label: "Gmail",
        hint: "Google-Konto",
        connectionTitle: "Gmail-Verbindung",
        connectionDescription: "Google-Konto per IMAP verbinden.",
        comingSoon: "Demnächst",
      },
      "outlook-com": {
        label: "Outlook.com",
        hint: "Microsoft-Postfach",
        connectionTitle: "Outlook.com-Verbindung",
        connectionDescription: "Persönliches Microsoft-Postfach verbinden.",
        comingSoon: "Demnächst",
      },
      o365: {
        label: "Microsoft 365",
        hint: "Office-365-Mandant",
        connectionTitle: "Microsoft-365-Verbindung",
        connectionDescription: "Office-365-Mandant verbinden.",
        comingSoon: "Demnächst",
      },
      ovh: {
        label: "OVH",
        hint: "OVH / MX Plan Mail",
        connectionTitle: "OVH-Verbindung",
        connectionDescription: "OVH-/MX-Plan-Mail verbinden.",
        comingSoon: "Demnächst",
      },
      exchange: {
        label: "Exchange",
        hint: "Exchange-Server",
        connectionTitle: "Exchange-Verbindung",
        connectionDescription: "Microsoft-Exchange-Server verbinden.",
        comingSoon: "Demnächst",
      },
      yahoo: {
        label: "Yahoo Mail",
        hint: "Yahoo-Konto",
        connectionTitle: "Yahoo-Mail-Verbindung",
        connectionDescription: "Yahoo-Konto verbinden.",
        comingSoon: "Demnächst",
      },
      icloud: {
        label: "iCloud Mail",
        hint: "Apple-Konto",
        connectionTitle: "iCloud-Mail-Verbindung",
        connectionDescription: "Apple-iCloud-Konto verbinden.",
        comingSoon: "Demnächst",
      },
      zoho: {
        label: "Zoho Mail",
        hint: "Zoho-Konto",
        connectionTitle: "Zoho-Mail-Verbindung",
        connectionDescription: "Zoho-Mail-Konto verbinden.",
        comingSoon: "Demnächst",
      },
      "proton-mail": {
        label: "Proton Mail",
        hint: "Über Proton Bridge",
        connectionTitle: "Proton-Mail-Verbindung",
        connectionDescription: "Über Proton Bridge (lokales IMAP) verbinden.",
        comingSoon: "Demnächst",
      },
    },
    collectorFormSections: {
      provider: {
        label: "Postfachtyp",
        description: "Mail-Anbieter wählen",
      },
      connection: {
        label: "Verbindung",
        description: "Zugangsdaten und Server",
      },
      ingestion: {
        label: "Aufnahme",
        description: "Ordner und Intervall",
      },
    },
    ingestionRuleFormSections: {
      general: {
        label: "Einstellungen",
        description: "Name, Aktion und Status",
      },
      criteria: {
        label: "Kriterien",
        description: "Übereinstimmungsbedingungen",
      },
    },
    ruleActions: {
      create_ticket_support: {
        label: "Support-Ticket erstellen",
      },
      create_ticket_services: {
        label: "Dienstleistungs-/Service-Ticket erstellen",
      },
      attach_comment: {
        label: "An bestehendes Ticket anhängen (Antwort)",
      },
      ignore_mail: {
        label: "Ignorieren",
      },
      create_ticket: {
        label: "Support-Ticket erstellen",
      },
    },
    ruleHelpers: {
      allCollectors: "Alle Collectoren",
      deletedCollector: "Collector gelöscht",
    },
    mailCriteria: {
      fields: {
        subject: {
          label: "Betreff",
        },
        body: {
          label: "Inhalt",
        },
        fromAddress: {
          label: "Absender-E-Mail",
        },
        fromName: {
          label: "Absendername",
        },
        fromDomain: {
          label: "Absender-Domain",
        },
        toAddresses: {
          label: "Empfänger (An)",
        },
        ccAddresses: {
          label: "Kopie (Cc)",
        },
        replyToAddress: {
          label: "Reply-To",
        },
        isReply: {
          label: "Antwort / Weiterleitung (RE/FW)",
        },
      },
      operators: {
        contains: {
          label: "enthält",
        },
        not_contains: {
          label: "enthält nicht",
        },
        equals: {
          label: "ist gleich",
        },
        not_equals: {
          label: "ist nicht gleich",
        },
        starts_with: {
          label: "beginnt mit",
        },
        ends_with: {
          label: "endet mit",
        },
        is_empty: {
          label: "ist leer",
        },
        is_not_empty: {
          label: "ist nicht leer",
        },
        in: {
          label: "enthält einen Wert (Liste)",
        },
        not_in: {
          label: "enthält keinen der Werte",
        },
      },
      allEmails: "Alle E-Mails",
      allEmailsNoCriteria: "Alle E-Mails (keine Kriterien)",
      valuePlaceholder: "Vergleichswert",
      listPlaceholder: "wert1, wert2, …",
      isReplyYes: "Ja (RE/FW)",
      isReplyNo: "Nein",
    },
    certOptions: {
      noValidate: "Selbstsignierte Zertifikate akzeptieren",
      validate: "Zertifikat prüfen",
    },
    securityOptions: {
      tls: "TLS (STARTTLS)",
      ssl: "SSL",
      none: "Keine",
    },
    unmatchedMail: {
      leave: {
        label: "Belassen",
        subtitle: "Im Postfach für den nächsten Durchlauf belassen",
      },
      mark_seen: {
        label: "Als gelesen markieren",
        subtitle: "Im Postfach belassen, als gelesen markiert",
      },
      refuse: {
        label: "Ablehnen",
        subtitle: "In Abgelehnte E-Mails verschieben",
      },
    },
    collectorPeek: {
      eyebrow: "Postfach-Vorschau",
      title: "E-Mails im Ordner",
      subtitle: "Prüfen Sie den tatsächlichen Inhalt des IMAP-Ordners.",
      folderLabel: "Ordner",
      unreadOnlyLabel: "Nur ungelesene",
      reload: "Aktualisieren",
      folderMeta: "Ordner {folder}",
      countMeta: "{shown} angezeigt · {total} im Ordner · {unseen} ungelesen",
      loading: "E-Mails werden geladen…",
      empty: "Keine Nachrichten in diesem Ordner mit diesen Filtern.",
      seen: "Gelesen",
      unseen: "Ungelesen",
      footerHint: "Nur Lesezugriff — keine E-Mail wird verändert.",
      loadError: "Die E-Mails des Postfachs konnten nicht gelesen werden.",
    },
  },
  it: {
    tabs: {
      collectors: "Collector",
      "email-ingestion": "Regole di raccolta",
      "mail-collect-options": "Impostazioni",
    },
    common: {
      loading: "Caricamento raccolta mail…",
      loadingShort: "Caricamento…",
      saving: "Salvataggio…",
      save: "Salva",
      close: "Chiudi",
      cancel: "Annulla",
      active: "Attivo",
      inactive: "Inattivo",
      minSuffix: "min",
      collectorFallback: "Collector",
      ruleFallback: "Regola",
      ruleUntitled: "Regola senza nome",
      newRuleName: "Nuova regola",
      proSuffix: " (Pro)",
      browseFolders: "Sfoglia cartelle",
      comingSoon: "Prossimamente",
      notAvailable: "Non disponibile",
      test: "Test",
      addRule: "Aggiungi regola",
      yes: "Sì",
      no: "No",
      value: "Valore",
      field: "Campo",
      operator: "Operatore",
      group: "Gruppo",
      rule: "Regola",
      and: "E",
      or: "O",
      proOnly: "Pro",
    },
    collectors: {
      title: "Caselle mail da raccogliere",
      description:
        "Connessioni IMAP/POP3, frequenza di recupero e log di assorbimento delle email in entrata.",
      addBtn: "Aggiungi collector",
      empty: "Nessun collector configurato",
      columns: {
        name: "NOME",
        server: "SERVER",
        protocol: "PROTOCOLLO",
        folder: "CARTELLA",
        interval: "FREQUENZA",
        active: "ATTIVO",
        collected: "RACCOLTE",
        validated: "ACCETTATE",
        ignored: "IGNORATE",
        logs: "LOG",
        actions: "AZIONI",
      },
      actions: {
        forceFetch: "Forza recupero",
        viewLogs: "Visualizza log",
        edit: "Modifica collector",
        delete: "Elimina collector",
      },
    },
    rules: {
      title: "Smistamento email in entrata",
      description:
        "Regole valutate in ordine per creare un ticket, ignorare un messaggio o collegare una risposta.",
      testBtn: "Test",
      addBtn: "Aggiungi regola",
      empty: "Nessuna regola di raccolta al momento.",
      clickToEdit: "Clicca per modificare la regola",
      moveUp: "Sposta regola su",
      moveDown: "Sposta regola giù",
      delete: "Elimina regola",
      columns: {
        order: "ORDINE",
        name: "NOME",
        collector: "COLLECTOR",
        criteria: "CRITERI",
        action: "AZIONE",
        active: "ATTIVO",
        delete: "ELIM.",
      },
    },
    options: {
      loading: "Caricamento impostazioni…",
      cardTitle: "Impostazioni di raccolta",
      cardDescription:
        "Queste opzioni valgono per tutti i collector. Le regole di raccolta decidono comunque quali email accettare.",
      groups: {
        thread: {
          title: "Elaborazione email",
          description: "Risposte ai ticket e anti-duplicati",
        },
        logs: {
          title: "Registro attività",
          description: "Cronologia visibile nei log di ogni collector",
        },
        filing: {
          title: "Archiviazione delle email",
          description: "Spostamento nelle cartelle Accettate / Rifiutate del collettore",
        },
        unmatched: {
          title: "Senza regola corrispondente",
          description: "Comportamento se nessun criterio di regola corrisponde",
        },
      },
      replyByEmail: {
        label: "Inviare le risposte degli agenti per e-mail",
        hint: "Su un ticket arrivato per e-mail, ogni risposta pubblica va al richiedente nella stessa conversazione. La sua risposta torna nel ticket.",
      },
      threadReplies: {
        label: "Aggiungere le risposte come commenti sul ticket",
        hint: "Esempio: il cliente risponde alla notifica di un ticket. Veritas trova quel ticket e aggiunge la risposta come commento, invece di creare un nuovo ticket.",
      },
      deduplicate: {
        label: "Ignorare le email già trattate",
        hint: "Ogni email ha un identificativo univoco. Se Veritas l'ha già registrata, viene ignorata — evita un secondo ticket se la casella viene scansita di nuovo o il messaggio viene reinviato.",
      },
      orphanReply: {
        label: "Se la risposta non corrisponde ad alcun ticket",
        hintFallback:
          "Caso raro: l'email sembra una risposta, ma Veritas non trova il ticket originale (eliminato, altra casella, ecc.).",
        ariaLabel: "Comportamento se la risposta non corrisponde ad alcun ticket",
      },
      maxLogEntries: {
        label: "Eventi conservati per collector",
        hint: "Oltre questo limite, gli eventi più vecchi vengono eliminati automaticamente.",
        ariaLabel: "Numero massimo di eventi di log per collector",
      },
      footerHint:
        "Promemoria: un'email viene trattata solo se corrisponde a una regola di raccolta attiva. Senza regola non viene creato nulla e il messaggio resta in posta in arrivo.",
      moveOnSuccess: {
        label: "Sposta le email accettate",
        hint: "Dopo ticket creato, commento collegato o regola «ignora» → cartella Email accettate.",
      },
      moveOnReject: {
        label: "Sposta le email rifiutate",
        hint: "Errori, risposte orfane rifiutate, ecc. → cartella Email rifiutate.",
      },
      markSeen: {
        label: "Segna come letta dopo l'elaborazione",
        hint: "Utile se le cartelle di archiviazione non sono configurate, o come ripiego.",
      },
      unmatched: {
        label: "Email senza regola",
        hintFallback:
          "Per impostazione predefinita l'email resta nella casella finché una regola non la gestisce.",
        ariaLabel: "Comportamento se nessuna regola corrisponde",
      },
    },
    orphanReply: {
      ignore: {
        label: "Non fare nulla",
        subtitle: "Lasciare la mail in posta in arrivo, senza creare un ticket",
      },
      refuse: {
        label: "Spostare nei rifiutati",
        subtitle: "Spostare la mail nella cartella « rifiutati » configurata sul collector",
      },
      create_ticket: {
        label: "Crea un ticket",
        subtitle: "Nuovo ticket anche senza conversazione trovata",
      },
    },
    toast: {
      loadError: "Impossibile caricare la configurazione di raccolta mail",
      saveError: "Errore durante il salvataggio",
      saveSuccess: "Impostazioni di raccolta mail salvate",
      ruleSaveError: "Errore durante il salvataggio delle regole di raccolta",
      ruleDeleteError: "Errore durante l'eliminazione della regola",
      ruleTestError: "Errore durante il test delle regole.",
      ruleAdded: "Regola di raccolta aggiunta",
      ruleUpdated: "Regola di raccolta aggiornata",
      ruleDeleted: "Regola di raccolta eliminata",
      imapTestSuccess: "Connessione IMAP riuscita.",
      imapTestError: "Errore durante il test di connessione.",
      imapConnectionFailed: "Connessione IMAP impossibile.",
      forceFetchSuccess: "Recupero forzato: {attached} collegata/e, {ignored} ignorata/e",
      forceFetchError: "Errore durante il recupero forzato.",
      forceFetchFailed: "Recupero forzato impossibile.",
      foldersError: "Errore durante il caricamento delle cartelle.",
      foldersFailed: "Impossibile recuperare le cartelle.",
      emailRequired: "L'indirizzo email è obbligatorio",
      serverRequired: "Il server IMAP è obbligatorio",
      passwordRequired: "La password è obbligatoria",
      collectorSaveError: "Errore durante il salvataggio del collector",
      collectorAdded: "Collector aggiunto",
      collectorUpdated: "Collector aggiornato",
      collectorDeleted: "Collector eliminato",
      collectorDeleteError: "Errore durante l'eliminazione del collector",
      proActionError: "L'azione prestazioni/servizi è riservata a Veritas Pro.",
      rulesTestFailed: "Test delle regole impossibile.",
      passwordRequiredOnLoginChange: "Reinserisci la password: l'identificativo IMAP è cambiato",
    },
    collectorForm: {
      sources: {
        mailboxLabel: "Indirizzo della casella",
        mailboxPlaceholder: "support@vostro-dominio.it",
        mailboxHint:
          "La casella a cui scrivono i clienti. Le risposte degli agenti la usano come indirizzo di risposta.",
        tenantIdLabel: "ID directory (tenant)",
        clientIdLabel: "ID applicazione (client)",
        clientSecretLabel: "Segreto client",
        m365Help:
          'In Entra ID: Registrazioni app › Nuova registrazione, poi Autorizzazioni API › Microsoft Graph › Autorizzazioni applicazione › Mail.ReadWrite, e "Concedi consenso amministratore". Create un segreto in Certificati e segreti.',
        googleAuthLabel: "Accesso",
        googleAuthServiceAccount: "Account di servizio (Workspace)",
        googleAuthOauth: "OAuth (Gmail personale)",
        serviceAccountLabel: "Chiave JSON dell'account di servizio",
        serviceAccountPlaceholder:
          "Incollate il contenuto del file .json scaricato da Google Cloud",
        gmailHelp:
          "Google Cloud: attivate l'API Gmail, create un account di servizio e la sua chiave JSON. Console di amministrazione Workspace › Sicurezza › Controlli API › Delega a livello di dominio: autorizzate il suo ID client per https://www.googleapis.com/auth/gmail.modify.",
        refreshTokenLabel: "Token di aggiornamento (refresh token)",
        oauthClientIdLabel: "ID client OAuth",
        oauthClientSecretLabel: "Segreto client OAuth",
        folderHintGmail: "Etichetta Gmail (INBOX per la posta in arrivo).",
        urlTitle: "URL di ricezione",
        urlPending: "L'URL segreto viene creato al salvataggio del collettore.",
        urlHint: "Tenetelo segreto: chiunque lo conosca può creare ticket.",
        copyUrl: "Copia",
        urlCopied: "URL copiato",
        webhookHelp:
          "Inviate un POST JSON a questo URL. Campi: email (obbligatorio), name, title, description, externalId; threadId e ticketNumber per completare una richiesta esistente; fields per campi liberi; attachments [{ filename, contentType, contentBase64 }].",
        inboundHelp:
          'Mailgun: Routes › Forward verso questo URL. SendGrid: Inbound Parse (spuntate "POST the raw, full MIME message"). Postmark: Inbound webhook. Brevo: Inbound parsing. Gli allegati Brevo non vengono recuperati.',
        replyAddressLabel: "Indirizzo di risposta",
        replyAddressPlaceholder: "support@vostro-dominio.it",
        replyAddressHint:
          "Indirizzo che il cliente vede rispondendo alle e-mail degli agenti. Deve arrivare in un collettore perché la risposta torni al ticket.",
        defaultActionLabel: "Creare un ticket anche senza regola",
        defaultActionHint:
          "Senza una regola di acquisizione corrispondente, il messaggio crea un ticket di supporto invece di essere lasciato da parte.",
      },
      eyebrow: "Raccolta mail",
      createTitle: "Nuovo collector mail",
      editTitle: "Modifica {name}",
      editTitleFallback: "Modifica collector",
      createSubtitle:
        "Scegli la tua posta, poi segui i passaggi per collegare la casella e configurare la raccolta.",
      editSubtitle: "Regola connessione, cartelle scansionate e smistamento post-trattamento.",
      sectionsAria: "Sezioni del collector",
      providerTitle: "Quale servizio di posta usi?",
      providerDesc: "Seleziona il provider.",
      connectionDefaultTitle: "Connessione",
      connectionDefaultDesc: "Inserisci le informazioni richieste di seguito.",
      emailLabel: "Indirizzo email",
      emailPlaceholder: "support@azienda.it",
      passwordLabel: "Password",
      passwordPlaceholder: "••••••••",
      serverLabel: "Server IMAP",
      serverPlaceholder: "imap.azienda.it",
      nameLabel: "Nome visualizzato (opzionale)",
      namePlaceholder: "Nome del collector",
      advancedToggle: "Opzioni avanzate (porta, certificato)",
      portLabel: "Porta IMAP",
      portPlaceholder: "993 (SSL predefinito)",
      certLabel: "Certificato server",
      testingConnection: "Test in corso…",
      testConnection: "Testa connessione",
      ingestionDescBefore:
        "Indica quale cartella scansionare, dove spostare le mail trattate e la frequenza di controllo. I criteri di accettazione si configurano nella scheda ",
      ingestionDescTab: "Regole di raccolta",
      ingestionDescAfter: ".",
      statusLabel: "Collector attivo",
      statusHint: "Disattiva per sospendere la raccolta senza eliminare la configurazione.",
      scanFolderTitle: "1. Cartella da scansionare",
      inboxLabel: "Posta in arrivo",
      inboxPlaceholder: "INBOX",
      moveFolderTitle: "2. Dove spostare le mail trattate",
      moveFolderHint:
        "Lascia vuoto per non spostare il messaggio. Le cartelle devono esistere nella casella.",
      acceptedLabel: "Mail accettate",
      acceptedPlaceholder: "INBOX/Trattate",
      refusedLabel: "Mail rifiutate",
      refusedPlaceholder: "INBOX/Rifiutate",
      behaviorTitle: "3. Comportamento",
      autoIngestLabel: "Crea ticket automaticamente",
      unreadOnlyLabel: "Solo messaggi non letti",
      intervalLabel: "Frequenza di controllo",
      intervalHintOne: "Controllo ogni {minutes} minuto",
      intervalHintMany: "Controllo ogni {minutes} minuti",
      createBtn: "Crea collector",
      nextBtn: "Continua",
      backBtn: "Indietro",
      stepOf: "Passo {current} di {total}",
      moreProviders: "Altri provider",
      hideProviders: "Nascondi altri provider",
      logConnectionSuccess: "Test di connessione riuscito.",
      logConnectionFailed: "Test di connessione fallito: {error}",
      logFoldersSuccess: "Elenco cartelle recuperato dalla casella mail.",
      logFoldersFailed: "Recupero cartelle fallito: {error}",
      unknownError: "errore sconosciuto",
      accountTitle: "Account",
      emailHint:
        "Indirizzo completo della casella da raccogliere (es. support@azienda.it). Per un IMAP interno va bene anche un login breve.",
      passwordHint: "Password della casella o password per le app (Gmail, Microsoft…).",
      passwordKeepPlaceholder: "Lascia vuoto per mantenerla",
      passwordKeepHint: "Lascia vuoto per mantenere la password già salvata.",
      identityTitle: "Casella analizzata",
      identityMissingLogin: "(indirizzo mancante)",
      identityMissingServer: "(server mancante)",
      serverPresetHint: "Server impostato automaticamente in base al provider scelto.",
      securityLabel: "Sicurezza",
      securityHint: "TLS = STARTTLS (porta 143). SSL = TLS implicito (porta 993).",
      connectionStringLabel: "Stringa di connessione",
      connectionStringHint: "Generata automaticamente.",
      peekMailbox: "Vedi le email",
      peekingMailbox: "Caricamento delle email…",
      unreadOnlyHint: "Attivo = ignora i messaggi già letti.",
      footerHint: "Cartelle e frequenza si impostano nelle opzioni avanzate.",
    },
    collectorLogs: {
      eyebrow: "Registro attività",
      title: "Log · {name}",
      subtitle: "Storico connessioni, recuperi ed errori per questo collector.",
      entryOne: "voce",
      entryMany: "voci",
      errorOne: "errore",
      errorMany: "errori",
      emptyTitle: "Nessun log registrato",
      emptyDesc:
        "Gli eventi appariranno qui dopo test di connessione, recuperi forzati o cicli automatici.",
      footerRecent: "Dal più recente al più vecchio",
      footerNone: "Nessuna attività recente",
      levels: {
        success: "OK",
        error: "Err.",
        warning: "Avviso",
        info: "Info",
      },
    },
    collectorFolders: {
      eyebrow: "Casella remota",
      title: "Seleziona una cartella",
      subtitle: "Sfoglia le cartelle disponibili sul server mail connesso.",
      loading: "Caricamento cartelle…",
      empty: "Nessuna cartella trovata. Verifica connessione e credenziali del collector.",
    },
    ingestionRuleForm: {
      eyebrow: "Regole di raccolta",
      createTitle: "Nuova regola di raccolta",
      editTitle: "Modifica {name}",
      editTitleFallback: "Modifica regola",
      createSubtitle:
        "Senza regola attiva, nessuna email viene trattata. Definisci quando e come agire.",
      editSubtitle: "Regola l'azione eseguita quando i criteri corrispondono.",
      sectionsAria: "Sezioni della regola",
      statusLabel: "Regola attiva",
      statusHint: "Solo le regole attive possono attivare un'azione sulle email raccolte.",
      collectorLabel: "Collector interessato",
      collectorAll: "Tutti i collector",
      collectorHint: "Senza regola corrispondente, le email restano in casella senza azione.",
      nameLabel: "Nome regola",
      namePlaceholder: "Es. Supporto generale / Servizi clienti",
      actionLabel: "Azione se corrispondenza",
      proActionHint: "Riservato a Veritas Pro · ticket prestazioni/servizi.",
      criteriaHintBefore:
        "Concatena regole e gruppi con E / O. Senza criteri, la regola si applica a ",
      criteriaHintBold: "tutte le email",
      criteriaHintAfter: ". Le regole sono valutate nell'ordine della tabella admin.",
      criteriaEmpty: "Nessun criterio · tutte le email attiveranno questa azione.",
      addCriterion: "Aggiungi criterio",
      groupElements: "{count} elemento/i",
      groupHint: "Le regole di questo gruppo sono valutate insieme, come tra parentesi.",
      addRuleInGroup: "Regola nel gruppo",
      addSubgroup: "Sottogruppo",
      selectNodeHint: "Seleziona una regola o un gruppo nell'elenco.",
      addRuleBtn: "Aggiungi regola",
      addGroupBtn: "Aggiungi gruppo",
      footerAllEmails: "Criteri: tutte le email",
      footerCriteriaOne: "1 criterio",
      footerCriteriaMany: "{count} criteri",
      createBtn: "Crea regola",
    },
    ingestionRuleTest: {
      eyebrow: "Simulazione",
      title: "Testa regole di raccolta",
      subtitle: "Inserisci un'email fittizia per vedere quale regola verrebbe applicata per prima.",
      collectorLabel: "Simula per collector",
      collectorAll: "Tutti i collector (solo regole globali)",
      fromLabel: "Email mittente",
      fromPlaceholder: "contatto@cliente.it",
      fromNameLabel: "Nome mittente",
      fromNamePlaceholder: "Nome visibile del mittente",
      subjectLabel: "Oggetto mail",
      subjectPlaceholder: "Oggetto mail di test",
      bodyLabel: "Contenuto mail",
      bodyPlaceholder: "Corpo mail di test",
      matchTitle: "Regola applicata: {name}",
      noMatchTitle: "Nessuna regola corrisponde",
      matchSub: "{count} regola/e convalidata/e sul campione testato.",
      noMatchSub: "Nessuna regola attiva valida questa email di test.",
      footerResult: "Risultato basato sulle regole attualmente salvate",
      footerNoTest: "Nessun test avviato",
      testing: "Test in corso…",
      runTest: "Avvia test",
    },
    providers: {
      "m365-graph": {
        label: "Microsoft 365",
        hint: "Consigliato · API Microsoft Graph",
        connectionTitle: "Microsoft 365",
        connectionDescription:
          "Legge la casella tramite Microsoft Graph, senza password né IMAP: basta un'app Entra ID con l'autorizzazione Mail.ReadWrite (applicazione).",
      },
      "gmail-api": {
        label: "Gmail / Google Workspace",
        hint: "API Gmail",
        connectionTitle: "Gmail / Google Workspace",
        connectionDescription:
          "Legge la casella tramite l'API Gmail: account di servizio con delega a livello di dominio (Workspace) o token OAuth (Gmail personale).",
      },
      webhook: {
        label: "Webhook / API",
        hint: "Moduli, chatbot, monitoraggio",
        connectionTitle: "Webhook / API",
        connectionDescription:
          "I vostri strumenti inviano un JSON a un URL segreto: ogni invio crea un ticket o completa quello della sua conversazione.",
      },
      "inbound-email": {
        label: "E-mail in arrivo inoltrata",
        hint: "Mailgun, SendGrid, Postmark, Brevo",
        connectionTitle: "E-mail in arrivo inoltrata",
        connectionDescription:
          "Il vostro provider e-mail inoltra ogni messaggio ricevuto a un URL segreto: nessuna casella da controllare.",
      },
      "imap-pop3": {
        label: "IMAP / POP3",
        hint: "Configurazione manuale",
        connectionTitle: "Connessione IMAP manuale",
        connectionDescription: "Inserisci le credenziali della casella da scansionare.",
      },
      gmail: {
        label: "Gmail",
        hint: "Account Google",
        connectionTitle: "Connessione Gmail",
        connectionDescription: "Connessione account Google via IMAP.",
        comingSoon: "Prossimamente",
      },
      "outlook-com": {
        label: "Outlook.com",
        hint: "Casella Microsoft",
        connectionTitle: "Connessione Outlook.com",
        connectionDescription: "Connessione casella Microsoft personale.",
        comingSoon: "Prossimamente",
      },
      o365: {
        label: "Microsoft 365",
        hint: "Tenant Office 365",
        connectionTitle: "Connessione Microsoft 365",
        connectionDescription: "Connessione tenant Office 365.",
        comingSoon: "Prossimamente",
      },
      ovh: {
        label: "OVH",
        hint: "Mail OVH / MX Plan",
        connectionTitle: "Connessione OVH",
        connectionDescription: "Connessione mail OVH / MX Plan.",
        comingSoon: "Prossimamente",
      },
      exchange: {
        label: "Exchange",
        hint: "Server Exchange",
        connectionTitle: "Connessione Exchange",
        connectionDescription: "Connessione server Microsoft Exchange.",
        comingSoon: "Prossimamente",
      },
      yahoo: {
        label: "Yahoo Mail",
        hint: "Account Yahoo",
        connectionTitle: "Connessione Yahoo Mail",
        connectionDescription: "Connessione account Yahoo.",
        comingSoon: "Prossimamente",
      },
      icloud: {
        label: "iCloud Mail",
        hint: "Account Apple",
        connectionTitle: "Connessione iCloud Mail",
        connectionDescription: "Connessione account Apple iCloud.",
        comingSoon: "Prossimamente",
      },
      zoho: {
        label: "Zoho Mail",
        hint: "Account Zoho",
        connectionTitle: "Connessione Zoho Mail",
        connectionDescription: "Connessione account Zoho Mail.",
        comingSoon: "Prossimamente",
      },
      "proton-mail": {
        label: "Proton Mail",
        hint: "Via Proton Bridge",
        connectionTitle: "Connessione Proton Mail",
        connectionDescription: "Connessione via Proton Bridge (IMAP locale).",
        comingSoon: "Prossimamente",
      },
    },
    collectorFormSections: {
      provider: {
        label: "Tipo casella",
        description: "Scegli la tua posta",
      },
      connection: {
        label: "Connessione",
        description: "Credenziali e server",
      },
      ingestion: {
        label: "Assorbimento",
        description: "Cartelle e frequenza",
      },
    },
    ingestionRuleFormSections: {
      general: {
        label: "Impostazioni",
        description: "Nome, azione e stato",
      },
      criteria: {
        label: "Criteri",
        description: "Condizioni di corrispondenza",
      },
    },
    ruleActions: {
      create_ticket_support: {
        label: "Crea ticket supporto",
      },
      create_ticket_services: {
        label: "Crea ticket prestazioni / servizi",
      },
      attach_comment: {
        label: "Collega a ticket esistente (risposta)",
      },
      ignore_mail: {
        label: "Ignora",
      },
      create_ticket: {
        label: "Crea ticket supporto",
      },
    },
    ruleHelpers: {
      allCollectors: "Tutti i collector",
      deletedCollector: "Collector eliminato",
    },
    mailCriteria: {
      fields: {
        subject: {
          label: "Oggetto",
        },
        body: {
          label: "Contenuto",
        },
        fromAddress: {
          label: "Email mittente",
        },
        fromName: {
          label: "Nome mittente",
        },
        fromDomain: {
          label: "Dominio mittente",
        },
        toAddresses: {
          label: "Destinatari (A)",
        },
        ccAddresses: {
          label: "Copia (Cc)",
        },
        replyToAddress: {
          label: "Reply-To",
        },
        isReply: {
          label: "Risposta / inoltro (RE/FW)",
        },
      },
      operators: {
        contains: {
          label: "contiene",
        },
        not_contains: {
          label: "non contiene",
        },
        equals: {
          label: "è uguale a",
        },
        not_equals: {
          label: "non è uguale a",
        },
        starts_with: {
          label: "inizia con",
        },
        ends_with: {
          label: "termina con",
        },
        is_empty: {
          label: "è vuoto",
        },
        is_not_empty: {
          label: "non è vuoto",
        },
        in: {
          label: "contiene uno dei valori (lista)",
        },
        not_in: {
          label: "non contiene nessuno dei valori",
        },
      },
      allEmails: "Tutte le email",
      allEmailsNoCriteria: "Tutte le email (nessun criterio)",
      valuePlaceholder: "Valore da confrontare",
      listPlaceholder: "valore1, valore2, …",
      isReplyYes: "Sì (RE/FW)",
      isReplyNo: "No",
    },
    certOptions: {
      noValidate: "Accetta certificati autofirmati",
      validate: "Verifica certificato",
    },
    securityOptions: {
      tls: "TLS (STARTTLS)",
      ssl: "SSL",
      none: "Nessuna",
    },
    unmatchedMail: {
      leave: {
        label: "Lascia",
        subtitle: "Resta nella casella per il prossimo passaggio",
      },
      mark_seen: {
        label: "Segna come letta",
        subtitle: "Resta nella casella, segnata come letta",
      },
      refuse: {
        label: "Rifiuta",
        subtitle: "Sposta in Email rifiutate",
      },
    },
    collectorPeek: {
      eyebrow: "Anteprima casella",
      title: "Email della cartella",
      subtitle: "Verifica il contenuto reale della cartella IMAP.",
      folderLabel: "Cartella",
      unreadOnlyLabel: "Solo non lette",
      reload: "Aggiorna",
      folderMeta: "Cartella {folder}",
      countMeta: "{shown} mostrate · {total} nella cartella · {unseen} non lette",
      loading: "Caricamento delle email…",
      empty: "Nessun messaggio in questa cartella con questi filtri.",
      seen: "Letta",
      unseen: "Non letta",
      footerHint: "Sola lettura — nessuna email viene modificata.",
      loadError: "Impossibile leggere le email della casella.",
    },
  },
  es: {
    tabs: {
      collectors: "Colectores",
      "email-ingestion": "Reglas de recogida",
      "mail-collect-options": "Ajustes",
    },
    common: {
      loading: "Cargando recogida de correo…",
      loadingShort: "Cargando…",
      saving: "Guardando…",
      save: "Guardar",
      close: "Cerrar",
      cancel: "Cancelar",
      active: "Activo",
      inactive: "Inactivo",
      minSuffix: "min",
      collectorFallback: "Colector",
      ruleFallback: "Regla",
      ruleUntitled: "Regla sin nombre",
      newRuleName: "Nueva regla",
      proSuffix: " (Pro)",
      browseFolders: "Explorar carpetas",
      comingSoon: "Próximamente",
      notAvailable: "No disponible",
      test: "Probar",
      addRule: "Añadir regla",
      yes: "Sí",
      no: "No",
      value: "Valor",
      field: "Campo",
      operator: "Operador",
      group: "Grupo",
      rule: "Regla",
      and: "Y",
      or: "O",
      proOnly: "Pro",
    },
    collectors: {
      title: "Buzones a recoger",
      description:
        "Conexiones IMAP/POP3, frecuencia de recuperación y registros de absorción de correos entrantes.",
      addBtn: "Añadir colector",
      empty: "Ningún colector configurado",
      columns: {
        name: "NOMBRE",
        server: "SERVIDOR",
        protocol: "PROTOCOLO",
        folder: "CARPETA",
        interval: "FRECUENCIA",
        active: "ACTIVO",
        collected: "RECOGIDOS",
        validated: "ACEPTADOS",
        ignored: "IGNORADOS",
        logs: "LOGS",
        actions: "ACCIONES",
      },
      actions: {
        forceFetch: "Forzar recuperación",
        viewLogs: "Ver logs",
        edit: "Editar colector",
        delete: "Eliminar colector",
      },
    },
    rules: {
      title: "Clasificación de correos entrantes",
      description:
        "Reglas evaluadas en orden para crear un ticket, ignorar un mensaje o adjuntar una respuesta.",
      testBtn: "Probar",
      addBtn: "Añadir regla",
      empty: "Ninguna regla de recogida por el momento.",
      clickToEdit: "Clic para editar la regla",
      moveUp: "Subir regla",
      moveDown: "Bajar regla",
      delete: "Eliminar regla",
      columns: {
        order: "ORDEN",
        name: "NOMBRE",
        collector: "COLECTOR",
        criteria: "CRITERIOS",
        action: "ACCIÓN",
        active: "ACTIVO",
        delete: "ELIM.",
      },
    },
    options: {
      loading: "Cargando ajustes…",
      cardTitle: "Ajustes de recogida",
      cardDescription:
        "Estas opciones se aplican a todos los colectores. Las reglas de recogida siguen decidiendo qué correos se aceptan.",
      groups: {
        thread: {
          title: "Procesamiento de correos",
          description: "Respuestas a tickets y anti-duplicados",
        },
        logs: {
          title: "Registro de actividad",
          description: "Historial visible en los logs de cada colector",
        },
        filing: {
          title: "Clasificación de los correos",
          description: "Mover a las carpetas Aceptados / Rechazados del colector",
        },
        unmatched: {
          title: "Sin regla coincidente",
          description: "Comportamiento si ningún criterio de regla coincide",
        },
      },
      replyByEmail: {
        label: "Enviar las respuestas de los agentes por correo",
        hint: "En un ticket llegado por correo, cada respuesta pública va al solicitante en el mismo hilo. Su respuesta vuelve al ticket.",
      },
      threadReplies: {
        label: "Añadir las respuestas como comentarios en el ticket",
        hint: "Ejemplo: el cliente responde a la notificación de un ticket. Veritas encuentra ese ticket y añade la respuesta como comentario, en lugar de crear uno nuevo.",
      },
      deduplicate: {
        label: "Ignorar correos ya procesados",
        hint: "Cada correo tiene un identificador único. Si Veritas ya lo registró, se ignora — útil para evitar un segundo ticket si se vuelve a escanear la bandeja o se reenvía el mensaje.",
      },
      orphanReply: {
        label: "Si la respuesta no corresponde a ningún ticket",
        hintFallback:
          "Caso raro: el correo parece una respuesta, pero Veritas no encuentra el ticket original (eliminado, otra bandeja, etc.).",
        ariaLabel: "Comportamiento si la respuesta no corresponde a ningún ticket",
      },
      maxLogEntries: {
        label: "Eventos conservados por colector",
        hint: "Más allá de este límite, los eventos más antiguos se eliminan automáticamente.",
        ariaLabel: "Número máximo de eventos de registro por colector",
      },
      footerHint:
        "Recordatorio: un correo solo se procesa si coincide con una regla de recogida activa. Sin regla no se crea nada y el mensaje permanece en la bandeja.",
      moveOnSuccess: {
        label: "Mover los correos aceptados",
        hint: "Tras crear el ticket, adjuntar un comentario o aplicar la regla «ignorar» → carpeta Correos aceptados.",
      },
      moveOnReject: {
        label: "Mover los correos rechazados",
        hint: "Errores, respuestas huérfanas rechazadas, etc. → carpeta Correos rechazados.",
      },
      markSeen: {
        label: "Marcar como leído tras el procesamiento",
        hint: "Útil si las carpetas de clasificación no están configuradas, o como respaldo.",
      },
      unmatched: {
        label: "Correo sin regla",
        hintFallback: "Por defecto el correo permanece en el buzón hasta que una regla lo procese.",
        ariaLabel: "Comportamiento si ninguna regla coincide",
      },
    },
    orphanReply: {
      ignore: {
        label: "No hacer nada",
        subtitle: "Dejar el correo en la bandeja, sin crear un ticket",
      },
      refuse: {
        label: "Clasificar como rechazado",
        subtitle: "Mover el correo a la carpeta de rechazados configurada en el colector",
      },
      create_ticket: {
        label: "Crear un ticket",
        subtitle: "Nuevo ticket aunque no se encuentre el hilo",
      },
    },
    toast: {
      loadError: "No se pudo cargar la configuración de recogida de correo",
      saveError: "Error al guardar",
      saveSuccess: "Ajustes de recogida de correo guardados",
      ruleSaveError: "Error al guardar las reglas de recogida",
      ruleDeleteError: "Error al eliminar la regla",
      ruleTestError: "Error al probar las reglas.",
      ruleAdded: "Regla de recogida añadida",
      ruleUpdated: "Regla de recogida actualizada",
      ruleDeleted: "Regla de recogida eliminada",
      imapTestSuccess: "Conexión IMAP correcta.",
      imapTestError: "Error al probar la conexión.",
      imapConnectionFailed: "Conexión IMAP imposible.",
      forceFetchSuccess: "Recuperación forzada: {attached} vinculado(s), {ignored} ignorado(s)",
      forceFetchError: "Error durante la recuperación forzada.",
      forceFetchFailed: "Recuperación forzada imposible.",
      foldersError: "Error al cargar las carpetas.",
      foldersFailed: "No se pudieron recuperar las carpetas.",
      emailRequired: "La dirección de correo es obligatoria",
      serverRequired: "El servidor IMAP es obligatorio",
      passwordRequired: "La contraseña es obligatoria",
      collectorSaveError: "Error al guardar el colector",
      collectorAdded: "Colector añadido",
      collectorUpdated: "Colector actualizado",
      collectorDeleted: "Colector eliminado",
      collectorDeleteError: "Error al eliminar el colector",
      proActionError: "La acción de prestaciones/servicios está reservada a Veritas Pro.",
      rulesTestFailed: "Prueba de reglas imposible.",
      passwordRequiredOnLoginChange:
        "Vuelve a introducir la contraseña: el identificador IMAP ha cambiado",
    },
    collectorForm: {
      sources: {
        mailboxLabel: "Dirección del buzón",
        mailboxPlaceholder: "soporte@su-dominio.es",
        mailboxHint:
          "El buzón al que escriben los clientes. Las respuestas de los agentes lo usan como dirección de respuesta.",
        tenantIdLabel: "ID del directorio (tenant)",
        clientIdLabel: "ID de la aplicación (cliente)",
        clientSecretLabel: "Secreto de cliente",
        m365Help:
          'En Entra ID: Registros de aplicaciones › Nuevo registro, luego Permisos de API › Microsoft Graph › Permisos de aplicación › Mail.ReadWrite, y "Conceder consentimiento de administrador". Cree un secreto en Certificados y secretos.',
        googleAuthLabel: "Conexión",
        googleAuthServiceAccount: "Cuenta de servicio (Workspace)",
        googleAuthOauth: "OAuth (Gmail personal)",
        serviceAccountLabel: "Clave JSON de la cuenta de servicio",
        serviceAccountPlaceholder:
          "Pegue el contenido del archivo .json descargado de Google Cloud",
        gmailHelp:
          "Google Cloud: active la API de Gmail, cree una cuenta de servicio y su clave JSON. Consola de administración de Workspace › Seguridad › Controles de API › Delegación de todo el dominio: autorice su ID de cliente para https://www.googleapis.com/auth/gmail.modify.",
        refreshTokenLabel: "Token de actualización (refresh token)",
        oauthClientIdLabel: "ID de cliente OAuth",
        oauthClientSecretLabel: "Secreto de cliente OAuth",
        folderHintGmail: "Etiqueta de Gmail (INBOX para la bandeja de entrada).",
        urlTitle: "URL de recepción",
        urlPending: "La URL secreta se crea al guardar el colector.",
        urlHint: "Manténgala en secreto: cualquiera que la conozca puede crear tickets.",
        copyUrl: "Copiar",
        urlCopied: "URL copiada",
        webhookHelp:
          "Envíe un POST JSON a esta URL. Campos: email (obligatorio), name, title, description, externalId; threadId y ticketNumber para completar una solicitud existente; fields para campos libres; attachments [{ filename, contentType, contentBase64 }].",
        inboundHelp:
          'Mailgun: Routes › Forward a esta URL. SendGrid: Inbound Parse (marque "POST the raw, full MIME message"). Postmark: Inbound webhook. Brevo: Inbound parsing. Los adjuntos de Brevo no se recuperan.',
        replyAddressLabel: "Dirección de respuesta",
        replyAddressPlaceholder: "soporte@su-dominio.es",
        replyAddressHint:
          "Dirección que ve el cliente al responder a los correos de los agentes. Debe llegar a un colector para que la respuesta vuelva al ticket.",
        defaultActionLabel: "Crear un ticket aunque no haya regla",
        defaultActionHint:
          "Sin una regla de ingesta que coincida, el mensaje crea un ticket de soporte en lugar de quedar apartado.",
      },
      eyebrow: "Recogida de correo",
      createTitle: "Nuevo colector de correo",
      editTitle: "Editar {name}",
      editTitleFallback: "Editar colector",
      createSubtitle:
        "Elija su proveedor de correo y siga los pasos para conectar el buzón y configurar la recogida.",
      editSubtitle:
        "Ajuste la conexión, las carpetas escaneadas y el enrutamiento posterior al tratamiento.",
      sectionsAria: "Secciones del colector",
      providerTitle: "¿Qué servicio de correo utiliza?",
      providerDesc: "Seleccione su proveedor.",
      connectionDefaultTitle: "Conexión",
      connectionDefaultDesc: "Introduzca la información solicitada a continuación.",
      emailLabel: "Dirección de correo",
      emailPlaceholder: "support@empresa.es",
      passwordLabel: "Contraseña",
      passwordPlaceholder: "••••••••",
      serverLabel: "Servidor IMAP",
      serverPlaceholder: "imap.empresa.es",
      nameLabel: "Nombre visible (opcional)",
      namePlaceholder: "Nombre del colector",
      advancedToggle: "Opciones avanzadas (puerto, certificado)",
      portLabel: "Puerto IMAP",
      portPlaceholder: "993 (SSL por defecto)",
      certLabel: "Certificado del servidor",
      testingConnection: "Prueba en curso…",
      testConnection: "Probar conexión",
      ingestionDescBefore:
        "Indique qué carpeta escanear, dónde mover los correos tratados y la frecuencia de comprobación. Los criterios de aceptación se configuran en la pestaña ",
      ingestionDescTab: "Reglas de recogida",
      ingestionDescAfter: ".",
      statusLabel: "Colector activo",
      statusHint: "Desactive para suspender la recogida sin eliminar la configuración.",
      scanFolderTitle: "1. Carpeta a escanear",
      inboxLabel: "Bandeja de entrada",
      inboxPlaceholder: "INBOX",
      moveFolderTitle: "2. Dónde mover los correos tratados",
      moveFolderHint:
        "Deje vacío para no mover el mensaje. Las carpetas deben existir en el buzón.",
      acceptedLabel: "Correos aceptados",
      acceptedPlaceholder: "INBOX/Tratados",
      refusedLabel: "Correos rechazados",
      refusedPlaceholder: "INBOX/Rechazados",
      behaviorTitle: "3. Comportamiento",
      autoIngestLabel: "Crear tickets automáticamente",
      unreadOnlyLabel: "Solo mensajes no leídos",
      intervalLabel: "Frecuencia de comprobación",
      intervalHintOne: "Comprobación cada {minutes} minuto",
      intervalHintMany: "Comprobación cada {minutes} minutos",
      createBtn: "Crear colector",
      nextBtn: "Continuar",
      backBtn: "Volver",
      stepOf: "Paso {current} de {total}",
      moreProviders: "Otros proveedores",
      hideProviders: "Ocultar otros proveedores",
      logConnectionSuccess: "Prueba de conexión correcta.",
      logConnectionFailed: "Prueba de conexión fallida: {error}",
      logFoldersSuccess: "Lista de carpetas recuperada del buzón.",
      logFoldersFailed: "Recuperación de carpetas fallida: {error}",
      unknownError: "error desconocido",
      accountTitle: "Cuenta",
      emailHint:
        "Dirección completa del buzón que se recoge (p. ej. soporte@empresa.es). Para un IMAP propio también sirve un login corto.",
      passwordHint: "Contraseña del buzón o contraseña de aplicación (Gmail, Microsoft…).",
      passwordKeepPlaceholder: "Dejar vacío para conservarla",
      passwordKeepHint: "Déjalo vacío para conservar la contraseña ya guardada.",
      identityTitle: "Buzón analizado",
      identityMissingLogin: "(falta la dirección)",
      identityMissingServer: "(falta el servidor)",
      serverPresetHint: "Servidor definido automáticamente según el proveedor elegido.",
      securityLabel: "Seguridad",
      securityHint: "TLS = STARTTLS (puerto 143). SSL = TLS implícito (puerto 993).",
      connectionStringLabel: "Cadena de conexión",
      connectionStringHint: "Generada automáticamente.",
      peekMailbox: "Ver los correos",
      peekingMailbox: "Cargando correos…",
      unreadOnlyHint: "Activado = omite los mensajes ya leídos.",
      footerHint: "Las carpetas y la frecuencia se ajustan en las opciones avanzadas.",
    },
    collectorLogs: {
      eyebrow: "Registro de actividad",
      title: "Logs · {name}",
      subtitle: "Historial de conexiones, recuperaciones y errores de este colector.",
      entryOne: "entrada",
      entryMany: "entradas",
      errorOne: "error",
      errorMany: "errores",
      emptyTitle: "Ningún log registrado",
      emptyDesc:
        "Los eventos aparecerán aquí tras pruebas de conexión, recuperaciones forzadas o ciclos automáticos.",
      footerRecent: "Del más reciente al más antiguo",
      footerNone: "Ninguna actividad reciente",
      levels: {
        success: "OK",
        error: "Err.",
        warning: "Alerta",
        info: "Info",
      },
    },
    collectorFolders: {
      eyebrow: "Buzón remoto",
      title: "Seleccionar una carpeta",
      subtitle: "Explore las carpetas disponibles en el servidor de correo conectado.",
      loading: "Cargando carpetas…",
      empty: "Ninguna carpeta encontrada. Verifique la conexión y las credenciales del colector.",
    },
    ingestionRuleForm: {
      eyebrow: "Reglas de recogida",
      createTitle: "Nueva regla de recogida",
      editTitle: "Editar {name}",
      editTitleFallback: "Editar regla",
      createSubtitle: "Sin regla activa, ningún correo se procesa. Defina cuándo y cómo actuar.",
      editSubtitle: "Ajuste la acción ejecutada cuando los criterios coinciden.",
      sectionsAria: "Secciones de la regla",
      statusLabel: "Regla activa",
      statusHint: "Solo las reglas activas pueden activar una acción sobre los correos recogidos.",
      collectorLabel: "Colector afectado",
      collectorAll: "Todos los colectores",
      collectorHint: "Sin regla correspondiente, los correos permanecen en el buzón sin acción.",
      nameLabel: "Nombre de la regla",
      namePlaceholder: "Ej. Soporte general / Servicios clientes",
      actionLabel: "Acción si coincide",
      proActionHint: "Reservado a Veritas Pro · ticket prestaciones/servicios.",
      criteriaHintBefore:
        "Encadene reglas y grupos con Y / O. Sin criterios, la regla se aplica a ",
      criteriaHintBold: "todos los correos",
      criteriaHintAfter: ". Las reglas se evalúan en el orden de la tabla admin.",
      criteriaEmpty: "Sin criterios · todos los correos activarán esta acción.",
      addCriterion: "Añadir criterio",
      groupElements: "{count} elemento(s)",
      groupHint: "Las reglas de este grupo se evalúan juntas, como entre paréntesis.",
      addRuleInGroup: "Regla en el grupo",
      addSubgroup: "Subgrupo",
      selectNodeHint: "Seleccione una regla o un grupo en la lista.",
      addRuleBtn: "Añadir regla",
      addGroupBtn: "Añadir grupo",
      footerAllEmails: "Criterios: todos los correos",
      footerCriteriaOne: "1 criterio",
      footerCriteriaMany: "{count} criterios",
      createBtn: "Crear regla",
    },
    ingestionRuleTest: {
      eyebrow: "Simulación",
      title: "Probar reglas de recogida",
      subtitle: "Introduzca un correo ficticio para ver qué regla se aplicaría en primer lugar.",
      collectorLabel: "Simular para el colector",
      collectorAll: "Todos los colectores (solo reglas globales)",
      fromLabel: "Correo del remitente",
      fromPlaceholder: "contacto@cliente.es",
      fromNameLabel: "Nombre del remitente",
      fromNamePlaceholder: "Nombre visible del remitente",
      subjectLabel: "Asunto del correo",
      subjectPlaceholder: "Asunto del correo de prueba",
      bodyLabel: "Contenido del correo",
      bodyPlaceholder: "Cuerpo del correo de prueba",
      matchTitle: "Regla aplicada: {name}",
      noMatchTitle: "Ninguna regla coincide",
      matchSub: "{count} regla(s) validada(s) en la muestra de prueba.",
      noMatchSub: "Ninguna regla activa valida este correo de prueba.",
      footerResult: "Resultado basado en las reglas guardadas actualmente",
      footerNoTest: "Ninguna prueba iniciada",
      testing: "Prueba en curso…",
      runTest: "Iniciar prueba",
    },
    providers: {
      "m365-graph": {
        label: "Microsoft 365",
        hint: "Recomendado · API Microsoft Graph",
        connectionTitle: "Microsoft 365",
        connectionDescription:
          "Lee el buzón mediante Microsoft Graph, sin contraseña ni IMAP: basta una aplicación de Entra ID con el permiso Mail.ReadWrite (aplicación).",
      },
      "gmail-api": {
        label: "Gmail / Google Workspace",
        hint: "API de Gmail",
        connectionTitle: "Gmail / Google Workspace",
        connectionDescription:
          "Lee el buzón mediante la API de Gmail: cuenta de servicio con delegación de todo el dominio (Workspace) o token OAuth (Gmail personal).",
      },
      webhook: {
        label: "Webhook / API",
        hint: "Formularios, chatbot, supervisión",
        connectionTitle: "Webhook / API",
        connectionDescription:
          "Sus herramientas envían un JSON a una URL secreta: cada envío crea un ticket o completa el de su conversación.",
      },
      "inbound-email": {
        label: "Correo entrante reenviado",
        hint: "Mailgun, SendGrid, Postmark, Brevo",
        connectionTitle: "Correo entrante reenviado",
        connectionDescription:
          "Su proveedor de correo reenvía cada mensaje recibido a una URL secreta: no hay buzón que consultar.",
      },
      "imap-pop3": {
        label: "IMAP / POP3",
        hint: "Configuración manual",
        connectionTitle: "Conexión IMAP manual",
        connectionDescription: "Introduzca las credenciales del buzón a escanear.",
      },
      gmail: {
        label: "Gmail",
        hint: "Cuenta Google",
        connectionTitle: "Conexión Gmail",
        connectionDescription: "Conexión de cuenta Google vía IMAP.",
        comingSoon: "Próximamente",
      },
      "outlook-com": {
        label: "Outlook.com",
        hint: "Buzón Microsoft",
        connectionTitle: "Conexión Outlook.com",
        connectionDescription: "Conexión de buzón Microsoft personal.",
        comingSoon: "Próximamente",
      },
      o365: {
        label: "Microsoft 365",
        hint: "Tenant Office 365",
        connectionTitle: "Conexión Microsoft 365",
        connectionDescription: "Conexión al tenant Office 365.",
        comingSoon: "Próximamente",
      },
      ovh: {
        label: "OVH",
        hint: "Correo OVH / MX Plan",
        connectionTitle: "Conexión OVH",
        connectionDescription: "Conexión al correo OVH / MX Plan.",
        comingSoon: "Próximamente",
      },
      exchange: {
        label: "Exchange",
        hint: "Servidor Exchange",
        connectionTitle: "Conexión Exchange",
        connectionDescription: "Conexión al servidor Microsoft Exchange.",
        comingSoon: "Próximamente",
      },
      yahoo: {
        label: "Yahoo Mail",
        hint: "Cuenta Yahoo",
        connectionTitle: "Conexión Yahoo Mail",
        connectionDescription: "Conexión de cuenta Yahoo.",
        comingSoon: "Próximamente",
      },
      icloud: {
        label: "iCloud Mail",
        hint: "Cuenta Apple",
        connectionTitle: "Conexión iCloud Mail",
        connectionDescription: "Conexión de cuenta Apple iCloud.",
        comingSoon: "Próximamente",
      },
      zoho: {
        label: "Zoho Mail",
        hint: "Cuenta Zoho",
        connectionTitle: "Conexión Zoho Mail",
        connectionDescription: "Conexión de cuenta Zoho Mail.",
        comingSoon: "Próximamente",
      },
      "proton-mail": {
        label: "Proton Mail",
        hint: "Vía Proton Bridge",
        connectionTitle: "Conexión Proton Mail",
        connectionDescription: "Conexión vía Proton Bridge (IMAP local).",
        comingSoon: "Próximamente",
      },
    },
    collectorFormSections: {
      provider: {
        label: "Tipo de buzón",
        description: "Elija su correo",
      },
      connection: {
        label: "Conexión",
        description: "Credenciales y servidor",
      },
      ingestion: {
        label: "Absorción",
        description: "Carpetas y frecuencia",
      },
    },
    ingestionRuleFormSections: {
      general: {
        label: "Ajustes",
        description: "Nombre, acción y estado",
      },
      criteria: {
        label: "Criterios",
        description: "Condiciones de coincidencia",
      },
    },
    ruleActions: {
      create_ticket_support: {
        label: "Crear ticket de soporte",
      },
      create_ticket_services: {
        label: "Crear ticket de prestaciones / servicios",
      },
      attach_comment: {
        label: "Adjuntar a ticket existente (respuesta)",
      },
      ignore_mail: {
        label: "Ignorar",
      },
      create_ticket: {
        label: "Crear ticket de soporte",
      },
    },
    ruleHelpers: {
      allCollectors: "Todos los colectores",
      deletedCollector: "Colector eliminado",
    },
    mailCriteria: {
      fields: {
        subject: {
          label: "Asunto",
        },
        body: {
          label: "Contenido",
        },
        fromAddress: {
          label: "Correo remitente",
        },
        fromName: {
          label: "Nombre remitente",
        },
        fromDomain: {
          label: "Dominio remitente",
        },
        toAddresses: {
          label: "Destinatarios (Para)",
        },
        ccAddresses: {
          label: "Copia (Cc)",
        },
        replyToAddress: {
          label: "Reply-To",
        },
        isReply: {
          label: "Respuesta / reenvío (RE/FW)",
        },
      },
      operators: {
        contains: {
          label: "contiene",
        },
        not_contains: {
          label: "no contiene",
        },
        equals: {
          label: "es igual a",
        },
        not_equals: {
          label: "no es igual a",
        },
        starts_with: {
          label: "empieza por",
        },
        ends_with: {
          label: "termina en",
        },
        is_empty: {
          label: "está vacío",
        },
        is_not_empty: {
          label: "no está vacío",
        },
        in: {
          label: "contiene uno de los valores (lista)",
        },
        not_in: {
          label: "no contiene ninguno de los valores",
        },
      },
      allEmails: "Todos los correos",
      allEmailsNoCriteria: "Todos los correos (sin criterios)",
      valuePlaceholder: "Valor a comparar",
      listPlaceholder: "valor1, valor2, …",
      isReplyYes: "Sí (RE/FW)",
      isReplyNo: "No",
    },
    certOptions: {
      noValidate: "Aceptar certificados autofirmados",
      validate: "Verificar certificado",
    },
    securityOptions: {
      tls: "TLS (STARTTLS)",
      ssl: "SSL",
      none: "Ninguna",
    },
    unmatchedMail: {
      leave: {
        label: "Dejar",
        subtitle: "Permanece en el buzón para la próxima pasada",
      },
      mark_seen: {
        label: "Marcar como leído",
        subtitle: "Permanece en el buzón, marcado como leído",
      },
      refuse: {
        label: "Rechazar",
        subtitle: "Mover a Correos rechazados",
      },
    },
    collectorPeek: {
      eyebrow: "Vista previa del buzón",
      title: "Correos de la carpeta",
      subtitle: "Comprueba el contenido real de la carpeta IMAP.",
      folderLabel: "Carpeta",
      unreadOnlyLabel: "Solo no leídos",
      reload: "Actualizar",
      folderMeta: "Carpeta {folder}",
      countMeta: "{shown} mostrados · {total} en la carpeta · {unseen} no leídos",
      loading: "Cargando correos…",
      empty: "No hay mensajes en esta carpeta con estos filtros.",
      seen: "Leído",
      unseen: "No leído",
      footerHint: "Solo lectura — no se modifica ningún correo.",
      loadError: "No se pudieron leer los correos del buzón.",
    },
  },
};
export const getAdminMailCollectCopy = createLocaleGetter(ADMIN_MAIL_COLLECT_COPY);
export function getLocalizedCollectorProviders(copy) {
  return COLLECTOR_PROVIDER_PRESETS.map((provider) => ({
    ...provider,
    label: copy.providers[provider.key]?.label ?? provider.label,
    hint: copy.providers[provider.key]?.hint ?? provider.hint,
    connectionTitle: copy.providers[provider.key]?.connectionTitle ?? provider.connectionTitle,
    connectionDescription:
      copy.providers[provider.key]?.connectionDescription ?? provider.connectionDescription,
  }));
}
export function getLocalizedCollectorFormSections(copy) {
  return COLLECTOR_FORM_SECTIONS.map((section) => ({
    ...section,
    label: copy.collectorFormSections[section.id]?.label ?? section.label,
    description: copy.collectorFormSections[section.id]?.description ?? section.description,
  }));
}
export function getLocalizedIngestionRuleFormSections(copy) {
  return INGESTION_RULE_FORM_SECTIONS.map((section) => ({
    ...section,
    label: copy.ingestionRuleFormSections[section.id]?.label ?? section.label,
    description: copy.ingestionRuleFormSections[section.id]?.description ?? section.description,
  }));
}
export function getLocalizedRuleActionOptions(copy) {
  return RULE_ACTION_OPTIONS.map((option) => ({
    ...option,
    label: copy.ruleActions[normalizeIngestionAction(option.value)]?.label ?? option.label,
  }));
}
export function getRuleActionLabel(action, copy) {
  const key = normalizeIngestionAction(action);
  return copy.ruleActions[key]?.label ?? action;
}
export function getLocalizedMailCriterionFields(copy) {
  return MAIL_CRITERION_FIELD_OPTIONS.map((option) => ({
    ...option,
    label: copy.mailCriteria.fields[option.value]?.label ?? option.label,
  }));
}
export function getLocalizedMailCriterionOperators(copy) {
  return MAIL_CRITERION_OPERATOR_OPTIONS.map((option) => ({
    ...option,
    label: copy.mailCriteria.operators[option.value]?.label ?? option.label,
  }));
}
export function getLocalizedOrphanReplyOptions(copy) {
  return ORPHAN_REPLY_BEHAVIOR_OPTIONS.map((option) => ({
    ...option,
    label: copy.orphanReply?.[option.value]?.label ?? option.label,
    subtitle: copy.orphanReply?.[option.value]?.subtitle ?? option.subtitle,
  }));
}
export function getLocalizedUnmatchedMailOptions(copy) {
  return UNMATCHED_BEHAVIOR_OPTIONS.map((option) => ({
    ...option,
    label: copy.unmatchedMail?.[option.value]?.label ?? option.label,
    subtitle: copy.unmatchedMail?.[option.value]?.subtitle ?? option.subtitle,
  }));
}
export function describeLocalizedRuleCollector(rule, collectors, copy) {
  const collectorId = String(rule?.collectorId || "").trim();
  if (!collectorId) return copy.ruleHelpers.allCollectors;
  const match = (Array.isArray(collectors) ? collectors : []).find(
    (item) => String(item?.id) === collectorId,
  );
  if (!match) return copy.ruleHelpers.deletedCollector;
  return (
    String(match.name || "").trim() ||
    String(match.username || "").trim() ||
    String(match.server || "").trim() ||
    copy.common.collectorFallback
  );
}
export function describeLocalizedMailCriterionBrief(criterion, copy) {
  const field =
    copy.mailCriteria.fields[criterion.field]?.label ?? criterion.field ?? copy.common.field;
  const operator =
    copy.mailCriteria.operators[criterion.operator]?.label ??
    criterion.operator ??
    copy.common.operator;
  if (criterion.operator === "is_empty" || criterion.operator === "is_not_empty") {
    return `${field} ${operator}`;
  }
  const value = String(criterion.value || "").trim();
  return value ? `${field} ${operator} « ${value} »` : `${field} ${operator}…`;
}
export function describeLocalizedExclusionRuleFilters(rule, copy) {
  const root = normalizeExclusionFilterRoot(rule);
  if (!root.children?.length) return copy.mailCriteria.allEmailsNoCriteria;
  const parts = [];
  const walk = (group) => {
    (group.children || []).forEach((child, index) => {
      if (index > 0 && child.connector) {
        parts.push(child.connector === "or" ? ` ${copy.common.or} ` : ` ${copy.common.and} `);
      }
      if (child.type === "group") {
        parts.push("(");
        walk(child);
        parts.push(")");
      } else {
        parts.push(describeLocalizedMailCriterionBrief(child, copy));
      }
    });
  };
  walk(root);
  return parts.join("") || copy.mailCriteria.allEmails;
}
export function formatMailCollectDateTime(value, locale = "fr") {
  if (!value) return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  const tag = `${locale}-${locale.toUpperCase()}`;
  return date.toLocaleString(tag, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
export { interpolate };
