/**
 * Moteur d'analyse du tableau de bord KPI : à partir des indicateurs bruts, calcule un score de
 * santé par domaine (0–100) et produit des constats hiérarchisés, chacun avec une action
 * concrète. Le tableau de bord et les rapports s'appuient sur la même analyse : ce que l'on
 * voit à l'écran est ce que l'on remet au client ou à la direction.
 *
 * Fonctions pures, sans dépendance React : testées dans __tests__/kpiInsights.test.js.
 */

export const KPI_DOMAINS = ["support", "prestations", "cyber", "parc", "supervision", "reports"];

export const LEVEL_ORDER = { critical: 0, warning: 1, info: 2, good: 3 };

const n = (value) => {
  const v = Number(value);
  return Number.isFinite(v) ? v : 0;
};
const has = (value) => value !== null && value !== undefined && Number.isFinite(Number(value));
const clamp = (value) => Math.max(0, Math.min(100, Math.round(value)));
const avg = (values) => {
  const list = values.filter((v) => has(v));
  if (!list.length) return null;
  return clamp(list.reduce((s, v) => s + Number(v), 0) / list.length);
};
/** 100 sous `good`, 0 au-delà de `bad`, linéaire entre les deux. */
const linear = (value, good, bad) => {
  if (!has(value)) return null;
  const v = Number(value);
  if (v <= good) return 100;
  if (v >= bad) return 0;
  return clamp(100 - ((v - good) / (bad - good)) * 100);
};
const pct = (part, total) => (n(total) > 0 ? Math.round((n(part) / n(total)) * 100) : null);
const fr = (locale) => !locale || String(locale).toLowerCase().startsWith("fr");
const T = (locale, frText, enText) => (fr(locale) ? frText : enText);
const plural = (count, one, many) => (Math.abs(n(count)) > 1 ? many : one);

export function scoreLevel(score) {
  if (!has(score)) return "none";
  if (score >= 85) return "good";
  if (score >= 65) return "warning";
  return "critical";
}

export function formatMinutes(minutes, locale) {
  if (!has(minutes)) return "—";
  const m = Number(minutes);
  if (m < 1) return T(locale, "< 1 min", "< 1 min");
  if (m < 60) return `${Math.round(m)} min`;
  if (m < 48 * 60) {
    const h = Math.floor(m / 60);
    const r = Math.round(m % 60);
    return r ? `${h} h ${String(r).padStart(2, "0")}` : `${h} h`;
  }
  return T(locale, `${Math.round(m / 1440)} j`, `${Math.round(m / 1440)} d`);
}

export function formatHoursValue(hours, locale) {
  if (!has(hours)) return "—";
  return formatMinutes(Number(hours) * 60, locale);
}

// ---------------------------------------------------------------- Scores

