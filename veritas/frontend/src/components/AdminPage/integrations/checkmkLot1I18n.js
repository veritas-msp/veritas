/** Copy for the Checkmk "Real time" and "Mapping" sections of the integration modal. */
const COPY = {
  fr: {
    sections: {
      connection: { label: "Connexion", description: "API Checkmk" },
      realtime: { label: "Temps réel", description: "Webhook" },
      sync: { label: "Synchronisation", description: "Intervalle et pauses" },
      mapping: { label: "Mapping", description: "Hôtes ↔ équipements" },
      logs: { label: "Logs", description: "Synchros et webhook" },
    },
    backupTitle: "Synchro de secours",
    backupDesc: "Relit tout le parc à intervalle régulier et rattrape ce que le webhook a manqué.",
    backupWithWebhook: "Webhook actif : 60 min suffisent.",
    backupWithoutWebhook: "Sans webhook, c'est la seule source d'alertes : 5 à 15 min conseillés.",
    backupBumped: "Passée à 60 min : cliquez sur Enregistrer pour l'appliquer.",
    suspendTitle: "Suspendre",
    realtimeTitle: "Alertes en temps réel",
    realtimeDesc:
      "Checkmk appelle Veritas à chaque changement d'état : l'alerte arrive en quelques secondes.",
    enable: "Activer le webhook",
    enableHint: "Sinon, les alertes attendent la prochaine synchro.",
    triggerSync: "Relire l’hôte à chaque appel",
    triggerSyncHint: "Recommandé.",
    url: "URL à appeler",
    secret: "Secret",
    secretSet: (hint) => `Défini (se termine par ${hint})`,
    secretNone: "Aucun",
    secretShownOnce: "Copiez ce secret maintenant : il ne sera plus affiché.",
    rotate: "Générer un nouveau secret",
    rotateConfirm: "L’ancien secret cessera de fonctionner immédiatement. Continuer ?",
    cancel: "Annuler",
    copy: "Copier",
    copied: "Copié",
    webhookTest: {
      title: "Vérifier",
      button: "Tester le webhook",
      testing: "Test…",
      ok: (ms) =>
        `Veritas répond (${ms} ms) : secret et activation sont bons. Ce test part de Veritas lui-même : seul un appel venu de Checkmk prouve que sa règle de notification fonctionne.`,
      disabled: "Activez d'abord les alertes en temps réel.",
      noSecret: "Aucun secret : réactivez les alertes en temps réel pour en générer un.",
      failed: (reason) => `Le webhook ne répond pas correctement (${reason}).`,
      lastTitle: "Dernier appel",
      never: "Aucun appel reçu de Checkmk.",
      neverCalled:
        "Checkmk n'a encore jamais appelé Veritas : sa règle de notification n'est pas en place, ou le serveur Checkmk ne joint pas cette URL. Suivez la mise en place ci-dessous.",
      last: ({ when, host, state }) => `${when} · ${host || "?"}${state ? ` · ${state}` : ""}`,
      count: (n) => `${n} appel(s) sur 24 h`,
      statuses: {
        processed: "traité",
        ignored: "hôte non relié",
        failed: "échec",
        pending: "en cours",
        rejected: "refusé",
      },
      calls: {
        title: "Derniers appels reçus",
        hint: "Une alerte absente ici n'a pas été envoyée par Checkmk : vérifiez sa règle de notification.",
        empty: "Aucun appel reçu de Checkmk.",
        emptyHint: "La mise en place se trouve dans Temps réel › Mise en place dans Checkmk.",
        received: "Reçu",
        host: "Hôte",
        service: "Service · état",
        result: "Résultat",
        hostState: "État de l'hôte",
        created: (n) => `${n} alerte(s) créée(s)`,
        noNewAlert: "Traité, aucune nouvelle alerte",
        processed: "Traité",
        ignored: "Hôte non relié à un équipement",
        failed: "Échec du traitement",
        pending: "En cours…",
        rejectedSecret: "Refusé : secret invalide",
        rejectedDisabled: "Refusé : webhook désactivé",
        took: (s) => `traité en ${s} s`,
      },
      fromCheckmk: "Depuis Checkmk : Commandes › Fake check results › Critical sur un hôte relié.",
    },
    setupTitle: "Mise en place dans Checkmk",
    setupSteps: [
      "Sur le serveur Checkmk, en utilisateur du site (omd su <site>) : enregistrez le script ci-dessous dans ~/local/share/check_mk/notifications/veritas, puis rendez-le exécutable (chmod +x).",
      "Setup › Events › Notifications : ajoutez une règle de notification avec la méthode « Veritas ».",
      "Paramètres de la méthode (« Call with the following parameters ») : 1 = l’URL ci-dessus, 2 = le secret.",
      "Destinataire : un seul utilisateur, sinon Checkmk appelle Veritas une fois par contact. Aucune condition : tous les hôtes.",
      "Activez les changements, puis Commands › Fake check results › Critical sur un hôte relié : l’appel apparaît dans « Dernier appel » et dans Logs › Webhook.",
    ],
    checkFromCheckmk: {
      title: "Rien n’arrive ?",
      hint: "Lancez cette commande sur le serveur Checkmk : elle appelle Veritas comme le script.",
      replaceSecret: "Remplacez SECRET par le secret.",
      expected:
        'Réponse attendue : {"ok":true,…}, et l’appel apparaît dans Logs › Webhook (« hôte non relié » : normal pour ce test). Erreur réseau ou certificat : le serveur Checkmk ne joint pas cette URL (DNS, pare-feu, proxy).',
      log: "Côté Checkmk, ~/var/log/notify.log montre chaque appel du script et sa réponse.",
    },
    logs: {
      tabSyncs: "Synchronisations",
      tabWebhook: "Webhook",
      hint: "Cliquez sur une ligne pour le détail.",
      started: "Début",
      finished: "Fin",
      duration: "Durée",
      trigger: "Déclenchement",
      mode: "Mode",
      hosts: "Hôtes",
      synced: "Synchronisés",
      skipped: "Ignorés",
      failed: "En échec",
      alerts: "Alertes",
      alertsValue: (c, r) => `${c} créée(s) · ${r} résolue(s)`,
      interval: "Intervalle",
      intervalValue: (m) => `${m} min`,
      failuresTitle: "Hôtes en échec",
      failuresCapped: (shown, total) => `${shown} premiers sur ${total}`,
      noFailure: "Aucun échec.",
      failureCauses: {
        host_not_found: {
          label: "Hôte introuvable dans Checkmk",
          fix: "Il a été renommé, supprimé ou déplacé sur un autre site. Corrigez le nom d'hôte de l'équipement dans l'onglet Mapping, ou retirez son mapping.",
        },
        not_mapped: {
          label: "Équipement plus relié",
          fix: "L'équipement a été supprimé, changé de client ou démappé. Refaites son mapping ou retirez-le.",
        },
        checkmk_timeout: {
          label: "Checkmk trop lent",
          fix: "Checkmk n'a pas répondu à temps. Si c'est toujours le même hôte, il a sans doute beaucoup de services.",
        },
        host_timeout: {
          label: "Délai dépassé",
          fix: "La synchronisation de cet hôte a pris plus de 2 minutes. Si ça se répète, il a sans doute beaucoup de services.",
        },
        checkmk_unreachable: {
          label: "Checkmk injoignable",
          fix: "Veritas n'arrive pas à joindre Checkmk : vérifiez l'URL et la connexion dans l'onglet Connexion.",
        },
        checkmk_error: {
          label: "Erreur renvoyée par Checkmk",
          fix: "Checkmk a refusé la demande : vérifiez les droits du compte de l'onglet Connexion.",
        },
      },
      surveillanceSuspended: "Surveillance suspendue pendant cette synchro.",
      running: "En cours…",
      received: "Reçu",
      processedAt: "Traité",
      host: "Hôte",
      service: "Service",
      state: "État",
      kind: "Type",
      kindHost: "Hôte",
      kindService: "Service",
      equipments: "Équipements relus",
      created: "Alertes créées",
      result: "Résultat",
      why: {
        ignored:
          "Aucun équipement Veritas n'est relié à cet hôte : reliez-le dans l'onglet Mapping.",
        rejectedSecret:
          "Le secret envoyé ne correspond pas : recopiez-le dans la règle de notification Checkmk.",
        rejectedDisabled: "Le webhook était désactivé au moment de l'appel.",
        noNewAlert: "Hôte relu, sans nouvelle alerte (déjà ouverte ou critère désactivé).",
        failed: "Erreur pendant la relecture de l'hôte.",
        created: "Alerte créée dans le centre de supervision.",
      },
      seconds: (s) => `${s} s`,
      minutes: (m, s) => `${m} min ${s} s`,
    },
    saved: "Réglages du webhook enregistrés",
    loadError: "Impossible de charger les réglages du webhook",
    mappingTitle: "Assistant de mapping",
    mappingDesc: "Rapproche les hôtes Checkmk des équipements non mappés (IP, nom, client).",
    analyse: "Analyser",
    analysing: "Analyse…",
    stats: (s) =>
      `${s.hosts} hôtes Checkmk · ${s.mappedHosts} mappés · ${s.unmappedHosts} non mappés · ${s.unmappedEquipment} équipements sans hôte`,
    suggestionsTitle: (n) => `${n} suggestion${n > 1 ? "s" : ""}`,
    noSuggestion: "Aucune suggestion : rien ne correspond de façon fiable.",
    selectHigh: "Sélectionner les sûres",
    apply: (n) => `Mapper ${n} équipement${n > 1 ? "s" : ""}`,
    applying: (done, total) => `Mapping ${done}/${total}…`,
    applied: (ok, failed) =>
      failed ? `${ok} mappé(s), ${failed} en échec` : `${ok} équipement(s) mappé(s)`,
    colHost: "Hôte Checkmk",
    colEquipment: "Équipement Veritas",
    colWhy: "Correspondance",
    high: "Sûre",
    medium: "À vérifier",
    reasons: { ip: "IP", name: "Nom", partial: "Nom proche", client: "Client" },
    unmappedTitle: (n) => `Hôtes sans équipement (${n})`,
    unmappedHint:
      "Ces hôtes ne sont rattachés à aucun équipement : ils ne remontent pas dans le centre de supervision. Créez l’équipement sur la fiche du client ou mappez-le depuis sa fiche.",
    ambiguous: "Plusieurs équipements possibles",
    linkedTo: (name, client) => `Déjà lié à ${name}${client ? ` (${client})` : ""}`,
    showMore: (n) => `Afficher ${n} de plus`,
  },
  en: {
    sections: {
      connection: { label: "Connection", description: "Checkmk API" },
      realtime: { label: "Real time", description: "Webhook" },
      sync: { label: "Sync", description: "Interval and pauses" },
      mapping: { label: "Mapping", description: "Hosts ↔ devices" },
      logs: { label: "Logs", description: "Syncs and webhook" },
    },
    backupTitle: "Backup sync",
    backupDesc: "Reads the whole fleet regularly and catches what the webhook missed.",
    backupWithWebhook: "Webhook on: 60 min is enough.",
    backupWithoutWebhook:
      "Without the webhook, this is the only source of alerts: 5 to 15 min advised.",
    backupBumped: "Set to 60 min: click Save to apply it.",
    suspendTitle: "Suspend",
    realtimeTitle: "Real-time alerts",
    realtimeDesc: "Checkmk calls Veritas on every state change: alerts arrive within seconds.",
    enable: "Enable the webhook",
    enableHint: "Otherwise alerts wait for the next sync.",
    triggerSync: "Read the host on every call",
    triggerSyncHint: "Recommended.",
    url: "URL to call",
    secret: "Secret",
    secretSet: (hint) => `Set (ends with ${hint})`,
    secretNone: "None",
    secretShownOnce: "Copy this secret now: it will not be shown again.",
    rotate: "Generate a new secret",
    rotateConfirm: "The current secret will stop working immediately. Continue?",
    cancel: "Cancel",
    copy: "Copy",
    copied: "Copied",
    webhookTest: {
      title: "Check",
      button: "Test the webhook",
      testing: "Testing…",
      ok: (ms) =>
        `Veritas answers (${ms} ms): secret and activation are fine. This test starts from Veritas itself: only a call from Checkmk proves its notification rule works.`,
      disabled: "Turn real-time alerts on first.",
      noSecret: "No secret: turn real-time alerts on again to generate one.",
      failed: (reason) => `The webhook does not answer properly (${reason}).`,
      lastTitle: "Last call",
      never: "No call received from Checkmk.",
      neverCalled:
        "Checkmk has never called Veritas yet: its notification rule is not in place, or the Checkmk server cannot reach this URL. Follow the setup below.",
      last: ({ when, host, state }) => `${when} · ${host || "?"}${state ? ` · ${state}` : ""}`,
      count: (n) => `${n} call(s) in 24 h`,
      statuses: {
        processed: "processed",
        ignored: "host not linked",
        failed: "failed",
        pending: "running",
        rejected: "refused",
      },
      calls: {
        title: "Latest calls received",
        hint: "An alert missing here was not sent by Checkmk: check its notification rule.",
        empty: "No call received from Checkmk.",
        emptyHint: "The setup is in Real time › Setup in Checkmk.",
        received: "Received",
        host: "Host",
        service: "Service · state",
        result: "Result",
        hostState: "Host state",
        created: (n) => `${n} alert(s) created`,
        noNewAlert: "Processed, no new alert",
        processed: "Processed",
        ignored: "Host not linked to a device",
        failed: "Processing failed",
        pending: "Running…",
        rejectedSecret: "Refused: invalid secret",
        rejectedDisabled: "Refused: webhook turned off",
        took: (s) => `processed in ${s} s`,
      },
      fromCheckmk: "From Checkmk: Commands › Fake check results › Critical on a linked host.",
    },
    setupTitle: "Setup in Checkmk",
    setupSteps: [
      "On the Checkmk server, as the site user (omd su <site>): save the script below as ~/local/share/check_mk/notifications/veritas and make it executable (chmod +x).",
      "Setup › Events › Notifications: add a notification rule using the “Veritas” method.",
      "Method parameters (“Call with the following parameters”): 1 = the URL above, 2 = the secret.",
      "Recipient: a single user, otherwise Checkmk calls Veritas once per contact. No condition: all hosts.",
      "Activate changes, then Commands › Fake check results › Critical on a linked host: the call shows in “Last call” and in Logs › Webhook.",
    ],
    checkFromCheckmk: {
      title: "Nothing arrives?",
      hint: "Run this command on the Checkmk server: it calls Veritas the way the script does.",
      replaceSecret: "Replace SECRET with the secret.",
      expected:
        'Expected answer: {"ok":true,…}, and the call shows in Logs › Webhook (“host not linked”: normal for this test). A network or certificate error: the Checkmk server cannot reach this URL (DNS, firewall, proxy).',
      log: "On the Checkmk side, ~/var/log/notify.log shows every call of the script and its answer.",
    },
    logs: {
      tabSyncs: "Syncs",
      tabWebhook: "Webhook",
      hint: "Click a row for details.",
      started: "Start",
      finished: "End",
      duration: "Duration",
      trigger: "Trigger",
      mode: "Mode",
      hosts: "Hosts",
      synced: "Synced",
      skipped: "Skipped",
      failed: "Failed",
      alerts: "Alerts",
      alertsValue: (c, r) => `${c} created · ${r} resolved`,
      interval: "Interval",
      intervalValue: (m) => `${m} min`,
      failuresTitle: "Failed hosts",
      failuresCapped: (shown, total) => `first ${shown} of ${total}`,
      noFailure: "No failure.",
      failureCauses: {
        host_not_found: {
          label: "Host not found in Checkmk",
          fix: "It was renamed, deleted or moved to another site. Fix the equipment's host name in the Mapping tab, or remove its mapping.",
        },
        not_mapped: {
          label: "Equipment no longer linked",
          fix: "The equipment was deleted, moved to another client or unmapped. Map it again or remove it.",
        },
        checkmk_timeout: {
          label: "Checkmk too slow",
          fix: "Checkmk did not answer in time. If it is always the same host, it probably has many services.",
        },
        host_timeout: {
          label: "Timed out",
          fix: "Syncing this host took more than 2 minutes. If it happens again, it probably has many services.",
        },
        checkmk_unreachable: {
          label: "Checkmk unreachable",
          fix: "Veritas cannot reach Checkmk: check the URL and connection in the Connection tab.",
        },
        checkmk_error: {
          label: "Error returned by Checkmk",
          fix: "Checkmk refused the request: check the permissions of the account in the Connection tab.",
        },
      },
      surveillanceSuspended: "Monitoring was suspended during this sync.",
      running: "Running…",
      received: "Received",
      processedAt: "Processed",
      host: "Host",
      service: "Service",
      state: "State",
      kind: "Type",
      kindHost: "Host",
      kindService: "Service",
      equipments: "Devices read",
      created: "Alerts created",
      result: "Result",
      why: {
        ignored: "No Veritas device is linked to this host: link it in the Mapping tab.",
        rejectedSecret:
          "The secret sent does not match: copy it again into the Checkmk notification rule.",
        rejectedDisabled: "The webhook was turned off when the call came in.",
        noNewAlert: "Host read, no new alert (already open or criterion turned off).",
        failed: "Error while reading the host.",
        created: "Alert created in the supervision centre.",
      },
      seconds: (s) => `${s} s`,
      minutes: (m, s) => `${m} min ${s} s`,
    },
    saved: "Webhook settings saved",
    loadError: "Could not load webhook settings",
    mappingTitle: "Mapping assistant",
    mappingDesc: "Matches Checkmk hosts with unmapped devices (IP, name, client).",
    analyse: "Analyse",
    analysing: "Analysing…",
    stats: (s) =>
      `${s.hosts} Checkmk hosts · ${s.mappedHosts} mapped · ${s.unmappedHosts} unmapped · ${s.unmappedEquipment} devices without host`,
    suggestionsTitle: (n) => `${n} suggestion${n > 1 ? "s" : ""}`,
    noSuggestion: "No suggestion: nothing matches reliably.",
    selectHigh: "Select confident ones",
    apply: (n) => `Map ${n} device${n > 1 ? "s" : ""}`,
    applying: (done, total) => `Mapping ${done}/${total}…`,
    applied: (ok, failed) => (failed ? `${ok} mapped, ${failed} failed` : `${ok} device(s) mapped`),
    colHost: "Checkmk host",
    colEquipment: "Veritas device",
    colWhy: "Match",
    high: "Confident",
    medium: "Check",
    reasons: { ip: "IP", name: "Name", partial: "Similar name", client: "Client" },
    unmappedTitle: (n) => `Hosts without device (${n})`,
    unmappedHint:
      "These hosts are not linked to any device, so they do not reach the supervision centre. Create the device on the client record or map it from there.",
    ambiguous: "Several possible devices",
    linkedTo: (name, client) => `Already linked to ${name}${client ? ` (${client})` : ""}`,
    showMore: (n) => `Show ${n} more`,
  },
  de: {
    sections: {
      realtime: { label: "Echtzeit", description: "Benachrichtigungs-Webhook" },
      sync: { label: "Synchronisation", description: "Webhook und Ersatz-Sync" },
      mapping: { label: "Zuordnung", description: "Hosts und Geräte abgleichen" },
    },
    realtimeTitle: "Echtzeit-Alarme",
    realtimeDesc:
      "Checkmk benachrichtigt Veritas, sobald ein Host oder Dienst seinen Status ändert. Veritas liest dann nur diesen Host und aktualisiert das Überwachungszentrum in Sekunden.",
    enable: "Webhook aktivieren",
    enableHint: "Ohne Webhook kommen Alarme erst mit der nächsten Synchronisierung.",
    triggerSync: "Host bei jeder Benachrichtigung in Checkmk lesen",
    triggerSyncHint: "Empfohlen. Deaktiviert werden nur die gespeicherten Daten neu bewertet.",
    url: "Aufzurufende URL",
    secret: "Geheimnis",
    secretSet: (hint) => `Gesetzt (endet auf ${hint})`,
    secretNone: "Keins",
    secretShownOnce: "Kopieren Sie das Geheimnis jetzt: Es wird nicht erneut angezeigt.",
    rotate: "Neues Geheimnis erzeugen",
    rotateConfirm: "Das aktuelle Geheimnis funktioniert sofort nicht mehr. Fortfahren?",
    cancel: "Abbrechen",
    copy: "Kopieren",
    copied: "Kopiert",
    setupTitle: "Einrichtung in Checkmk",
    setupSteps: [
      "Auf dem Checkmk-Server als Site-Benutzer (omd su <site>): Skript unten als ~/local/share/check_mk/notifications/veritas speichern und ausführbar machen (chmod +x).",
      "Setup › Events › Notifications: Benachrichtigungsregel mit der Methode „Veritas“ anlegen.",
      "Parameter der Methode („Call with the following parameters“): 1 = die URL oben, 2 = das Geheimnis.",
      "Empfänger: ein einziger Benutzer, sonst ruft Checkmk Veritas einmal pro Kontakt auf. Keine Bedingung: alle Hosts.",
      "Änderungen aktivieren, dann Commands › Fake check results › Critical auf einem verknüpften Host: Der Aufruf erscheint in Logs › Webhook.",
    ],
    checkFromCheckmk: {
      title: "Kommt nichts an?",
      hint: "Diesen Befehl auf dem Checkmk-Server ausführen: Er ruft Veritas wie das Skript auf.",
      replaceSecret: "SECRET durch das Geheimnis ersetzen.",
      expected:
        'Erwartete Antwort: {"ok":true,…}, und der Aufruf erscheint in Logs › Webhook („Host nicht verknüpft“: normal für diesen Test). Netzwerk- oder Zertifikatsfehler: Der Checkmk-Server erreicht diese URL nicht (DNS, Firewall, Proxy).',
      log: "Auf der Checkmk-Seite zeigt ~/var/log/notify.log jeden Aufruf des Skripts und seine Antwort.",
    },
    saved: "Webhook-Einstellungen gespeichert",
    loadError: "Webhook-Einstellungen konnten nicht geladen werden",
    mappingTitle: "Zuordnungsassistent",
    mappingDesc:
      "Veritas vergleicht Checkmk-Hosts mit nicht zugeordneten Geräten: gleiche IP, gleicher Name, Kundenname im Checkmk-Ordner. Vorschläge gesammelt übernehmen; jede Zuordnung wird im Geräteverlauf protokolliert.",
    analyse: "Analysieren",
    analysing: "Analyse…",
    stats: (s) =>
      `${s.hosts} Checkmk-Hosts · ${s.mappedHosts} zugeordnet · ${s.unmappedHosts} offen · ${s.unmappedEquipment} Geräte ohne Host`,
    suggestionsTitle: (n) => `${n} Vorschl${n > 1 ? "äge" : "ag"}`,
    noSuggestion: "Kein Vorschlag: nichts passt zuverlässig.",
    selectHigh: "Sichere auswählen",
    apply: (n) => `${n} Gerät${n > 1 ? "e" : ""} zuordnen`,
    applying: (done, total) => `Zuordnung ${done}/${total}…`,
    applied: (ok, failed) =>
      failed ? `${ok} zugeordnet, ${failed} fehlgeschlagen` : `${ok} Gerät(e) zugeordnet`,
    colHost: "Checkmk-Host",
    colEquipment: "Veritas-Gerät",
    colWhy: "Übereinstimmung",
    high: "Sicher",
    medium: "Prüfen",
    reasons: { ip: "IP", name: "Name", partial: "Ähnlicher Name", client: "Kunde" },
    unmappedTitle: (n) => `Hosts ohne Gerät (${n})`,
    unmappedHint:
      "Diese Hosts sind keinem Gerät zugeordnet und erscheinen nicht im Überwachungszentrum.",
    ambiguous: "Mehrere mögliche Geräte",
    linkedTo: (name, client) => `Bereits verknüpft mit ${name}${client ? ` (${client})` : ""}`,
    showMore: (n) => `${n} weitere anzeigen`,
  },
  it: {
    sections: {
      realtime: { label: "Tempo reale", description: "Webhook di notifica" },
      sync: { label: "Sincronizzazione", description: "Webhook e sync di riserva" },
      mapping: { label: "Mappatura", description: "Abbinare host e dispositivi" },
    },
    realtimeTitle: "Avvisi in tempo reale",
    realtimeDesc:
      "Checkmk avvisa Veritas appena un host o un servizio cambia stato. Veritas rilegge solo quell'host e aggiorna il centro di supervisione in pochi secondi.",
    enable: "Attiva il webhook",
    enableHint: "Senza webhook, gli avvisi arrivano alla sincronizzazione successiva.",
    triggerSync: "Rileggere l'host in Checkmk a ogni notifica",
    triggerSyncHint: "Consigliato. Se disattivato, vengono rianalizzati solo i dati salvati.",
    url: "URL da chiamare",
    secret: "Segreto",
    secretSet: (hint) => `Impostato (termina con ${hint})`,
    secretNone: "Nessuno",
    secretShownOnce: "Copia ora il segreto: non verrà più mostrato.",
    rotate: "Genera un nuovo segreto",
    rotateConfirm: "Il segreto attuale smetterà subito di funzionare. Continuare?",
    cancel: "Annulla",
    copy: "Copia",
    copied: "Copiato",
    setupTitle: "Configurazione in Checkmk",
    setupSteps: [
      "Sul server Checkmk, come utente del sito (omd su <site>): salva lo script qui sotto in ~/local/share/check_mk/notifications/veritas e rendilo eseguibile (chmod +x).",
      "Setup › Events › Notifications: aggiungi una regola di notifica con il metodo «Veritas».",
      "Parametri del metodo («Call with the following parameters»): 1 = l'URL qui sopra, 2 = il segreto.",
      "Destinatario: un solo utente, altrimenti Checkmk chiama Veritas una volta per contatto. Nessuna condizione: tutti gli host.",
      "Attiva le modifiche, poi Commands › Fake check results › Critical su un host collegato: la chiamata compare in Logs › Webhook.",
    ],
    checkFromCheckmk: {
      title: "Non arriva nulla?",
      hint: "Esegui questo comando sul server Checkmk: chiama Veritas come lo script.",
      replaceSecret: "Sostituisci SECRET con il segreto.",
      expected:
        'Risposta attesa: {"ok":true,…}, e la chiamata compare in Logs › Webhook («host non collegato»: normale per questo test). Errore di rete o di certificato: il server Checkmk non raggiunge questo URL (DNS, firewall, proxy).',
      log: "Lato Checkmk, ~/var/log/notify.log mostra ogni chiamata dello script e la sua risposta.",
    },
    saved: "Impostazioni del webhook salvate",
    loadError: "Impossibile caricare le impostazioni del webhook",
    mappingTitle: "Assistente di mappatura",
    mappingDesc:
      "Veritas confronta gli host Checkmk con i dispositivi non mappati: stesso IP, stesso nome, nome del cliente nella cartella Checkmk. Conferma i suggerimenti in un colpo solo; ogni mappatura viene registrata nello storico del dispositivo.",
    analyse: "Analizza",
    analysing: "Analisi…",
    stats: (s) =>
      `${s.hosts} host Checkmk · ${s.mappedHosts} mappati · ${s.unmappedHosts} non mappati · ${s.unmappedEquipment} dispositivi senza host`,
    suggestionsTitle: (n) => `${n} suggeriment${n > 1 ? "i" : "o"}`,
    noSuggestion: "Nessun suggerimento: nessuna corrispondenza affidabile.",
    selectHigh: "Seleziona quelli sicuri",
    apply: (n) => `Mappa ${n} dispositiv${n > 1 ? "i" : "o"}`,
    applying: (done, total) => `Mappatura ${done}/${total}…`,
    applied: (ok, failed) =>
      failed ? `${ok} mappati, ${failed} non riusciti` : `${ok} dispositivo/i mappato/i`,
    colHost: "Host Checkmk",
    colEquipment: "Dispositivo Veritas",
    colWhy: "Corrispondenza",
    high: "Sicura",
    medium: "Da verificare",
    reasons: { ip: "IP", name: "Nome", partial: "Nome simile", client: "Cliente" },
    unmappedTitle: (n) => `Host senza dispositivo (${n})`,
    unmappedHint:
      "Questi host non sono collegati ad alcun dispositivo e non compaiono nel centro di supervisione.",
    ambiguous: "Più dispositivi possibili",
    linkedTo: (name, client) => `Già collegato a ${name}${client ? ` (${client})` : ""}`,
    showMore: (n) => `Mostra altri ${n}`,
  },
  es: {
    sections: {
      realtime: { label: "Tiempo real", description: "Webhook de notificación" },
      sync: { label: "Sincronización", description: "Webhook y sincronización de respaldo" },
      mapping: { label: "Mapeo", description: "Emparejar hosts y equipos" },
    },
    realtimeTitle: "Alertas en tiempo real",
    realtimeDesc:
      "Checkmk avisa a Veritas en cuanto un host o servicio cambia de estado. Veritas vuelve a leer solo ese host y actualiza el centro de supervisión en segundos.",
    enable: "Activar el webhook",
    enableHint: "Sin webhook, las alertas llegan en la siguiente sincronización.",
    triggerSync: "Leer el host en Checkmk en cada notificación",
    triggerSyncHint: "Recomendado. Desactivado, solo se reevalúan los datos guardados.",
    url: "URL a llamar",
    secret: "Secreto",
    secretSet: (hint) => `Definido (termina en ${hint})`,
    secretNone: "Ninguno",
    secretShownOnce: "Copie el secreto ahora: no se volverá a mostrar.",
    rotate: "Generar un nuevo secreto",
    rotateConfirm: "El secreto actual dejará de funcionar de inmediato. ¿Continuar?",
    cancel: "Cancelar",
    copy: "Copiar",
    copied: "Copiado",
    setupTitle: "Configuración en Checkmk",
    setupSteps: [
      "En el servidor Checkmk, como usuario del sitio (omd su <site>): guarde el script de abajo en ~/local/share/check_mk/notifications/veritas y hágalo ejecutable (chmod +x).",
      "Setup › Events › Notifications: añada una regla de notificación con el método «Veritas».",
      "Parámetros del método («Call with the following parameters»): 1 = la URL de arriba, 2 = el secreto.",
      "Destinatario: un solo usuario; si no, Checkmk llama a Veritas una vez por contacto. Sin condiciones: todos los hosts.",
      "Active los cambios y luego Commands › Fake check results › Critical en un host vinculado: la llamada aparece en Logs › Webhook.",
    ],
    checkFromCheckmk: {
      title: "¿No llega nada?",
      hint: "Ejecute este comando en el servidor Checkmk: llama a Veritas igual que el script.",
      replaceSecret: "Sustituya SECRET por el secreto.",
      expected:
        'Respuesta esperada: {"ok":true,…}, y la llamada aparece en Logs › Webhook («host no vinculado»: normal en esta prueba). Error de red o de certificado: el servidor Checkmk no llega a esta URL (DNS, cortafuegos, proxy).',
      log: "En Checkmk, ~/var/log/notify.log muestra cada llamada del script y su respuesta.",
    },
    saved: "Ajustes del webhook guardados",
    loadError: "No se pudieron cargar los ajustes del webhook",
    mappingTitle: "Asistente de mapeo",
    mappingDesc:
      "Veritas compara los hosts de Checkmk con los equipos sin mapear: misma IP, mismo nombre, nombre del cliente en la carpeta de Checkmk. Acepte las sugerencias de una vez; cada mapeo queda en el historial del equipo.",
    analyse: "Analizar",
    analysing: "Analizando…",
    stats: (s) =>
      `${s.hosts} hosts Checkmk · ${s.mappedHosts} mapeados · ${s.unmappedHosts} sin mapear · ${s.unmappedEquipment} equipos sin host`,
    suggestionsTitle: (n) => `${n} sugerencia${n > 1 ? "s" : ""}`,
    noSuggestion: "Sin sugerencias: nada coincide de forma fiable.",
    selectHigh: "Seleccionar las seguras",
    apply: (n) => `Mapear ${n} equipo${n > 1 ? "s" : ""}`,
    applying: (done, total) => `Mapeando ${done}/${total}…`,
    applied: (ok, failed) =>
      failed ? `${ok} mapeados, ${failed} con error` : `${ok} equipo(s) mapeado(s)`,
    colHost: "Host Checkmk",
    colEquipment: "Equipo Veritas",
    colWhy: "Coincidencia",
    high: "Segura",
    medium: "Revisar",
    reasons: { ip: "IP", name: "Nombre", partial: "Nombre parecido", client: "Cliente" },
    unmappedTitle: (n) => `Hosts sin equipo (${n})`,
    unmappedHint:
      "Estos hosts no están vinculados a ningún equipo y no aparecen en el centro de supervisión.",
    ambiguous: "Varios equipos posibles",
    linkedTo: (name, client) => `Ya vinculado a ${name}${client ? ` (${client})` : ""}`,
    showMore: (n) => `Mostrar ${n} más`,
  },
};

