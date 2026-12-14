/** Textes de la section « Supervision » du portail client (alertes et état de leur traitement). */
import { normalizeLocale } from "../../i18n/translate";

const fr = {
  units: { min: "min", h: "h", d: "j" },
  nav: "Supervision",
  title: "Supervision",
  subtitle:
    "Ce que nos outils surveillent sur votre parc, et où en est le traitement de chaque alerte.",
  loading: "Chargement des alertes…",
  loadError: "Impossible de charger les alertes de supervision.",
  retry: "Réessayer",
  stats: {
    active: "Alertes en cours",
    critical: "Critiques",
    inProgress: "Prises en charge",
    resolved: "Résolues (90 jours)",
  },
  tabs: { aria: "Alertes", active: "En cours", resolved: "Résolues" },
  allGood: "Tout fonctionne normalement",
  allGoodText: "Aucune alerte en cours sur vos équipements.",
  emptyResolved: "Aucune alerte résolue ces 90 derniers jours.",
  columns: {
    alert: "Alerte",
    equipment: "Équipement",
    status: "Traitement",
    raised: "Détectée le",
    resolved: "Résolue le",
    duration: "Durée",
  },
  severity: { critical: "Critique", warning: "Avertissement", info: "Information" },
  status: {
    detected: "Détectée",
    in_progress: "Prise en charge",
    waiting: "En attente",
    recovering: "En observation",
    resolved: "Résolue",
  },
  statusHint: {
    detected: "Notre équipe a été alertée.",
    in_progress: "Un technicien s'en occupe.",
    waiting: "Le traitement attend un élément (pièce, fournisseur, votre retour…).",
    recovering: "Le problème ne se manifeste plus : nous vérifions qu'il ne revient pas.",
    resolved: "Le problème est résolu.",
  },
  kind: {
    no_data: "Plus de remontée de supervision",
    probe: "Anomalie détectée par la supervision",
  },
  followNumber: "Suivi n° {number}",
  ticket: "Ticket #{number}",
  occurrences: "Survenue {count} fois",
  since: "depuis {age}",
  steps: { raised: "Détectée", taken: "Prise en charge", resolved: "Résolue" },
  dashboard: {
    title: "Supervision",
    seeAll: "Voir la supervision",
    ok: "Tout va bien",
    alertsOne: "{count} alerte en cours",
    alertsMany: "{count} alertes en cours",
  },
  devices: { alertsOne: "{count} alerte", alertsMany: "{count} alertes" },
};

const en = {
  units: { min: "min", h: "h", d: "d" },
  nav: "Monitoring",
  title: "Monitoring",
  subtitle: "What our tools monitor on your IT, and where each alert stands.",
  loading: "Loading alerts…",
  loadError: "Could not load monitoring alerts.",
  retry: "Retry",
  stats: {
    active: "Active alerts",
    critical: "Critical",
    inProgress: "Being handled",
    resolved: "Resolved (90 days)",
  },
  tabs: { aria: "Alerts", active: "Active", resolved: "Resolved" },
  allGood: "Everything is running normally",
  allGoodText: "No active alert on your equipment.",
  emptyResolved: "No alert resolved in the last 90 days.",
  columns: {
    alert: "Alert",
    equipment: "Equipment",
    status: "Handling",
    raised: "Detected on",
    resolved: "Resolved on",
    duration: "Duration",
  },
  severity: { critical: "Critical", warning: "Warning", info: "Information" },
  status: {
    detected: "Detected",
    in_progress: "Being handled",
    waiting: "On hold",
    recovering: "Under observation",
    resolved: "Resolved",
  },
  statusHint: {
    detected: "Our team has been notified.",
    in_progress: "A technician is working on it.",
    waiting: "Handling is waiting on something (a part, a supplier, your reply…).",
    recovering: "The problem no longer shows: we are making sure it does not come back.",
    resolved: "The problem is solved.",
  },
  kind: {
    no_data: "No monitoring data received",
    probe: "Issue detected by monitoring",
  },
  followNumber: "Case #{number}",
  ticket: "Ticket #{number}",
  occurrences: "Occurred {count} times",
  since: "for {age}",
  steps: { raised: "Detected", taken: "Handled", resolved: "Resolved" },
  dashboard: {
    title: "Monitoring",
    seeAll: "View monitoring",
    ok: "All good",
    alertsOne: "{count} active alert",
    alertsMany: "{count} active alerts",
  },
  devices: { alertsOne: "{count} alert", alertsMany: "{count} alerts" },
};