export function computeDomainScores(data = {}, hub = {}) {
  const support = data?.support?.cockpit || {};
  const devices = data?.devices?.cockpit || data?.infrastructure?.cockpit || {};
  const scores = {};

  // Support : SLA, réouvertures, ancienneté du stock, délai de première réponse.
  const backlog = support.volume?.backlog || {};
  const ticketsSeen = n(support.volume?.created) + n(backlog.total);
  scores.support =
    ticketsSeen > 0
      ? avg([
          support.sla?.metPct,
          has(support.volume?.reopenRate) ? linear(support.volume.reopenRate, 3, 25) : null,
          n(backlog.total) > 0 ? linear((n(backlog.over30) / n(backlog.total)) * 100, 5, 50) : 100,
          linear(support.timing?.firstResponse?.median, 1, 24),
        ])
      : null;

  // Prestations : ancienneté des prestations ouvertes, avancement des tâches, crédits.
  const pr = hub?.prestations;
  if (pr?.available && (n(pr.current?.open) > 0 || n(pr.current?.created) > 0)) {
    const open = n(pr.current?.open);
    scores.prestations = avg([
      open > 0
        ? linear(((n(pr.aging?.over90) + n(pr.aging?.under90) * 0.4) / open) * 100, 5, 60)
        : 100,
      pr.tasks?.percent,
      pr.credits && n(pr.credits.lowPacks) > 0 ? 60 : null,
    ]);
  } else scores.prestations = null;

  // Cybersécurité : sauvegardes, couverture des protections, certificats et domaines.
  const cy = hub?.cyber;
  if (cy?.available) {
    const coverage = (cy.coverage || []).filter((c) => ["antivirus", "backup"].includes(c.key));
    const coveragePct = coverage.length ? avg(coverage.map((c) => pct(c.covered, c.total))) : null;
    const expiring = (item) =>
      item && item.total > 0 ? clamp(100 - n(item.expired) * 40 - n(item.within30) * 15) : null;
    scores.cyber = avg([
      cy.backups?.total ? cy.backups.successRate : null,
      coveragePct,
      expiring(cy.certificates),
      expiring(cy.domains),
      has(cy.backupAlerts) ? linear(cy.backupAlerts, 0, 20) : null,
    ]);
  } else scores.cyber = null;

  // Parc : score de santé calculé côté serveur, disponibilité, cycle de vie.
  const ov = devices.overview || {};
  const life = devices.lifecycle || {};
  scores.parc =
    n(ov.fleetTotal) > 0
      ? avg([
          ov.healthScore,
          life.healthScore,
          has(ov.availability) ? Number(ov.availability) : null,
          linear(pct(n(life.warrantyExpired) + n(life.eol), ov.fleetTotal), 5, 40),
        ])
      : null;

  // Supervision : disponibilité, alertes critiques actives, délais de prise en charge et de retour.
  const su = hub?.supervision;
  if (su?.available && (n(su.current?.created) > 0 || n(su.active?.total) > 0)) {
    scores.supervision = avg([
      su.availability?.latest,
      linear(su.active?.critical, 0, 8),
      linear(su.current?.mttrMedianMinutes, 15, 24 * 60),
      linear(su.current?.mttaMinutes, 15, 8 * 60),
    ]);
  } else scores.supervision = null;

  // Rapports : part des entreprises suivies par au moins un rapport sur la période.
  const re = hub?.reports;
  if (re?.available && re.clientsWithout) {
    const clients = n(hub?.cyber?.coverage?.[0]?.total);
    scores.reports = clients > 0 ? clamp(100 - (n(re.clientsWithout.count) / clients) * 100) : null;
  } else scores.reports = null;

  const values = KPI_DOMAINS.map((k) => scores[k]).filter((v) => has(v));
  scores.global = values.length ? avg(values) : null;
  return scores;
}

// ---------------------------------------------------------------- Constats

function finding(domain, level, title, detail, action) {
  return { domain, level, title, detail: detail || "", action: action || "" };
}

