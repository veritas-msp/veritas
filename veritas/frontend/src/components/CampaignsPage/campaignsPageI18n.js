import { createLocaleGetter } from "../../i18n/translate";

/** Liste des campagnes MFA. */
const PAGE_COPY = {
  fr: {
    eyebrow: "Cybersécurité",
    title: "Campagnes MFA",
    newCampaign: "Nouvelle campagne",
    retry: "Réessayer",
    loadError: "Impossible de charger les campagnes.",
    workflowTitle: "Comment se déroule une campagne",
    workflow: [
      {
        icon: "mdi:tune-variant",
        title: "Cadrage",
        text: "Tenant, objectifs, solution retenue et périmètre.",
      },
      {
        icon: "mdi:stethoscope",
        title: "Diagnostic",
        text: "Lecture du tenant via Microsoft Graph, exclusions justifiées.",
      },
      {
        icon: "mdi:rocket-launch-outline",
        title: "Lancement",
        text: "Instantané de départ figé, annonce aux utilisateurs.",
      },
      {
        icon: "mdi:chart-line",
        title: "Suivi",
        text: "Relevé quotidien automatique, relances ciblées.",
      },
      {
        icon: "mdi:flag-checkered",
        title: "Clôture et rapport",
        text: "Instantané final, comparaison et rapport détaillé.",
      },
    ],
    kpi: {
      active: "En cours",
      activeSub: "{count} en pause",
      preparing: "En préparation",
      finished: "Terminées",
      averageRate: "Taux moyen actuel",
      averageRateSub: "Sur {count} campagne(s) relevée(s)",
      pendingAccounts: "Comptes à protéger",
      pendingAccountsSub: "Dans les campagnes en cours",
      adminsLeft: "Administrateurs sans MFA",
      adminsLeftSub: "Dans les campagnes en cours",
    },
    columns: {
      client: "Client",
      campaign: "Campagne",
      status: "Statut",
      progress: "Progression",
      deadline: "Échéance",
      lastReading: "Dernier relevé",
    },
    filters: {
      overdue: "Échéance dépassée",
    },
    progress: {
      notRead: "Pas encore relevé",
      diagnostic: "Diagnostic : {rate}",
      fromTo: "{start} → {current}",
      target: "objectif {target} %",
      accounts: "{covered}/{population} comptes",
    },
    deadline: {
      finishedOn: "Terminée le {date}",
    },
    searchPlaceholder: "Rechercher une campagne ou un client…",
    clientFilter: "Client : {name}",
    clearClientFilter: "Retirer le filtre client",
    empty:
      "Aucune campagne pour l'instant. Créez-en une pour accompagner un client vers la double authentification.",
    emptyFiltered: "Aucune campagne pour ce client.",
    never: "Jamais",
  },
  en: {
    eyebrow: "Cybersecurity",
    title: "MFA campaigns",
    newCampaign: "New campaign",
    retry: "Retry",
    loadError: "Could not load campaigns.",
    workflowTitle: "How a campaign runs",
    workflow: [
      {
        icon: "mdi:tune-variant",
        title: "Scoping",
        text: "Tenant, objectives, chosen approach and scope.",
      },
      {
        icon: "mdi:stethoscope",
        title: "Assessment",
        text: "Tenant read through Microsoft Graph, justified exclusions.",
      },
      {
        icon: "mdi:rocket-launch-outline",
        title: "Launch",
        text: "Start snapshot frozen, users informed.",
      },
      {
        icon: "mdi:chart-line",
        title: "Follow-up",
        text: "Automatic daily reading, targeted reminders.",
      },
      {
        icon: "mdi:flag-checkered",
        title: "Close and report",
        text: "Final snapshot, comparison and detailed report.",
      },
    ],
    kpi: {
      active: "In progress",
      activeSub: "{count} paused",
      preparing: "Preparing",
      finished: "Finished",
      averageRate: "Current average rate",
      averageRateSub: "Over {count} campaign(s) read",
      pendingAccounts: "Accounts to protect",
      pendingAccountsSub: "In running campaigns",
      adminsLeft: "Admins without MFA",
      adminsLeftSub: "In running campaigns",
    },
    columns: {
      client: "Client",
      campaign: "Campaign",
      status: "Status",
      progress: "Progress",
      deadline: "Due date",
      lastReading: "Last reading",
    },
    filters: {
      overdue: "Overdue",
    },
    progress: {
      notRead: "Not read yet",
      diagnostic: "Assessment: {rate}",
      fromTo: "{start} → {current}",
      target: "target {target}%",
      accounts: "{covered}/{population} accounts",
    },
    deadline: {
      finishedOn: "Finished on {date}",
    },
    searchPlaceholder: "Search for a campaign or a client…",
    clientFilter: "Client: {name}",
    clearClientFilter: "Remove the client filter",
    empty: "No campaigns yet. Create one to guide a client to multifactor authentication.",
    emptyFiltered: "No campaign for this client.",
    never: "Never",
  },
};

export const getCampaignsPageCopy = createLocaleGetter(PAGE_COPY);