const de = {
  ...en,
  units: { min: "Min.", h: "Std.", d: "Tg." },
  nav: "Überwachung",
  title: "Überwachung",
  subtitle: "Was unsere Tools in Ihrer IT überwachen und wie weit jede Warnung bearbeitet ist.",
  loading: "Warnungen werden geladen…",
  loadError: "Überwachungswarnungen konnten nicht geladen werden.",
  retry: "Erneut versuchen",
  stats: {
    active: "Aktive Warnungen",
    critical: "Kritisch",
    inProgress: "In Bearbeitung",
    resolved: "Behoben (90 Tage)",
  },
  tabs: { aria: "Warnungen", active: "Aktiv", resolved: "Behoben" },
  allGood: "Alles läuft normal",
  allGoodText: "Keine aktive Warnung auf Ihren Geräten.",
  emptyResolved: "In den letzten 90 Tagen wurde keine Warnung behoben.",
  columns: {
    alert: "Warnung",
    equipment: "Gerät",
    status: "Bearbeitung",
    raised: "Erkannt am",
    resolved: "Behoben am",
    duration: "Dauer",
  },
  severity: { critical: "Kritisch", warning: "Warnung", info: "Information" },
  status: {
    detected: "Erkannt",
    in_progress: "In Bearbeitung",
    waiting: "Wartend",
    recovering: "Unter Beobachtung",
    resolved: "Behoben",
  },
  statusHint: {
    detected: "Unser Team wurde benachrichtigt.",
    in_progress: "Ein Techniker kümmert sich darum.",
    waiting: "Die Bearbeitung wartet auf etwas (Ersatzteil, Lieferant, Ihre Antwort…).",
    recovering: "Das Problem tritt nicht mehr auf: Wir prüfen, ob es wiederkommt.",
    resolved: "Das Problem ist behoben.",
  },
  kind: {
    no_data: "Keine Überwachungsdaten mehr",
    probe: "Von der Überwachung erkanntes Problem",
  },
  followNumber: "Vorgang Nr. {number}",
  occurrences: "{count}-mal aufgetreten",
  since: "seit {age}",
  steps: { raised: "Erkannt", taken: "Bearbeitet", resolved: "Behoben" },
  dashboard: {
    title: "Überwachung",
    seeAll: "Überwachung anzeigen",
    ok: "Alles in Ordnung",
    alertsOne: "{count} aktive Warnung",
    alertsMany: "{count} aktive Warnungen",
  },
  devices: { alertsOne: "{count} Warnung", alertsMany: "{count} Warnungen" },
};

const it = {
  ...en,
  units: { min: "min", h: "h", d: "g" },
  nav: "Monitoraggio",
  title: "Monitoraggio",
  subtitle: "Cosa monitorano i nostri strumenti sul vostro parco IT e a che punto è ogni allarme.",
  loading: "Caricamento allarmi…",
  loadError: "Impossibile caricare gli allarmi di monitoraggio.",
  retry: "Riprova",
  stats: {
    active: "Allarmi in corso",
    critical: "Critici",
    inProgress: "In gestione",
    resolved: "Risolti (90 giorni)",
  },
  tabs: { aria: "Allarmi", active: "In corso", resolved: "Risolti" },
  allGood: "Tutto funziona normalmente",
  allGoodText: "Nessun allarme in corso sui vostri dispositivi.",
  emptyResolved: "Nessun allarme risolto negli ultimi 90 giorni.",
  columns: {
    alert: "Allarme",
    equipment: "Dispositivo",
    status: "Gestione",
    raised: "Rilevato il",
    resolved: "Risolto il",
    duration: "Durata",
  },
  severity: { critical: "Critico", warning: "Avviso", info: "Informazione" },
  status: {
    detected: "Rilevato",
    in_progress: "In gestione",
    waiting: "In attesa",
    recovering: "In osservazione",
    resolved: "Risolto",
  },
  statusHint: {
    detected: "Il nostro team è stato avvisato.",
    in_progress: "Un tecnico se ne sta occupando.",
    waiting: "La gestione attende qualcosa (un pezzo, un fornitore, una vostra risposta…).",
    recovering: "Il problema non si manifesta più: verifichiamo che non ritorni.",
    resolved: "Il problema è risolto.",
  },
  kind: {
    no_data: "Nessun dato di monitoraggio ricevuto",
    probe: "Anomalia rilevata dal monitoraggio",
  },
  followNumber: "Pratica n. {number}",
  occurrences: "Verificato {count} volte",
  since: "da {age}",
  steps: { raised: "Rilevato", taken: "In gestione", resolved: "Risolto" },
  dashboard: {
    title: "Monitoraggio",
    seeAll: "Vedi il monitoraggio",
    ok: "Tutto bene",
    alertsOne: "{count} allarme in corso",
    alertsMany: "{count} allarmi in corso",
  },
  devices: { alertsOne: "{count} allarme", alertsMany: "{count} allarmi" },
};

