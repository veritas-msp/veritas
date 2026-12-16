/**
 * Données de la vue Antispam (Mailinblack) sans rendu : partagées par le tableau de bord
 * de la fiche entreprise et par ses exports PDF / CSV.
 */
export function formatAntispamDate(value) {
  if (value == null || value === "" || value === 0 || value === "0") return "-";
  try {
    let d;
    if (
      typeof value === "number" ||
      (typeof value === "string" && /^\d+(\.\d+)?$/.test(String(value).trim()))
    ) {
      const n = Number(value);
      d = new Date(n < 1e12 ? n * 1000 : n);
    } else {
      d = new Date(value);
    }
    if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1990) return "-";
    return d.toLocaleString("fr-FR");
  } catch {
    return String(value);
  }
}
export function isBenignListError(error) {
  if (!error) return true;
  const msg = String(error).toLowerCase();
  return msg === "not found" || msg.includes("not found") || /\b404\b/.test(msg);
}
export function looksLikeEmail(value) {
  const str = String(value || "").trim();
  return Boolean(str.includes("@") && str.length > 3 && !/\s/.test(str));
}
export function displayText(...values) {
  for (const value of values) {
    if (value == null || value === "" || value === 0 || value === "0" || value === "—") continue;
    if (typeof value === "object") continue;
    return String(value);
  }
  return "-";
}
export function formatAntispamCellValue(value) {
  if (value == null || value === "" || value === 0 || value === "0") return "-";
  if (typeof value === "object") return "-";
  return String(value);
}
export const ANTISPAM_SECTION_COLUMNS = {
  domains: [
    {
      key: "name",
      label: "Domaine",
    },
    {
      key: "status",
      label: "Statut",
    },
    {
      key: "mx",
      label: "MX",
    },
    {
      key: "expiration",
      label: "Expiration",
      render: (r) => formatAntispamDate(r.expiration),
    },
    {
      key: "autoRenew",
      label: "Renouvellement auto",
      render: (r) =>
        r.autoRenew === true || r.autoRenew === "Yes"
          ? "Oui"
          : r.autoRenew === false || r.autoRenew === "No"
            ? "Non"
            : "-",
    },
  ],
  users: [
    {
      key: "email",
      label: "E-mail",
      render: (r) => displayText(r.email, looksLikeEmail(r.name) ? r.name : null, r.mail, r.login),
    },
    {
      key: "name",
      label: "Nom",
    },
    {
      key: "role",
      label: "Rôle",
      render: (r) => displayText(r.role, r.profile, r.userType),
    },
    {
      key: "status",
      label: "Statut",
      render: (r) => displayText(r.status, r.state),
    },
    {
      key: "lastLogin",
      label: "Dernière connexion",
      render: (r) => formatAntispamDate(r.lastLogin || r.lastAuthDate || r.lastConnectionDate),
    },
  ],
  licenses: [
    {
      key: "product",
      label: "Produit",
    },
    {
      key: "total",
      label: "Sièges",
    },
    {
      key: "used",
      label: "Utilisés",
    },
    {
      key: "status",
      label: "Statut",
    },
    {
      key: "expiration",
      label: "Expiration",
      render: (r) => formatAntispamDate(r.expiration),
    },
  ],
  emails: [
    {
      key: "email",
      label: "E-mail",
    },
    {
      key: "domain",
      label: "Domaine",
    },
    {
      key: "type",
      label: "Type",
    },
    {
      key: "primary",
      label: "Principal",
      render: (r) => (r.primary === true ? "Oui" : r.primary === false ? "Non" : "-"),
    },
    {
      key: "status",
      label: "Statut",
    },
  ],
  servers: [
    {
      key: "name",
      label: "Serveur",
    },
    {
      key: "ip",
      label: "IP",
      mono: true,
    },
    {
      key: "type",
      label: "Type",
    },
    {
      key: "domain",
      label: "Domaine",
    },
    {
      key: "status",
      label: "Statut",
    },
  ],
  senders: [
    {
      key: "email",
      label: "Expéditeur",
    },
    {
      key: "domain",
      label: "Domaine",
    },
    {
      key: "status",
      label: "Statut",
    },
    {
      key: "authorized",
      label: "Autorisé",
      render: (r) => (r.authorized === true ? "Oui" : r.authorized === false ? "Non" : "-"),
    },
    {
      key: "lastSeen",
      label: "Dernière vue",
      render: (r) =>
        formatAntispamDate(r.lastSeen || r.creationDate || r.createdAt || r.addedDate || r.date),
    },
  ],
  spools: [
    {
      key: "subject",
      label: "Objet",
    },
    {
      key: "sender",
      label: "De",
      render: (r) => displayText(r.sender, r.from, r.mailFrom, r.expediteur),
    },
    {
      key: "recipient",
      label: "À",
      render: (r) => displayText(r.recipient, r.to, r.mailTo, r.destinataire),
    },
    {
      key: "status",
      label: "Statut",
      render: (r) => displayText(r.status, r.state, r.statut),
    },
    {
      key: "category",
      label: "Catégorie",
    },
    {
      key: "threat",
      label: "Menace",
      render: (r) => displayText(r.threat, r.reason, r.detection, r.spamType),
    },
    {
      key: "receivedAt",
      label: "Reçu",
      render: (r) => formatAntispamDate(r.receivedAt || r.date || r.createdAt || r.receptionDate),
    },
  ],
};

/** Listes de la vue (domaines, utilisateurs, licences…) avec leurs colonnes texte. */
export function buildAntispamSectionViews(sections = {}) {
  const safeSections = sections || {};
  const views = {};
  Object.entries(ANTISPAM_SECTION_COLUMNS).forEach(([key, columns]) => {
    const section = safeSections[key];
    if (!section) {
      views[key] = {
        status: "empty",
        error: null,
        items: [],
        total: 0,
        columns,
      };
      return;
    }
    const benignError = section.status === "error" && isBenignListError(section.error);
    views[key] = {
      ...section,
      status: benignError ? "empty" : section.status,
      error: benignError ? null : section.error,
      items: section.items || [],
      total: section.total ?? (section.items || []).length,
      columns,
    };
  });
  if ((!views.emails?.items || views.emails.items.length === 0) && views.users?.items?.length) {
    const derived = views.users.items
      .filter((user) => user?.email && user.email !== "—" && looksLikeEmail(user.email))
      .map((user) => ({
        id: user.id,
        email: user.email,
        domain: user.email.includes("@") ? user.email.slice(user.email.lastIndexOf("@") + 1) : null,
        type: "primary",
        primary: true,
        status: user.status || null,
      }));
    if (derived.length) {
      views.emails = {
        status: "ok",
        error: null,
        items: derived,
        total: derived.length,
        columns: ANTISPAM_SECTION_COLUMNS.emails,
      };
    }
  }
  const licenseSummary = safeSections.licenses?.summary;
  if (
    (!views.licenses?.items || views.licenses.items.length === 0) &&
    (licenseSummary?.total != null || licenseSummary?.used != null)
  ) {
    views.licenses = {
      ...(views.licenses || {
        status: "ok",
        error: null,
        columns: ANTISPAM_SECTION_COLUMNS.licenses,
      }),
      status: "ok",
      items: [
        {
          id: "protect",
          product: "Protect",
          total: licenseSummary.total,
          used: licenseSummary.used,
          status: "Active",
        },
      ],
      total: 1,
      columns: ANTISPAM_SECTION_COLUMNS.licenses,
    };
  }
  return views;
}