export function buildFindings(data = {}, hub = {}, locale = "fr") {
  const out = [];
  const support = data?.support?.cockpit || {};
  const devices = data?.devices?.cockpit || data?.infrastructure?.cockpit || {};

  // -------- Support
  const sla = support.sla || {};
  if (has(sla.metPct) && n(sla.metCount) + n(sla.breachedCount) > 0) {
    if (sla.metPct < 90) {
      const top = sla.topBreachedClients?.[0];
      out.push(
        finding(
          "support",
          sla.metPct < 75 ? "critical" : "warning",
          T(
            locale,
            `SLA respecté sur ${sla.metPct} % des tickets`,
            `SLA met on ${sla.metPct}% of tickets`,
          ),
          T(
            locale,
            `${n(sla.breachedCount)} ticket(s) hors délai${top ? `, dont le plus grand nombre chez ${top.name || top.label || top.client}` : ""}.`,
            `${n(sla.breachedCount)} ticket(s) out of SLA${top ? `, mostly for ${top.name || top.label || top.client}` : ""}.`,
          ),
          T(
            locale,
            `Traiter en priorité les ${n(sla.nearDueCount)} ticket(s) proches de l'échéance et revoir l'affectation par priorité.`,
            `Work first on the ${n(sla.nearDueCount)} ticket(s) close to their due time and review assignment by priority.`,
          ),
        ),
      );
    } else if (sla.metPct >= 95) {
      out.push(
        finding(
          "support",
          "good",
          T(
            locale,
            `SLA tenu : ${sla.metPct} % des tickets dans les délais`,
            `SLA held: ${sla.metPct}% on time`,
          ),
        ),
      );
    }
  }
  const backlog = support.volume?.backlog || {};
  if (n(backlog.over30) > 0) {
    out.push(
      finding(
        "support",
        n(backlog.over90) > 0 ? "critical" : "warning",
        T(
          locale,
          `${n(backlog.over30)} ticket(s) ouverts depuis plus de 30 jours`,
          `${n(backlog.over30)} ticket(s) open for more than 30 days`,
        ),
        T(
          locale,
          `Stock total ${n(backlog.total)}, ancienneté moyenne ${Math.round(n(backlog.avgAgeDays))} j${n(backlog.over90) ? `, ${n(backlog.over90)} au-delà de 90 j` : ""}.`,
          `Backlog ${n(backlog.total)}, average age ${Math.round(n(backlog.avgAgeDays))} d${n(backlog.over90) ? `, ${n(backlog.over90)} over 90 d` : ""}.`,
        ),
        T(
          locale,
          "Faire une revue du stock : clôturer ce qui est obsolète, relancer le client ou planifier une intervention.",
          "Review the backlog: close what is stale, chase the customer or schedule an intervention.",
        ),
      ),
    );
  }
  if (has(support.volume?.reopenRate) && support.volume.reopenRate > 10) {
    out.push(
      finding(
        "support",
        "warning",
        T(
          locale,
          `${support.volume.reopenRate} % de tickets réouverts`,
          `${support.volume.reopenRate}% of tickets reopened`,
        ),
        T(locale, "Des résolutions ne tiennent pas dans le temps.", "Some fixes do not last."),
        T(
          locale,
          "Demander une validation de résolution au client avant clôture et analyser les catégories concernées.",
          "Ask the customer to confirm the fix before closing and look at the categories involved.",
        ),
      ),
    );
  }
  const createdDelta = support.deltas?.createdPct;
  if (has(createdDelta) && Math.abs(createdDelta) >= 25 && n(support.volume?.created) >= 5) {
    out.push(
      finding(
        "support",
        "info",
        createdDelta > 0
          ? T(
              locale,
              `Demandes en hausse de ${Math.round(createdDelta)} %`,
              `Requests up ${Math.round(createdDelta)}%`,
            )
          : T(
              locale,
              `Demandes en baisse de ${Math.abs(Math.round(createdDelta))} %`,
              `Requests down ${Math.abs(Math.round(createdDelta))}%`,
            ),
        T(
          locale,
          "Par rapport à la période précédente de même durée.",
          "Compared with the previous period of the same length.",
        ),
        createdDelta > 0
          ? T(
              locale,
              "Identifier la catégorie ou l'entreprise qui tire la hausse : un problème récurrent se traite à la source.",
              "Find the category or company driving the rise: a recurring problem is best fixed at its source.",
            )
          : "",
      ),
    );
  }

  // -------- Prestations
  const pr = hub?.prestations;
  if (pr?.available) {
    const late = n(pr.aging?.over90);
    if (late > 0) {
      const first = pr.oldest?.[0];
      out.push(
        finding(
          "prestations",
          "warning",
          T(
            locale,
            `${late} prestation(s) ouvertes depuis plus de 90 jours`,
            `${late} project(s) open for more than 90 days`,
          ),
          first
            ? T(
                locale,
                `La plus ancienne : ${first.title || first.number} (${first.client}), ${first.ageDays} j.`,
                `Oldest: ${first.title || first.number} (${first.client}), ${first.ageDays} d.`,
              )
            : "",
          T(
            locale,
            "Fixer une date de livraison ou clôturer : une prestation qui traîne retarde la facturation.",
            "Set a delivery date or close it: a project that drags delays invoicing.",
          ),
        ),
      );
    }
    if (pr.credits && n(pr.credits.lowPacks) > 0) {
      out.push(
        finding(
          "prestations",
          "warning",
          T(
            locale,
            `${n(pr.credits.lowPacks)} forfait(s) de crédits presque épuisé(s)`,
            `${n(pr.credits.lowPacks)} credit pack(s) almost used up`,
          ),
          T(
            locale,
            `${n(pr.credits.remaining)} crédit(s) restant(s) sur ${n(pr.credits.initial)}.`,
            `${n(pr.credits.remaining)} credit(s) left out of ${n(pr.credits.initial)}.`,
          ),
          T(
            locale,
            "Proposer un renouvellement avant épuisement.",
            "Offer a renewal before they run out.",
          ),
        ),
      );
    }
    if (has(pr.tasks?.percent) && n(pr.tasks.total) >= 5 && pr.tasks.percent < 40) {
      out.push(
        finding(
          "prestations",
          "info",
          T(
            locale,
            `Tâches des prestations en cours : ${pr.tasks.percent} % faites`,
            `Open project tasks: ${pr.tasks.percent}% done`,
          ),
          T(
            locale,
            `${n(pr.tasks.done)} sur ${n(pr.tasks.total)}.`,
            `${n(pr.tasks.done)} of ${n(pr.tasks.total)}.`,
          ),
        ),
      );
    }
  }

  // -------- Cybersécurité
  const cy = hub?.cyber;
  if (cy?.available) {
    const noBackup = (cy.gaps?.list || []).filter((g) => g.missing.includes("backup"));
    const noAv = (cy.gaps?.list || []).filter((g) => g.missing.includes("antivirus"));
    if (noBackup.length || noAv.length) {
      const exposed = [...new Set([...noBackup, ...noAv].map((g) => g.client))];
      const names = exposed.slice(0, 4);
      const more = exposed.length > names.length ? "…" : "";
      out.push(
        finding(
          "cyber",
          "critical",
          T(
            locale,
            `${exposed.length} entreprise(s) sans sauvegarde ou sans antivirus`,
            `${exposed.length} company(ies) without backup or antivirus`,
          ),
          T(
            locale,
            `${noBackup.length} sans sauvegarde, ${noAv.length} sans antivirus référencé : ${names.join(", ")}${more}.`,
            `${noBackup.length} without backup, ${noAv.length} without antivirus on record: ${names.join(", ")}${more}.`,
          ),
          T(
            locale,
            "Vérifier si la protection existe hors Veritas et la référencer, sinon la proposer : c'est le premier risque de perte de données.",
            "Check whether protection exists outside Veritas and record it, otherwise offer it: it is the first risk of data loss.",
          ),
        ),
      );
    }
    const b = cy.backups || {};
    if (n(b.stale) + n(b.never) > 0) {
      out.push(
        finding(
          "cyber",
          "critical",
          T(
            locale,
            `${n(b.stale) + n(b.never)} sauvegarde(s) sans passage réussi depuis plus de 3 jours`,
            `${n(b.stale) + n(b.never)} backup(s) without a successful run for over 3 days`,
          ),
          (b.worst || [])
            .slice(0, 3)
            .map((w) => `${w.name}${w.client ? ` (${w.client})` : ""}`)
            .join(", "),
          T(
            locale,
            "Contrôler les jobs et lancer une restauration test.",
            "Check the jobs and run a test restore.",
          ),
        ),
      );
    } else if (n(b.total) > 0 && n(b.successRate) === 100) {
      out.push(
        finding(
          "cyber",
          "good",
          T(
            locale,
            `Toutes les sauvegardes sont à jour (${n(b.total)})`,
            `All backups are up to date (${n(b.total)})`,
          ),
        ),
      );
    }
    if (n(cy.backupAlerts) > 0) {
      out.push(
        finding(
          "cyber",
          n(cy.backupAlerts) >= 10 ? "warning" : "info",
          T(
            locale,
            `${n(cy.backupAlerts)} alerte(s) de sauvegarde sur la période`,
            `${n(cy.backupAlerts)} backup alert(s) in the period`,
          ),
          T(locale, "Remontées par la supervision.", "Raised by monitoring."),
          T(
            locale,
            "Une sauvegarde qui échoue souvent finit par manquer le jour où on en a besoin : traiter la cause (espace, fenêtre, droits).",
            "A backup that often fails will be missing the day you need it: fix the cause (space, window, rights).",
          ),
        ),
      );
    }
    for (const [key, item, label] of [
      ["certificates", cy.certificates, T(locale, "certificat(s)", "certificate(s)")],
      ["domains", cy.domains, T(locale, "nom(s) de domaine", "domain name(s)")],
    ]) {
      if (!item) continue;
      if (n(item.expired) > 0 || n(item.within30) > 0) {
        out.push(
          finding(
            "cyber",
            n(item.expired) > 0 ? "critical" : "warning",
            n(item.expired) > 0
              ? T(
                  locale,
                  `${n(item.expired)} ${label} expiré(s)`,
                  `${n(item.expired)} ${label} expired`,
                )
              : T(
                  locale,
                  `${n(item.within30)} ${label} expirent sous 30 jours`,
                  `${n(item.within30)} ${label} expire within 30 days`,
                ),
            (item.soonest || [])
              .slice(0, 3)
              .map((x) => `${x.name}${x.client ? ` (${x.client})` : ""}`)
              .join(", "),
            key === "certificates"
              ? T(
                  locale,
                  "Renouveler avant expiration pour éviter les alertes navigateur et les coupures de service.",
                  "Renew before expiry to avoid browser warnings and outages.",
                )
              : T(
                  locale,
                  "Renouveler le domaine : son expiration coupe site et messagerie.",
                  "Renew the domain: if it expires, website and mail go down.",
                ),
          ),
        );
      }
    }
  }

  // -------- Parc
  const ov = devices.overview || {};
  const life = devices.lifecycle || {};
  if (n(ov.fleetTotal) > 0) {
    const expired = n(life.warrantyExpired);
    if (expired > 0 || n(life.warrantySoon) > 0) {
      out.push(
        finding(
          "parc",
          expired > 0 ? "warning" : "info",
          expired > 0
            ? T(
                locale,
                `${expired} équipement(s) hors garantie`,
                `${expired} device(s) out of warranty`,
              )
            : T(
                locale,
                `${n(life.warrantySoon)} garantie(s) arrivent à échéance`,
                `${n(life.warrantySoon)} warranty(ies) ending soon`,
              ),
          T(
            locale,
            `Renouvellements à prévoir : ${n(devices.renewalHorizon?.months6)} sous 6 mois, ${n(devices.renewalHorizon?.months12)} sous 12 mois.`,
            `Renewals to plan: ${n(devices.renewalHorizon?.months6)} within 6 months, ${n(devices.renewalHorizon?.months12)} within 12 months.`,
          ),
          T(
            locale,
            "Présenter un plan de renouvellement chiffré au client : c'est un levier commercial et un risque en moins.",
            "Present a costed renewal plan to the customer: it is a sales lever and one risk less.",
          ),
        ),
      );
    }
    if (n(ov.unsupervised) > 0) {
      const share = pct(ov.unsupervised, ov.fleetTotal);
      out.push(
        finding(
          "parc",
          share >= 30 ? "warning" : "info",
          T(
            locale,
            `${n(ov.unsupervised)} équipement(s) non supervisé(s)`,
            `${n(ov.unsupervised)} unmonitored device(s)`,
          ),
          T(
            locale,
            `${share} % du parc échappe à la supervision.`,
            `${share}% of the fleet is not monitored.`,
          ),
          T(
            locale,
            "Associer ces équipements à un hôte Checkmk ou installer l'agent.",
            "Link these devices to a Checkmk host or install the agent.",
          ),
        ),
      );
    }
    const sys = devices.systems || {};
    if (n(sys.storageOver80) > 0 || n(sys.raidDegraded) > 0) {
      out.push(
        finding(
          "parc",
          n(sys.raidDegraded) > 0 ? "critical" : "warning",
          T(
            locale,
            `${n(sys.storageOver80)} stockage(s) au-delà de 80 %${n(sys.raidDegraded) ? `, ${n(sys.raidDegraded)} RAID dégradé(s)` : ""}`,
            `${n(sys.storageOver80)} storage(s) above 80%${n(sys.raidDegraded) ? `, ${n(sys.raidDegraded)} degraded RAID` : ""}`,
          ),
          "",
          T(
            locale,
            "Planifier une extension ou un nettoyage avant saturation.",
            "Plan an extension or a clean-up before it fills up.",
          ),
        ),
      );
    }
  }

  // -------- Supervision
  const su = hub?.supervision;
  if (su?.available) {
    if (n(su.active?.critical) > 0) {
      out.push(
        finding(
          "supervision",
          "critical",
          T(
            locale,
            `${n(su.active.critical)} alerte(s) critique(s) en cours`,
            `${n(su.active.critical)} critical alert(s) open`,
          ),
          T(
            locale,
            `${n(su.active.total)} alerte(s) actives au total, la plus ancienne depuis ${formatMinutes(n(su.active.oldestHours) * 60, locale)}.`,
            `${n(su.active.total)} active alert(s) in total, the oldest for ${formatMinutes(n(su.active.oldestHours) * 60, locale)}.`,
          ),
          T(
            locale,
            "Prendre en charge et ouvrir un ticket si une intervention est nécessaire.",
            "Take them and open a ticket if work is needed.",
          ),
        ),
      );
    }
    if (has(su.current?.mttaMinutes) && su.current.mttaMinutes > 60) {
      out.push(
        finding(
          "supervision",
          "warning",
          T(
            locale,
            `Prise en charge des alertes en ${formatMinutes(su.current.mttaMinutes, locale)} en moyenne`,
            `Alerts taken in ${formatMinutes(su.current.mttaMinutes, locale)} on average`,
          ),
          T(
            locale,
            "Le délai entre l'apparition d'une alerte et sa prise en charge.",
            "Time between an alert appearing and someone taking it.",
          ),
          T(
            locale,
            "Activer les notifications d'alerte critique et organiser une astreinte.",
            "Turn on critical alert notifications and set up an on-call rota.",
          ),
        ),
      );
    }
    if (
      has(su.current?.mttrMedianMinutes) &&
      n(su.current.resolved) >= 3 &&
      su.current.mttrMedianMinutes <= 15
    ) {
      out.push(
        finding(
          "supervision",
          "good",
          T(
            locale,
            `Retour à la normale en ${formatMinutes(su.current.mttrMedianMinutes, locale)} (médiane)`,
            `Back to normal in ${formatMinutes(su.current.mttrMedianMinutes, locale)} (median)`,
          ),
          T(
            locale,
            `${n(su.current.resolved)} alerte(s) résolue(s) sur la période.`,
            `${n(su.current.resolved)} alert(s) resolved in the period.`,
          ),
        ),
      );
    }
    const top = su.byService?.[0];
    if (top && n(su.current?.created) >= 5 && n(top.value) / n(su.current.created) >= 0.3) {
      out.push(
        finding(
          "supervision",
          "info",
          T(
            locale,
            `« ${top.key} » génère ${pct(top.value, su.current.created)} % des alertes`,
            `"${top.key}" raises ${pct(top.value, su.current.created)}% of alerts`,
          ),
          T(
            locale,
            `${n(top.value)} alerte(s) sur ${n(su.current.created)}.`,
            `${n(top.value)} alert(s) out of ${n(su.current.created)}.`,
          ),
          T(
            locale,
            "Corriger la cause ou ajuster les seuils : un service trop bavard masque les vraies alertes.",
            "Fix the cause or tune thresholds: a noisy service hides the real alerts.",
          ),
        ),
      );
    }
    if (n(su.maintenance?.indefinite) > 0) {
      out.push(
        finding(
          "supervision",
          "warning",
          T(
            locale,
            `${n(su.maintenance.indefinite)} maintenance(s) sans date de fin`,
            `${n(su.maintenance.indefinite)} maintenance(s) with no end date`,
          ),
          T(
            locale,
            "Ces équipements ou services ne remontent plus aucune alerte.",
            "These devices or services no longer raise any alert.",
          ),
          T(
            locale,
            "Lever la maintenance ou lui donner une échéance.",
            "End the maintenance or give it an end date.",
          ),
        ),
      );
    }
    if (has(su.availability?.latest) && su.availability.latest < 99) {
      out.push(
        finding(
          "supervision",
          su.availability.latest < 95 ? "critical" : "warning",
          T(
            locale,
            `Disponibilité du parc : ${su.availability.latest} %`,
            `Fleet availability: ${su.availability.latest}%`,
          ),
          T(locale, "Dernière mesure hebdomadaire.", "Latest weekly measure."),
          T(
            locale,
            "Partir des équipements les plus en alerte : une panne récurrente se corrige à la source (matériel, redondance, seuils).",
            "Start from the devices with the most alerts: a recurring outage is fixed at its source (hardware, redundancy, thresholds).",
          ),
        ),
      );
    }
  }

  // -------- Rapports
  const re = hub?.reports;
  if (re?.available && re.clientsWithout && n(re.clientsWithout.count) > 0) {
    out.push(
      finding(
        "reports",
        "info",
        T(
          locale,
          `${n(re.clientsWithout.count)} ${plural(re.clientsWithout.count, "entreprise", "entreprises")} sans rapport sur la période`,
          `${n(re.clientsWithout.count)} ${plural(re.clientsWithout.count, "company", "companies")} without a report in the period`,
        ),
        (re.clientsWithout.list || []).slice(0, 5).join(", "),
        T(
          locale,
          "Un rapport régulier rend visible le travail fait : générer un rapport KPI ou de parc pour ces entreprises.",
          "A regular report makes the work visible: generate a KPI or fleet report for these companies.",
        ),
      ),
    );
  }

  return out.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}

/** Phrase de synthèse en tête de rapport. */
export function buildHeadline(scores, findings, locale = "fr") {
  const critical = findings.filter((f) => f.level === "critical").length;
  const warning = findings.filter((f) => f.level === "warning").length;
  const level = scoreLevel(scores.global);
  if (level === "none") {
    return T(
      locale,
      "Pas encore assez de données sur cette période.",
      "Not enough data for this period yet.",
    );
  }
  const base =
    level === "good"
      ? T(locale, "Situation saine", "Healthy situation")
      : level === "warning"
        ? T(
            locale,
            "Situation sous contrôle, avec des points à traiter",
            "Under control, with points to address",
          )
        : T(locale, "Situation qui demande une action rapide", "Situation that needs quick action");
  if (!critical && !warning) return `${base}.`;
  return T(
    locale,
    `${base} : ${critical} point(s) critique(s) et ${warning} point(s) de vigilance.`,
    `${base}: ${critical} critical point(s) and ${warning} point(s) to watch.`,
  );
}