export function getCheckmkLot1Copy(locale) {
  const lang = String(locale || "fr")
    .slice(0, 2)
    .toLowerCase();
  // Une clé absente d'une langue retombe sur l'anglais plutôt que de s'afficher vide.
  return { ...COPY.en, ...(COPY[lang] || COPY.fr) };
}

/** Checkmk notification script: parameter 1 = URL, parameter 2 = secret. */
/*
 * En Python (livré avec chaque site Checkmk) et non en bash : le JSON reste valide quel que
 * soit le nom du service (guillemets, antislash), et chaque échec est écrit dans
 * ~/var/log/notify.log. La 2e ligne (« # Veritas ») est le nom de la méthode dans Checkmk.
 * Code de sortie : 2 = refus définitif (secret, webhook coupé), 1 = réseau, Checkmk peut réessayer.
 */
export const CHECKMK_NOTIFY_SCRIPT = `#!/usr/bin/env python3
# Veritas
# Checkmk notification script. Rule parameters: 1 = Veritas URL, 2 = secret.
import json
import os
import sys
import urllib.error
import urllib.request

env = os.environ
url = env.get("NOTIFY_PARAMETER_1", "").strip()
secret = env.get("NOTIFY_PARAMETER_2", "").strip()
if not url or not secret:
    print("Veritas: parameter 1 (URL) and parameter 2 (secret) are required", file=sys.stderr)
    sys.exit(2)

what = env.get("NOTIFY_WHAT", "")
is_service = what == "SERVICE"
body = {
    "host_name": env.get("NOTIFY_HOSTNAME", ""),
    "what": what,
    "service": env.get("NOTIFY_SERVICEDESC", "") if is_service else "",
    "state": env.get("NOTIFY_SERVICESTATE" if is_service else "NOTIFY_HOSTSTATE", ""),
}
request = urllib.request.Request(
    url,
    data=json.dumps(body).encode("utf-8"),
    headers={"Content-Type": "application/json", "X-Veritas-Webhook-Secret": secret},
    method="POST",
)
try:
    with urllib.request.urlopen(request, timeout=10) as response:
        print(f"Veritas: HTTP {response.status}")
except urllib.error.HTTPError as err:
    # 401 = wrong secret, 403 = webhook turned off in Veritas: retrying will not help.
    print(f"Veritas: HTTP {err.code} {err.read()[:200]!r}", file=sys.stderr)
    sys.exit(2)
except Exception as err:
    # DNS, firewall, TLS certificate: Veritas could not be reached.
    print(f"Veritas: {err}", file=sys.stderr)
    sys.exit(1)
`;

/** Commande à lancer sur le serveur Checkmk : prouve qu'il joint Veritas avec ce secret. */
export function checkmkWebhookCurlTest(url, secret) {
  const body = JSON.stringify({ host_name: "test-from-checkmk", state: "OK", what: "TEST" });
  return [
    `curl -sS -m 10 -X POST "${url}"`,
    `  -H "Content-Type: application/json"`,
    `  -H "X-Veritas-Webhook-Secret: ${secret || "SECRET"}"`,
    `  -d '${body}'`,
  ].join(" \\\n");
}
