import { createLocaleGetter } from "../../../i18n/translate";

const COPY = {
  fr: {
    eyebrow: "Campagne MFA · Microsoft 365",
    tabs: {
      overview: "Vue d'ensemble",
      accounts: "Comptes",
      plan: "Plan d'action",
      communication: "Communication",
      posture: "Posture du tenant",
      journal: "Journal",
      report: "Rapport",
    },
    actions: {
      configure: "Cadrage",
      diagnostic: "Lancer le diagnostic",
      diagnosticAgain: "Refaire le diagnostic",
      launch: "Lancer la campagne",
      capture: "Relever maintenant",
      capturing: "Relevé en cours…",
      pause: "Mettre en pause",
      resume: "Reprendre",
      finish: "Clôturer",
      reopen: "Rouvrir",
      reset: "Remettre en préparation",
      delete: "Supprimer la campagne",
      report: "Voir le rapport",
      more: "Autres actions",
      retry: "Réessayer",
      back: "Retour aux campagnes",
    },
    meta: {
      tenant: "Tenant {name}",
      lastCapture: "Relevé {when}",
      neverCaptured: "Jamais relevé",
      period: "{start} → {end}",
      noPeriod: "Dates à définir",
    },
    lifecycle: {
      title: "Déroulé de la campagne",
      steps: {
        scoping: "Cadrage",
        diagnostic: "Diagnostic",
        launch: "Instantané de départ",
        followUp: "Suivi et relances",
        closing: "Instantané final",
        report: "Rapport",
      },
    },
    next: {
      title: "Prochaine étape",
      needDiagnostic: {
        title: "Faire le diagnostic du tenant",
        text: "Veritas lit les comptes, leurs méthodes et la posture du tenant via Microsoft Graph. Rien n'est modifié chez le client.",
      },
      reviewScope: {
        title: "Vérifier le périmètre puis lancer",
        text: "{population} comptes dans le périmètre, {covered} déjà protégés. Déclarez les comptes d'urgence et les comptes de service avant le lancement : l'instantané de départ servira de référence au rapport.",
      },
      followUp: {
        title: "Accompagner les {pending} comptes en attente",
        text: "Un relevé est fait chaque jour automatiquement. Relancez les comptes en attente depuis l'onglet Communication.",
      },
      readyToClose: {
        title: "Objectifs atteints : clôturer la campagne",
        text: "La clôture prend l'instantané final et prépare le rapport détaillé.",
      },
      overdue: {
        title: "Échéance dépassée",
        text: "Prolongez la campagne depuis le cadrage ou clôturez-la pour produire le rapport.",
      },
      paused: {
        title: "Campagne en pause",
        text: "Les relevés automatiques sont suspendus. Reprenez la campagne pour continuer le suivi.",
      },
      finished: {
        title: "Campagne terminée",
        text: "Complétez le bilan et publiez le rapport dans les documents du client.",
      },
    },
    kpi: {
      covered: "Comptes protégés",
      coveredSub: "{covered} sur {population}",
      admins: "Administrateurs protégés",
      adminsSub: "{covered} sur {total}",
      noAdmins: "Aucun administrateur",
      phishingResistant: "Anti-phishing",
      phishingResistantSub: "{count} compte(s)",
      pending: "En attente",
      pendingSub: "dont {admins} administrateur(s)",
      deadline: "Échéance",
      enrolled: "Enregistrés pendant la campagne",
      sinceStart: "{delta} pts depuis le départ",
    },
    overview: {
      progressTitle: "Progression",
      progressDescription:
        "Part des comptes du périmètre protégés par un second facteur, relevé chaque jour.",
      progressEmpty: "La courbe démarre au lancement de la campagne.",
      seriesUsers: "Comptes",
      seriesAdmins: "Administrateurs",
      seriesPlanned: "Rythme prévu",
      objectivesTitle: "Objectifs",
      objectiveUsers: "Comptes protégés",
      objectiveAdmins: "Administrateurs protégés",
      objectivePhishing: "Administrateurs anti-phishing",
      objectiveMissing: "Encore {count} compte(s) à protéger",
      objectiveMet: "Objectif atteint",
      insightsTitle: "Points d'attention",
      insightsEmpty: "Rien à signaler.",
      insightsNoData: "Les points d'attention apparaîtront après le diagnostic du tenant.",
      levelsTitle: "Niveau de protection",
      levelsDescription: "Meilleure méthode enregistrée par compte du périmètre.",
      methodsTitle: "Méthodes enregistrées",
      strategyTitle: "Solution retenue",
      strategyEdit: "Modifier",
      strategy: {
        mode: "Mode d'application",
        strength: "Force exigée",
        methods: "Méthodes autorisées",
        preferred: "Méthode recommandée",
        legacy: "Protocoles hérités",
        legacyBlocked: "Bloqués",
        legacyAllowed: "Non bloqués",
        nudge: "Relance Authenticator",
        on: "Activée",
        off: "Désactivée",
        grace: "Délai de grâce",
        graceDays: "{count} jours",
        scope: "Périmètre",
        scopeText: "Membres sous licence{guests}{unlicensed}, hors comptes désactivés{service}",
        scopeGuests: ", invités",
        scopeUnlicensed: ", comptes sans licence",
        scopeService: " et comptes de service",
        exclusions: "Exclusions",
        exclusionsCount: "{count} compte(s)",
      },
      comparisonTitle: "Départ → aujourd'hui",
      compareRows: {
        rate: "Taux de protection",
        covered: "Comptes protégés",
        population: "Comptes du périmètre",
        adminRate: "Administrateurs protégés",
        phishing: "Comptes anti-phishing",
        pending: "Comptes en attente",
      },
      outcomesTitle: "Évolution des comptes",
      legacyNotice:
        "Cette campagne a été démarrée avec l'ancien module : seuls les agrégats sont disponibles pour le départ.",
    },
    accounts: {
      unavailable: "Lancez le diagnostic pour voir les comptes du tenant.",
      searchPlaceholder: "Nom, adresse, service…",
      columns: {
        account: "Compte",
        level: "Protection",
        methods: "Méthodes",
        outcome: "Situation",
        lastSignIn: "Dernière connexion",
      },
      filters: {
        actionable: "À traiter",
        adminsPending: "Admins sans MFA",
        pending: "En attente",
        regressed: "Régressions",
        phoneOnly: "SMS seulement",
        stale: "Inactifs",
        enrolled: "Enregistrés",
        covered: "Protégés",
        excluded: "Exclus",
        outOfScope: "Hors périmètre",
        all: "Tous",
      },
      admin: "Admin",
      guest: "Invité",
      service: "Service",
      synced: "Synchronisé AD",
      newAccount: "Nouveau",
      neverSignedIn: "Jamais",
      unknownSignIn: "Inconnue",
      export: "Exporter (CSV)",
      exportName: "comptes-mfa",
      drawer: {
        identity: "Identité",
        upn: "Identifiant",
        mail: "Adresse",
        department: "Service",
        roles: "Rôles",
        created: "Créé le",
        lastSignIn: "Dernière connexion",
        protection: "Protection",
        startLevel: "Au lancement",
        currentLevel: "Aujourd'hui",
        defaultMethod: "Méthode par défaut",
        passwordless: "Sans mot de passe possible",
        methods: "Méthodes enregistrées",
        noMethods: "Aucune méthode",
        scope: "Périmètre",
        excludeTitle: "Exclure de la campagne",
        excludeHint:
          "Le compte sort des taux et de l'obligation prévue. La raison figure dans le rapport.",
        reason: "Raison",
        note: "Précision (facultatif)",
        exclude: "Exclure",
        include: "Réintégrer dans la campagne",
        excludedBy: "Exclu par {by} le {date}",
      },
      exclusionsTitle: "Exclusions ({count})",
      exclusionsEmpty: "Aucun compte exclu.",
      excluded: "Compte exclu",
      included: "Compte réintégré",
    },
    plan: {
      title: "Plan d'action",
      description:
        "Les étapes à mener avec le client. Cochez-les au fil de l'eau : elles apparaissent dans le journal et le rapport.",
      progress: "{done} sur {total} étapes terminées",
      add: "Ajouter une étape",
      empty: "Aucune étape.",
      edit: "Modifier",
      delete: "Supprimer",
      moveUp: "Monter",
      moveDown: "Descendre",
      markDone: "Marquer comme faite",
      markTodo: "Marquer à faire",
      form: {
        titleNew: "Nouvelle étape",
        titleEdit: "Modifier l'étape",
        name: "Intitulé",
        kind: "Type",
        start: "Début",
        end: "Fin",
        duration: "Durée (heures)",
        assignees: "Intervenants",
        assigneesSearch: "Ajouter un intervenant…",
        assigneesNone: "Aucun agent ne correspond.",
        assigneesRemove: "Retirer",
        notes: "Notes",
        save: "Enregistrer",
        cancel: "Annuler",
      },
      deleteTitle: "Supprimer cette étape ?",
      deleteText: "« {name} » sera retirée du plan d'action.",
      unassigned: "Non attribuée",
      saved: "Étape enregistrée",
    },
    comms: {
      title: "Message aux utilisateurs",
      description:
        "Choisissez un modèle, ajustez le texte puis envoyez-le (un e-mail par destinataire) ou copiez-le pour l'envoyer depuis la messagerie du client.",
      template: "Modèle",
      audience: "Destinataires",
      audiences: {
        allInScope: "Tous les comptes du périmètre",
        pending: "Comptes en attente",
        adminsPending: "Administrateurs sans MFA",
        custom: "Liste libre",
      },
      recipientsCount: "{count} destinataire(s)",
      recipientsHint: "Une adresse par ligne ou séparées par des virgules.",
      subject: "Objet",
      body: "Message",
      copy: "Copier le message",
      copied: "Message copié",
      send: "Envoyer",
      sending: "Envoi…",
      sent: "{count} message(s) envoyé(s)",
      partial: "{sent} envoyé(s), {failed} en échec",
      confirmTitle: "Envoyer ce message ?",
      confirmText: "{count} e-mail(s) partiront depuis l'adresse d'envoi de Veritas.",
      historyTitle: "Messages envoyés",
      historyEmpty: "Aucun message envoyé pour l'instant.",
      historyHint:
        "Du plus ancien au plus récent. Cliquez sur un message pour le relire en entier.",
      addExternal: "Ajouter",
      addExternalAria: "Ajouter une communication faite hors de Veritas",
      card: {
        veritas: "Envoyé par Veritas",
        outside: "{channel} · hors Veritas",
        recipients: "{count} destinataire(s)",
        failed: "{count} en échec",
        noBody: "Texte non conservé",
      },
      viewer: {
        eyebrowVeritas: "Envoyé depuis Veritas",
        eyebrowOutside: "Communication hors Veritas",
        date: "Date",
        channel: "Canal",
        recipients: "Destinataires",
        author: "Par",
        template: "Modèle",
        edited: "Modifié par {name} le {date}",
        noBody:
          "Le texte de ce message n'a pas été gardé : il a été envoyé avant que Veritas conserve le texte des messages.",
        noBodyOutside: "Aucun texte n'a été saisi pour cette communication.",
        copy: "Copier",
        edit: "Modifier",
        delete: "Supprimer",
        close: "Fermer",
      },
      external: {
        eyebrow: "Historique des messages",
        addTitle: "Communication faite hors de Veritas",
        editTitle: "Modifier la communication",
        subtitle:
          "Gardez la trace d'un message envoyé depuis la messagerie du client, d'une annonce sur Teams ou en réunion.",
        date: "Date",
        channel: "Canal",
        recipients: "Destinataires",
        recipientsPlaceholder: "Ex. : tous les utilisateurs, la direction…",
        subject: "Objet",
        body: "Message",
        bodyPlaceholder: "Texte du message ou compte rendu (facultatif)",
        useDraft: "Reprendre le message en cours de rédaction",
        save: "Enregistrer",
        saving: "Enregistrement…",
        cancel: "Annuler",
        added: "Communication ajoutée à l'historique",
        updated: "Communication modifiée",
        deleted: "Communication supprimée",
        deleteTitle: "Supprimer cette communication ?",
        deleteText: "Elle disparaît de l'historique, du journal et du rapport de la campagne.",
      },
      noAccounts: "Faites le diagnostic pour cibler les comptes du tenant.",
      templates: {
        announcement: "Annonce de la campagne",
        reminder: "Relance",
        admins: "Administrateurs",
        enforcement: "Activation de l'obligation",
        thanks: "Remerciements",
        custom: "Message libre",
      },
    },
    posture: {
      unavailable: "Lancez le diagnostic pour lire la posture du tenant.",
      enforcementTitle: "Application de la MFA",
      securityDefaults: "Paramètres de sécurité par défaut",
      on: "Activés",
      off: "Désactivés",
      licence: "Licence Entra ID",
      caTitle: "Stratégies d'accès conditionnel",
      caEmpty: "Aucune stratégie d'accès conditionnel.",
      caColumns: {
        name: "Stratégie",
        state: "État",
        control: "Contrôle",
        targets: "Cible",
        excluded: "Exclusions",
      },
      caMfa: "MFA",
      caSummary: "{enabled} active(s), {reportOnly} en rapport seul",
      caMfaAll: "MFA pour tous : {value}",
      policyMethods: {
        microsoftauthenticator: "Microsoft Authenticator",
        fido2: "Clé FIDO2 / passkey",
        sms: "SMS",
        voice: "Appel vocal",
        temporaryaccesspass: "Accès temporaire (TAP)",
        softwareoath: "Application TOTP",
        hardwareoath: "Jeton matériel OATH",
        email: "E-mail (OTP)",
        x509certificate: "Certificat",
        passkey: "Passkey",
      },
      caBlock: "Blocage",
      caOther: "Autre",
      caLegacy: "Bloque l'authentification héritée",
      caAllUsers: "Tous les comptes",
      caRoles: "{count} rôle(s)",
      caGroups: "{count} groupe(s)",
      caUsers: "{count} compte(s)",
      methodsTitle: "Stratégie des méthodes d'authentification",
      methodsEmpty: "Stratégie illisible.",
      nudge: "Campagne d'enregistrement Authenticator",
      nudgeStates: {
        enabled: "Activée",
        disabled: "Désactivée",
        default: "Par défaut (Microsoft)",
      },
      methodStates: { enabled: "Autorisée", disabled: "Désactivée" },
      secureScoreTitle: "Secure Score Microsoft",
      secureScoreIdentity: "Contrôles d'identité",
      signInsTitle: "Connexions des 7 derniers jours",
      mfaSignIns: "Connexions avec MFA",
      sampled: "{count} connexions analysées",
      legacyUsersTitle: "Comptes utilisant des protocoles hérités",
      legacyUsersEmpty: "Aucune connexion par protocole hérité.",
      legacyColumns: {
        account: "Compte",
        apps: "Protocoles",
        count: "Connexions",
        last: "Dernière",
      },
      evolution: "Au lancement : {value}",
      sources: "Sources",
      sourceReport: "Rapport d'enregistrement Microsoft",
      sourcePerUser: "Méthodes lues compte par compte",
      signInActivity: "Dernières connexions",
      available: "Disponible",
      notAvailable: "Indisponible",
    },
    journal: {
      title: "Journal de campagne",
      addTitle: "Ajouter une note",
      history: "Historique",
      placeholder: "Ajouter une note (appel client, décision, incident…)",
      add: "Ajouter la note",
      added: "Note ajoutée",
      empty: "Aucun événement.",
    },
    dialogs: {
      launchTitle: "Lancer la campagne ?",
      launchText:
        "Veritas relève le tenant maintenant : cet instantané de départ sert de référence pour mesurer la progression et pour le rapport.",
      launchNoBreakGlass:
        "Aucun compte d'urgence n'est déclaré : pensez à l'exclure avant d'imposer la MFA.",
      finishTitle: "Clôturer la campagne ?",
      finishText:
        "Veritas prend l'instantané final du tenant et fige les résultats pour le rapport.",
      finishNotMet: "Les objectifs ne sont pas atteints : le rapport l'indiquera.",
      finishLatestText:
        "Le tenant ne répond pas. Clôturer la campagne avec le dernier relevé, du {date} ?",
      pauseTitle: "Mettre la campagne en pause ?",
      pauseText: "Les relevés quotidiens sont suspendus jusqu'à la reprise.",
      reopenTitle: "Rouvrir la campagne ?",
      reopenText: "L'instantané final est supprimé ; un nouveau sera pris à la prochaine clôture.",
      resetTitle: "Remettre en préparation ?",
      resetText:
        "Les instantanés de départ et de fin et la courbe sont supprimés. Le cadrage, le plan et le journal sont conservés.",
      deleteTitle: "Supprimer la campagne ?",
      deleteText:
        "« {name} » et tout son historique seront supprimés. Les données Microsoft 365 du client ne sont pas touchées.",
    },
    toasts: {
      diagnostic: "Diagnostic terminé",
      captured: "Relevé terminé",
      launched: "Campagne lancée",
      paused: "Campagne en pause",
      resumed: "Campagne reprise",
      finished: "Campagne clôturée",
      reopened: "Campagne rouverte",
      reset: "Campagne remise en préparation",
      deleted: "Campagne supprimée",
      saved: "Modifications enregistrées",
    },
    loadError: "Impossible de charger la campagne.",
    notFound: "Cette campagne n'existe plus.",
  },
  en: {
    eyebrow: "MFA campaign · Microsoft 365",
    tabs: {
      overview: "Overview",
      accounts: "Accounts",
      plan: "Action plan",
      communication: "Communication",
      posture: "Tenant posture",
      journal: "Log",
      report: "Report",
    },
    actions: {
      configure: "Scope",
      diagnostic: "Run assessment",
      diagnosticAgain: "Run assessment again",
      launch: "Launch campaign",
      capture: "Read now",
      capturing: "Reading…",
      pause: "Pause",
      resume: "Resume",
      finish: "Close",
      reopen: "Reopen",
      reset: "Back to preparation",
      delete: "Delete campaign",
      report: "View report",
      more: "More actions",
      retry: "Try again",
      back: "Back to campaigns",
    },
    meta: {
      tenant: "Tenant {name}",
      lastCapture: "Read {when}",
      neverCaptured: "Never read",
      period: "{start} → {end}",
      noPeriod: "Dates to set",
    },
    lifecycle: {
      title: "Campaign workflow",
      steps: {
        scoping: "Scoping",
        diagnostic: "Assessment",
        launch: "Start snapshot",
        followUp: "Follow-up",
        closing: "Final snapshot",
        report: "Report",
      },
    },
    next: {
      title: "Next step",
      needDiagnostic: {
        title: "Assess the tenant",
        text: "Veritas reads accounts, their methods and the tenant posture through Microsoft Graph. Nothing is changed on the client's side.",
      },
      reviewScope: {
        title: "Check the scope, then launch",
        text: "{population} accounts in scope, {covered} already protected. Declare emergency and service accounts before launching: the start snapshot is the report's baseline.",
      },
      followUp: {
        title: "Support the {pending} pending accounts",
        text: "The tenant is read automatically every day. Follow up with pending accounts from the Communication tab.",
      },
      readyToClose: {
        title: "Objectives met: close the campaign",
        text: "Closing takes the final snapshot and prepares the detailed report.",
      },
      overdue: {
        title: "Past the due date",
        text: "Extend the campaign from the scope settings or close it to produce the report.",
      },
      paused: {
        title: "Campaign paused",
        text: "Automatic readings are on hold. Resume the campaign to keep tracking.",
      },
      finished: {
        title: "Campaign finished",
        text: "Complete the review and publish the report to the client's documents.",
      },
    },
    kpi: {
      covered: "Protected accounts",
      coveredSub: "{covered} of {population}",
      admins: "Protected admins",
      adminsSub: "{covered} of {total}",
      noAdmins: "No admins",
      phishingResistant: "Phishing-resistant",
      phishingResistantSub: "{count} account(s)",
      pending: "Pending",
      pendingSub: "including {admins} admin(s)",
      deadline: "Due date",
      enrolled: "Registered during the campaign",
      sinceStart: "{delta} pts since start",
    },
    overview: {
      progressTitle: "Progress",
      progressDescription:
        "Share of in-scope accounts protected by a second factor, read every day.",
      progressEmpty: "The curve starts when the campaign is launched.",
      seriesUsers: "Accounts",
      seriesAdmins: "Admins",
      seriesPlanned: "Planned pace",
      objectivesTitle: "Objectives",
      objectiveUsers: "Protected accounts",
      objectiveAdmins: "Protected admins",
      objectivePhishing: "Phishing-resistant admins",
      objectiveMissing: "{count} more account(s) to protect",
      objectiveMet: "Objective met",
      insightsTitle: "Points of attention",
      insightsEmpty: "Nothing to report.",
      insightsNoData: "Findings will appear once the tenant diagnostic has run.",
      levelsTitle: "Protection level",
      levelsDescription: "Best registered method per in-scope account.",
      methodsTitle: "Registered methods",
      strategyTitle: "Chosen solution",
      strategyEdit: "Edit",
      strategy: {
        mode: "Enforcement",
        strength: "Required strength",
        methods: "Allowed methods",
        preferred: "Recommended method",
        legacy: "Legacy protocols",
        legacyBlocked: "Blocked",
        legacyAllowed: "Not blocked",
        nudge: "Authenticator nudge",
        on: "On",
        off: "Off",
        grace: "Grace period",
        graceDays: "{count} days",
        scope: "Scope",
        scopeText: "Licensed members{guests}{unlicensed}, excluding disabled accounts{service}",
        scopeGuests: ", guests",
        scopeUnlicensed: ", unlicensed accounts",
        scopeService: " and service accounts",
        exclusions: "Exclusions",
        exclusionsCount: "{count} account(s)",
      },
      comparisonTitle: "Start → today",
      compareRows: {
        rate: "Protection rate",
        covered: "Protected accounts",
        population: "Accounts in scope",
        adminRate: "Protected admins",
        phishing: "Phishing-resistant accounts",
        pending: "Pending accounts",
      },
      outcomesTitle: "How accounts changed",
      legacyNotice:
        "This campaign was started with the old module: only aggregates are available for the start.",
    },
    accounts: {
      unavailable: "Run the assessment to see the tenant's accounts.",
      searchPlaceholder: "Name, address, department…",
      columns: {
        account: "Account",
        level: "Protection",
        methods: "Methods",
        outcome: "Status",
        lastSignIn: "Last sign-in",
      },
      filters: {
        actionable: "To handle",
        adminsPending: "Admins without MFA",
        pending: "Pending",
        regressed: "Regressions",
        phoneOnly: "Text only",
        stale: "Inactive",
        enrolled: "Registered",
        covered: "Protected",
        excluded: "Excluded",
        outOfScope: "Out of scope",
        all: "All",
      },
      admin: "Admin",
      guest: "Guest",
      service: "Service",
      synced: "AD synced",
      newAccount: "New",
      neverSignedIn: "Never",
      unknownSignIn: "Unknown",
      export: "Export (CSV)",
      exportName: "mfa-accounts",
      drawer: {
        identity: "Identity",
        upn: "Sign-in name",
        mail: "Email",
        department: "Department",
        roles: "Roles",
        created: "Created",
        lastSignIn: "Last sign-in",
        protection: "Protection",
        startLevel: "At launch",
        currentLevel: "Today",
        defaultMethod: "Default method",
        passwordless: "Passwordless capable",
        methods: "Registered methods",
        noMethods: "No methods",
        scope: "Scope",
        excludeTitle: "Exclude from the campaign",
        excludeHint:
          "The account leaves the rates and the planned enforcement. The reason appears in the report.",
        reason: "Reason",
        note: "Details (optional)",
        exclude: "Exclude",
        include: "Bring back into the campaign",
        excludedBy: "Excluded by {by} on {date}",
      },
      exclusionsTitle: "Exclusions ({count})",
      exclusionsEmpty: "No excluded accounts.",
      excluded: "Account excluded",
      included: "Account back in scope",
    },
    plan: {
      title: "Action plan",
      description:
        "The steps to run with the client. Tick them as you go: they show up in the log and the report.",
      progress: "{done} of {total} steps done",
      add: "Add a step",
      empty: "No steps.",
      edit: "Edit",
      delete: "Delete",
      moveUp: "Move up",
      moveDown: "Move down",
      markDone: "Mark as done",
      markTodo: "Mark as to do",
      form: {
        titleNew: "New step",
        titleEdit: "Edit step",
        name: "Title",
        kind: "Type",
        start: "Start",
        end: "End",
        duration: "Duration (hours)",
        assignees: "Assignees",
        assigneesSearch: "Add an assignee…",
        assigneesNone: "No agent matches.",
        assigneesRemove: "Remove",
        notes: "Notes",
        save: "Save",
        cancel: "Cancel",
      },
      deleteTitle: "Delete this step?",
      deleteText: "“{name}” will be removed from the action plan.",
      unassigned: "Unassigned",
      saved: "Step saved",
    },
    comms: {
      title: "Message to users",
      description:
        "Pick a template, adjust the text, then send it (one email per recipient) or copy it to send from the client's own mailbox.",
      template: "Template",
      audience: "Recipients",
      audiences: {
        allInScope: "All in-scope accounts",
        pending: "Pending accounts",
        adminsPending: "Admins without MFA",
        custom: "Custom list",
      },
      recipientsCount: "{count} recipient(s)",
      recipientsHint: "One address per line or separated by commas.",
      subject: "Subject",
      body: "Message",
      copy: "Copy message",
      copied: "Message copied",
      send: "Send",
      sending: "Sending…",
      sent: "{count} message(s) sent",
      partial: "{sent} sent, {failed} failed",
      confirmTitle: "Send this message?",
      confirmText: "{count} email(s) will go out from Veritas's sending address.",
      historyTitle: "Messages sent",
      historyEmpty: "No messages sent yet.",
      historyHint: "Oldest first. Click a message to read it in full.",
      addExternal: "Add",
      addExternalAria: "Add a communication made outside Veritas",
      card: {
        veritas: "Sent by Veritas",
        outside: "{channel} · outside Veritas",
        recipients: "{count} recipient(s)",
        failed: "{count} failed",
        noBody: "Text not kept",
      },
      viewer: {
        eyebrowVeritas: "Sent from Veritas",
        eyebrowOutside: "Communication outside Veritas",
        date: "Date",
        channel: "Channel",
        recipients: "Recipients",
        author: "By",
        template: "Template",
        edited: "Edited by {name} on {date}",
        noBody:
          "The text of this message was not kept: it was sent before Veritas started keeping message text.",
        noBodyOutside: "No text was entered for this communication.",
        copy: "Copy",
        edit: "Edit",
        delete: "Delete",
        close: "Close",
      },
      external: {
        eyebrow: "Message history",
        addTitle: "Communication made outside Veritas",
        editTitle: "Edit the communication",
        subtitle:
          "Keep track of a message sent from the client's mailbox, an announcement on Teams or in a meeting.",
        date: "Date",
        channel: "Channel",
        recipients: "Recipients",
        recipientsPlaceholder: "E.g. all users, management…",
        subject: "Subject",
        body: "Message",
        bodyPlaceholder: "Message text or meeting notes (optional)",
        useDraft: "Use the message being written",
        save: "Save",
        saving: "Saving…",
        cancel: "Cancel",
        added: "Communication added to the history",
        updated: "Communication updated",
        deleted: "Communication deleted",
        deleteTitle: "Delete this communication?",
        deleteText: "It is removed from the history, the log and the campaign report.",
      },
      noAccounts: "Run the assessment to target the tenant's accounts.",
      templates: {
        announcement: "Campaign announcement",
        reminder: "Reminder",
        admins: "Admins",
        enforcement: "Enforcement notice",
        thanks: "Thank you",
        custom: "Free message",
      },
    },
    posture: {
      unavailable: "Run the assessment to read the tenant posture.",
      enforcementTitle: "MFA enforcement",
      securityDefaults: "Security defaults",
      on: "On",
      off: "Off",
      licence: "Entra ID licence",
      caTitle: "Conditional Access policies",
      caEmpty: "No Conditional Access policies.",
      caColumns: {
        name: "Policy",
        state: "State",
        control: "Control",
        targets: "Targets",
        excluded: "Exclusions",
      },
      caMfa: "MFA",
      caSummary: "{enabled} enabled, {reportOnly} report-only",
      caMfaAll: "MFA for everyone: {value}",
      policyMethods: {
        microsoftauthenticator: "Microsoft Authenticator",
        fido2: "FIDO2 key / passkey",
        sms: "Text message",
        voice: "Voice call",
        temporaryaccesspass: "Temporary Access Pass",
        softwareoath: "TOTP app",
        hardwareoath: "OATH hardware token",
        email: "Email (OTP)",
        x509certificate: "Certificate",
        passkey: "Passkey",
      },
      caBlock: "Block",
      caOther: "Other",
      caLegacy: "Blocks legacy authentication",
      caAllUsers: "All accounts",
      caRoles: "{count} role(s)",
      caGroups: "{count} group(s)",
      caUsers: "{count} account(s)",
      methodsTitle: "Authentication methods policy",
      methodsEmpty: "Could not read the policy.",
      nudge: "Authenticator registration campaign",
      nudgeStates: { enabled: "On", disabled: "Off", default: "Default (Microsoft)" },
      methodStates: { enabled: "Allowed", disabled: "Off" },
      secureScoreTitle: "Microsoft Secure Score",
      secureScoreIdentity: "Identity controls",
      signInsTitle: "Sign-ins over the last 7 days",
      mfaSignIns: "Sign-ins with MFA",
      sampled: "{count} sign-ins analysed",
      legacyUsersTitle: "Accounts using legacy protocols",
      legacyUsersEmpty: "No legacy protocol sign-ins.",
      legacyColumns: { account: "Account", apps: "Protocols", count: "Sign-ins", last: "Last" },
      evolution: "At launch: {value}",
      sources: "Sources",
      sourceReport: "Microsoft registration report",
      sourcePerUser: "Methods read account by account",
      signInActivity: "Last sign-ins",
      available: "Available",
      notAvailable: "Not available",
    },
    journal: {
      title: "Campaign log",
      addTitle: "Add a note",
      history: "History",
      placeholder: "Add a note (client call, decision, incident…)",
      add: "Add note",
      added: "Note added",
      empty: "No events.",
    },
    dialogs: {
      launchTitle: "Launch the campaign?",
      launchText:
        "Veritas reads the tenant now: this start snapshot is the baseline for tracking progress and for the report.",
      launchNoBreakGlass: "No emergency account is declared: exclude one before enforcing MFA.",
      finishTitle: "Close the campaign?",
      finishText:
        "Veritas takes the final snapshot of the tenant and freezes the results for the report.",
      finishNotMet: "Objectives are not met: the report will say so.",
      finishLatestText:
        "The tenant is not responding. Close the campaign with the latest reading, from {date}?",
      pauseTitle: "Pause the campaign?",
      pauseText: "Daily readings stop until you resume.",
      reopenTitle: "Reopen the campaign?",
      reopenText: "The final snapshot is deleted; a new one is taken at the next closing.",
      resetTitle: "Back to preparation?",
      resetText: "Start and end snapshots and the curve are deleted. Scope, plan and log are kept.",
      deleteTitle: "Delete the campaign?",
      deleteText:
        "“{name}” and all its history will be deleted. The client's Microsoft 365 data is not touched.",
    },
    toasts: {
      diagnostic: "Assessment done",
      captured: "Reading done",
      launched: "Campaign launched",
      paused: "Campaign paused",
      resumed: "Campaign resumed",
      finished: "Campaign closed",
      reopened: "Campaign reopened",
      reset: "Campaign back to preparation",
      deleted: "Campaign deleted",
      saved: "Changes saved",
    },
    loadError: "Could not load the campaign.",
    notFound: "This campaign no longer exists.",
  },
};