const es = {
  ...en,
  units: { min: "min", h: "h", d: "d" },
  nav: "Supervisión",
  title: "Supervisión",
  subtitle: "Lo que nuestras herramientas supervisan en su parque y en qué punto está cada alerta.",
  loading: "Cargando alertas…",
  loadError: "No se pudieron cargar las alertas de supervisión.",
  retry: "Reintentar",
  stats: {
    active: "Alertas en curso",
    critical: "Críticas",
    inProgress: "En tratamiento",
    resolved: "Resueltas (90 días)",
  },
  tabs: { aria: "Alertas", active: "En curso", resolved: "Resueltas" },
  allGood: "Todo funciona con normalidad",
  allGoodText: "Ninguna alerta en curso en sus equipos.",
  emptyResolved: "Ninguna alerta resuelta en los últimos 90 días.",
  columns: {
    alert: "Alerta",
    equipment: "Equipo",
    status: "Tratamiento",
    raised: "Detectada el",
    resolved: "Resuelta el",
    duration: "Duración",
  },
  severity: { critical: "Crítica", warning: "Aviso", info: "Información" },
  status: {
    detected: "Detectada",
    in_progress: "En tratamiento",
    waiting: "En espera",
    recovering: "En observación",
    resolved: "Resuelta",
  },
  statusHint: {
    detected: "Nuestro equipo ha sido avisado.",
    in_progress: "Un técnico se está ocupando.",
    waiting: "El tratamiento espera algo (una pieza, un proveedor, su respuesta…).",
    recovering: "El problema ya no aparece: comprobamos que no vuelva.",
    resolved: "El problema está resuelto.",
  },
  kind: {
    no_data: "Sin datos de supervisión",
    probe: "Anomalía detectada por la supervisión",
  },
  followNumber: "Seguimiento n.º {number}",
  occurrences: "Ocurrida {count} veces",
  since: "desde hace {age}",
  steps: { raised: "Detectada", taken: "En tratamiento", resolved: "Resuelta" },
  dashboard: {
    title: "Supervisión",
    seeAll: "Ver la supervisión",
    ok: "Todo bien",
    alertsOne: "{count} alerta en curso",
    alertsMany: "{count} alertas en curso",
  },
  devices: { alertsOne: "{count} alerta", alertsMany: "{count} alertas" },
};

const COPY = { fr, en, de, it, es };

export function getPortalSupervisionCopy(locale) {
  return COPY[normalizeLocale(locale)] || COPY.fr;
}

/** Libellé d'une alerte : son titre, ou un libellé générique selon son type. */
export function portalAlertTitle(alert, copy) {
  if (alert?.title) return alert.title;
  return copy.kind?.[alert?.kind] || copy.kind?.probe || "";
}

/** Durée lisible : « 45 min », « 3 h 20 », « 2 j 4 h ». */
export function formatPortalDuration(ms, copy) {
  const u = copy.units || { min: "min", h: "h", d: "j" };
  const minutes = Math.max(0, Math.round((Number(ms) || 0) / 60000));
  if (minutes < 60) return `${minutes} ${u.min}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest ? `${hours} ${u.h} ${rest}` : `${hours} ${u.h}`;
  }
  const days = Math.floor(hours / 24);
  const restH = hours % 24;
  return restH ? `${days} ${u.d} ${restH} ${u.h}` : `${days} ${u.d}`;
}

export const PORTAL_SEVERITY_TONE = { critical: "danger", warning: "warn", info: "accent" };
export const PORTAL_STATUS_TONE = {
  detected: "danger",
  in_progress: "accent",
  waiting: "warn",
  recovering: "accent",
  resolved: "success",
};
export const PORTAL_STATUS_ICON = {
  detected: "mdi:bell-ring-outline",
  in_progress: "mdi:account-wrench-outline",
  waiting: "mdi:timer-sand",
  recovering: "mdi:eye-outline",
  resolved: "mdi:check-circle-outline",
};
