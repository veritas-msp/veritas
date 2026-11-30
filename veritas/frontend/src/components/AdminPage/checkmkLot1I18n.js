/** Copy for the Checkmk "Real time" and "Mapping" sections of the integration modal. */
const COPY = {
  fr: {
    sections: {
      realtime: { label: "Temps réel", description: "Webhook de notification" },
      mapping: { label: "Mapping", description: "Rapprocher hôtes et équipements" },
    },
    realtimeTitle: "Alertes en temps réel",
    realtimeDesc:
      "Checkmk prévient Veritas dès qu’un hôte ou un service change d’état. Veritas relit alors uniquement cet hôte et met à jour le centre de supervision en quelques secondes, sans attendre la prochaine synchronisation.",
    enable: "Activer le webhook",
    enableHint: "Sans webhook, les alertes arrivent à la synchronisation suivante.",
    triggerSync: "Relire l’hôte dans Checkmk à chaque notification",
    triggerSyncHint:
      "Recommandé. Désactivé, seule l’analyse des données déjà connues est relancée.",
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
    setupTitle: "Mise en place dans Checkmk",
    setupSteps: [
      "Copiez le script ci-dessous dans ~/local/share/check_mk/notifications/veritas sur le serveur Checkmk, puis rendez-le exécutable (chmod +x).",
      "Configuration › Notifications : ajoutez une règle avec la méthode « veritas ».",
      "Paramètre 1 : l’URL ci-dessus. Paramètre 2 : le secret.",
      "Activez les changements, puis provoquez une alerte de test.",
    ],
    saved: "Réglages du webhook enregistrés",
    loadError: "Impossible de charger les réglages du webhook",
    mappingTitle: "Assistant de mapping",
    mappingDesc:
      "Veritas compare les hôtes Checkmk aux équipements non mappés : même adresse IP, même nom, nom du client dans le dossier Checkmk. Validez les suggestions en une fois ; chaque mapping est enregistré dans l’historique de l’équipement.",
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
    showMore: (n) => `Afficher ${n} de plus`,
  },
  en: {
    sections: {
      realtime: { label: "Real time", description: "Notification webhook" },
      mapping: { label: "Mapping", description: "Match hosts and devices" },
    },
    realtimeTitle: "Real-time alerts",
    realtimeDesc:
      "Checkmk notifies Veritas as soon as a host or service changes state. Veritas then reads only that host and updates the supervision centre within seconds, without waiting for the next sync.",
    enable: "Enable the webhook",
    enableHint: "Without the webhook, alerts arrive at the next sync.",
    triggerSync: "Read the host from Checkmk on every notification",
    triggerSyncHint: "Recommended. When off, only the stored data is evaluated again.",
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
    setupTitle: "Setup in Checkmk",
    setupSteps: [
      "Copy the script below to ~/local/share/check_mk/notifications/veritas on the Checkmk server and make it executable (chmod +x).",
      "Setup › Notifications: add a rule using the “veritas” method.",
      "Parameter 1: the URL above. Parameter 2: the secret.",
      "Activate changes, then trigger a test alert.",
    ],
    saved: "Webhook settings saved",
    loadError: "Could not load webhook settings",
    mappingTitle: "Mapping assistant",
    mappingDesc:
      "Veritas compares Checkmk hosts with unmapped devices: same IP address, same name, client name in the Checkmk folder. Accept suggestions in one go; each mapping is recorded in the device history.",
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
    showMore: (n) => `Show ${n} more`,
  },
  de: {
    sections: {
      realtime: { label: "Echtzeit", description: "Benachrichtigungs-Webhook" },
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
      "Kopieren Sie das Skript nach ~/local/share/check_mk/notifications/veritas auf dem Checkmk-Server und machen Sie es ausführbar (chmod +x).",
      "Setup › Benachrichtigungen: Regel mit der Methode „veritas“ anlegen.",
      "Parameter 1: die URL oben. Parameter 2: das Geheimnis.",
      "Änderungen aktivieren und einen Testalarm auslösen.",
    ],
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
    showMore: (n) => `${n} weitere anzeigen`,
  },
  it: {
    sections: {
      realtime: { label: "Tempo reale", description: "Webhook di notifica" },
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
      "Copia lo script in ~/local/share/check_mk/notifications/veritas sul server Checkmk e rendilo eseguibile (chmod +x).",
      "Setup › Notifiche: aggiungi una regola con il metodo «veritas».",
      "Parametro 1: l'URL qui sopra. Parametro 2: il segreto.",
      "Attiva le modifiche e provoca un avviso di prova.",
    ],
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
    showMore: (n) => `Mostra altri ${n}`,
  },
  es: {
    sections: {
      realtime: { label: "Tiempo real", description: "Webhook de notificación" },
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
      "Copie el script en ~/local/share/check_mk/notifications/veritas en el servidor Checkmk y hágalo ejecutable (chmod +x).",
      "Setup › Notificaciones: añada una regla con el método «veritas».",
      "Parámetro 1: la URL de arriba. Parámetro 2: el secreto.",
      "Active los cambios y provoque una alerta de prueba.",
    ],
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
    showMore: (n) => `Mostrar ${n} más`,
  },
};

export function getCheckmkLot1Copy(locale) {
  const lang = String(locale || "fr")
    .slice(0, 2)
    .toLowerCase();
  return COPY[lang] || COPY.fr;
}

/** Checkmk notification script: parameter 1 = URL, parameter 2 = secret. */
export const CHECKMK_NOTIFY_SCRIPT = `#!/bin/bash
# Veritas
# Checkmk notification script. Rule parameters: 1 = Veritas URL, 2 = secret.
STATE="\${NOTIFY_SERVICESTATE:-$NOTIFY_HOSTSTATE}"
curl -fsS -m 10 -X POST "$NOTIFY_PARAMETER_1" \\
  -H "Content-Type: application/json" \\
  -H "X-Veritas-Webhook-Secret: $NOTIFY_PARAMETER_2" \\
  -d "{\\"host_name\\":\\"$NOTIFY_HOSTNAME\\",\\"state\\":\\"$STATE\\",\\"what\\":\\"$NOTIFY_WHAT\\",\\"service\\":\\"$NOTIFY_SERVICEDESC\\"}"
`;