export const getCampaignDetailCopy = createLocaleGetter(COPY);

/**
 * Modèles de messages aux utilisateurs. Variables : {client}, {deadline}, {methods},
 * {preferred}, {grace}, {contactName}, {contactEmail}, {support}.
 */
const TEMPLATES = {
  fr: {
    announcement: {
      subject: "{client} renforce la sécurité de vos comptes Microsoft 365",
      body: `Bonjour,

Pour protéger vos données et celles de {client}, la double authentification va devenir obligatoire sur votre compte Microsoft 365.

Concrètement : en plus de votre mot de passe, vous confirmerez vos connexions depuis votre téléphone. Cela prend moins de 5 minutes à mettre en place.

Ce que nous vous demandons avant le {deadline} :
1. Installez l'application {preferred} sur votre téléphone (App Store ou Google Play).
2. Rendez-vous sur https://aka.ms/mysecurityinfo et connectez-vous avec votre compte professionnel.
3. Ajoutez une méthode de connexion et suivez les instructions à l'écran.

Méthodes acceptées : {methods}.

Une question ? {contactName} reste à votre disposition : {contactEmail}{support}

Merci de votre aide,
L'équipe informatique`,
    },
    reminder: {
      subject: "Rappel : activez la double authentification avant le {deadline}",
      body: `Bonjour,

Sauf erreur de notre part, la double authentification n'est pas encore activée sur votre compte Microsoft 365.

Elle deviendra obligatoire le {deadline}. Sans elle, vous ne pourrez plus vous connecter à votre messagerie ni à vos fichiers.

Il suffit de quelques minutes :
1. Installez l'application {preferred} sur votre téléphone.
2. Ouvrez https://aka.ms/mysecurityinfo et ajoutez une méthode de connexion.

Besoin d'un coup de main ? Contactez {contactName} : {contactEmail}{support}

Merci,
L'équipe informatique`,
    },
    admins: {
      subject: "Action requise : sécurisez votre compte administrateur Microsoft 365",
      body: `Bonjour,

Votre compte dispose de droits d'administration sur le tenant Microsoft 365 de {client}. C'est la première cible des attaquants : il doit être protégé par une double authentification dès maintenant.

Merci d'enregistrer une méthode avant le {deadline} sur https://aka.ms/mysecurityinfo. Méthodes acceptées : {methods}.

Nous pouvons vous accompagner : {contactName} ({contactEmail}){support}

L'équipe informatique`,
    },
    enforcement: {
      subject: "La double authentification devient obligatoire le {deadline}",
      body: `Bonjour,

À partir du {deadline}, la double authentification sera exigée pour toutes les connexions à Microsoft 365.

Si vous avez déjà enregistré une méthode, vous n'avez rien à faire. Sinon, vous serez invité à le faire à votre prochaine connexion ; vous disposerez de {grace} jours pour terminer.

Méthodes acceptées : {methods}.

En cas de difficulté : {contactName} ({contactEmail}){support}

L'équipe informatique`,
    },
    thanks: {
      subject: "Merci : vos comptes Microsoft 365 sont mieux protégés",
      body: `Bonjour,

Grâce à vous, la double authentification est désormais en place sur les comptes Microsoft 365 de {client}. C'est l'une des mesures les plus efficaces contre le piratage de comptes.

Quelques réflexes à garder :
- n'acceptez jamais une demande de connexion que vous n'avez pas initiée ;
- en cas de changement de téléphone, prévenez-nous avant de réinitialiser l'ancien.

Merci pour votre collaboration,
L'équipe informatique`,
    },
  },
  en: {
    announcement: {
      subject: "{client} is strengthening the security of your Microsoft 365 account",
      body: `Hello,

To protect your data and {client}'s, two-step verification is becoming mandatory on your Microsoft 365 account.

In practice: on top of your password, you will confirm sign-ins from your phone. It takes less than 5 minutes to set up.

What we need from you before {deadline}:
1. Install the {preferred} app on your phone (App Store or Google Play).
2. Go to https://aka.ms/mysecurityinfo and sign in with your work account.
3. Add a sign-in method and follow the on-screen steps.

Accepted methods: {methods}.

Questions? {contactName} is here to help: {contactEmail}{support}

Thank you,
The IT team`,
    },
    reminder: {
      subject: "Reminder: turn on two-step verification before {deadline}",
      body: `Hello,

As far as we can tell, two-step verification is not yet set up on your Microsoft 365 account.

It becomes mandatory on {deadline}. Without it, you will no longer be able to reach your email or files.

It only takes a few minutes:
1. Install the {preferred} app on your phone.
2. Open https://aka.ms/mysecurityinfo and add a sign-in method.

Need a hand? Contact {contactName}: {contactEmail}{support}

Thank you,
The IT team`,
    },
    admins: {
      subject: "Action required: secure your Microsoft 365 admin account",
      body: `Hello,

Your account has admin rights on {client}'s Microsoft 365 tenant. It is the first target for attackers: it must be protected by two-step verification right away.

Please register a method before {deadline} at https://aka.ms/mysecurityinfo. Accepted methods: {methods}.

We can help: {contactName} ({contactEmail}){support}

The IT team`,
    },
    enforcement: {
      subject: "Two-step verification becomes mandatory on {deadline}",
      body: `Hello,

From {deadline}, two-step verification will be required for every Microsoft 365 sign-in.

If you have already registered a method, there is nothing to do. Otherwise you will be asked to at your next sign-in, and will have {grace} days to finish.

Accepted methods: {methods}.

If you run into trouble: {contactName} ({contactEmail}){support}

The IT team`,
    },
    thanks: {
      subject: "Thank you: your Microsoft 365 accounts are better protected",
      body: `Hello,

Thanks to you, two-step verification is now in place on {client}'s Microsoft 365 accounts. It is one of the most effective protections against account takeover.

A few habits to keep:
- never approve a sign-in request you did not start;
- if you change phones, tell us before resetting the old one.

Thank you for your help,
The IT team`,
    },
  },
};

export const getCampaignTemplates = createLocaleGetter(TEMPLATES);
export const TEMPLATE_KEYS = ["announcement", "reminder", "admins", "enforcement", "thanks"];
export const TEMPLATE_AUDIENCE = {
  announcement: "allInScope",
  reminder: "pending",
  admins: "adminsPending",
  enforcement: "allInScope",
  thanks: "allInScope",
};
