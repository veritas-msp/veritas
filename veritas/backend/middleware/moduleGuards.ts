/**
 * Module-level permission guards, applied before the API routers.
 *
 * Each entry bounds a whole API prefix by the permission matrix: reading needs one of
 * `read`, any other method needs one of `write`. Routes keep their own, finer
 * requirePermission checks on top of this. `null` means any signed-in collaborator
 * (shared reference data, own account).
 *
 * The guard only acts on a valid collaborator session. Requests without a session fall
 * through to the router, which answers 401 or serves its public routes; client portal
 * accounts are confined to the portal API by restrictPortalAccountsToPortalApi.
 */
import type { NextFunction, Request, Response } from "express";
import { readRequestToken, verifyToken, isSessionPurpose } from "./auth.js";
import type { SessionUser } from "../types/session.ts";
import { userHasAnyPermission } from "../services/auth/permissionService.ts";

const CLIENT_EDIT = [
  "clients.create",
  "clients_detail.edit",
  "clients_detail.delete",
  "clients_detail.tags",
  "clients_detail.credits",
  "clients_detail.add_contact",
  "clients_detail.add_prestataire",
  "clients_detail.sites",
  "clients_detail.notes",
  "clients_detail.solutions",
  "clients_detail.devices",
  "clients_detail.campaigns",
  "clients_detail.vault",
  "infrastructure.edit",
  "supervision.manage",
  "admin_panel.injection",
  "admin_panel.rmm",
  "campaigns.edit",
  "cybersecurite.edit",
];
/** Pages that display client data (client pickers, per-client assets). */
const CLIENT_READ = [
  "clients.view",
  "cybersecurite.view",
  "infrastructure.view",
  "equipment_inventory.view",
  "supervision.view",
  "monitoring.view",
  "campaigns.view",
  "contracts.view",
  "services.view",
  "planning.view",
  "tickets.view",
  "sales.view",
  "home.create_support",
  "home.create_sales",
];
const TICKET_READ = [
  "tickets.view",
  "sales.view",
  "home.create_support",
  "home.create_sales",
  "planning.open_ticket",
];
const TICKET_WRITE = [...TICKET_READ, "tickets.create", "sales.create"];
const SECURITY_READ = ["cybersecurite.view", "clients.view", "admin_panel.integrations"];
const SECURITY_WRITE = ["cybersecurite.edit", "clients_detail.edit", "admin_panel.integrations"];
const SUPERVISION_READ = [
  "supervision.view",
  "infrastructure.view",
  "monitoring.view",
  "admin_panel.integrations",
  "admin_panel.supervision_alerts",
];
const SUPERVISION_WRITE = [
  "supervision.manage",
  "infrastructure.edit",
  "admin_panel.integrations",
  "admin_panel.supervision_alerts",
];

const SETTINGS_DB = ["admin_panel.general", "admin_panel.maintenance"];

/** Longest prefix wins. */
/** Permission keys allowed to read / write a prefix; null = any signed-in collaborator. */
interface ModuleGuard {
  read: readonly string[] | null;
  write: readonly string[] | null;
}

export const MODULE_GUARDS: Record<string, ModuleGuard> = {
  "/api/clients": { read: CLIENT_READ, write: CLIENT_EDIT },
  "/api/clients-general": { read: CLIENT_READ, write: CLIENT_EDIT },
  "/api/contacts": {
    read: ["contacts.view", ...CLIENT_READ],
    write: [
      "contacts.create",
      "contacts_detail.edit",
      "contacts_detail.delete",
      "contacts_detail.portal",
      "contacts_detail.access_sharing",
      "clients_detail.add_contact",
    ],
  },
  "/api/prestataires": {
    read: ["prestataires.view", "clients.view"],
    write: [
      "prestataires.create",
      "prestataires_detail.edit",
      "prestataires_detail.delete",
      "clients_detail.add_prestataire",
    ],
  },
  "/api/tickets": { read: TICKET_READ, write: TICKET_WRITE },
  "/api/projects": { read: ["projects.view"], write: ["projects.edit"] },
  // Planners prepare rounds (planning.edit); a technician ticks off the stops of their own.
  "/api/planning-tours": { read: ["planning.view"], write: ["planning.view", "planning.edit"] },
  "/api/stats": {
    read: ["home.view", "dashboard.view", "admin_panel.reports"],
    write: ["dashboard.view", "admin_panel.reports"],
  },
  "/api/search": {
    read: ["clients.view", "contacts.view", "tickets.view", "sales.view"],
    write: ["clients.view", "contacts.view", "tickets.view", "sales.view"],
  },
  "/api/ai": {
    read: [...TICKET_READ, "supervision.view", "admin_panel.ai"],
    write: [...TICKET_READ, "supervision.view", "admin_panel.ai"],
  },
  "/api/bitdefender": { read: SECURITY_READ, write: SECURITY_WRITE },
  "/api/mailinblack": { read: SECURITY_READ, write: SECURITY_WRITE },
  "/api/office365": { read: SECURITY_READ, write: SECURITY_WRITE },
  "/api/client-bitdefender": { read: SECURITY_READ, write: SECURITY_WRITE },
  "/api/client-mailinblack": { read: SECURITY_READ, write: SECURITY_WRITE },
  "/api/client-office365": { read: SECURITY_READ, write: SECURITY_WRITE },
  "/api/ovh": {
    read: ["clients.view", "admin_panel.integrations"],
    write: ["clients_detail.edit", "admin_panel.integrations"],
  },
  "/api/partner-center": {
    read: ["clients.view", "admin_panel.integrations"],
    write: ["clients_detail.edit", "admin_panel.integrations"],
  },
  "/api/checkmk": { read: SUPERVISION_READ, write: SUPERVISION_WRITE },
  "/api/hycu": { read: SUPERVISION_READ, write: SUPERVISION_WRITE },
  "/api/unifi": { read: SUPERVISION_READ, write: SUPERVISION_WRITE },
  "/api/client-unifi": { read: SUPERVISION_READ, write: SUPERVISION_WRITE },
  "/api/equipment-monitoring-alerts": { read: SUPERVISION_READ, write: SUPERVISION_WRITE },
  "/api/supervision": { read: SUPERVISION_READ, write: SUPERVISION_WRITE },
  "/api/rmm": {
    read: ["infrastructure.view", "admin_panel.rmm"],
    write: ["infrastructure.edit", "admin_panel.rmm"],
  },
  "/api/teams": { read: null, write: ["admin_panel.teams"] },
  "/api/material-types": { read: null, write: ["admin_panel.equipment_families"] },
  "/api/equipment-families": {
    read: null,
    write: ["admin_panel.equipment_families", "admin_panel.injection"],
  },
  "/api/sla-settings": { read: null, write: ["admin_panel.sla"] },
  "/api/sales-work-time": { read: null, write: ["admin_panel.service_settings"] },
  "/api/report-branding": { read: null, write: ["admin_panel.reports"] },
  "/api/contract-module-options": { read: null, write: ["admin_panel.contract_modules"] },
  "/api/planning-event-types": { read: null, write: ["admin_panel.planning"] },
  "/api/tech-news": { read: null, write: ["admin_panel.tech_news", "home.view"] },
  // Outgoing email with caller-supplied recipients and HTML.
  "/api/email": {
    read: null,
    write: [
      "campaigns.edit",
      "cybersecurite.edit",
      "clients_detail.campaigns",
      "admin_panel.reports",
    ],
  },
  "/api/notifications/email-preview-test": { read: null, write: ["admin_panel.notifications"] },
  "/api/notifications/email-assets": { read: null, write: ["admin_panel.notifications"] },
  "/api/notifications/email-appearance": {
    read: ["admin_panel.notifications"],
    write: ["admin_panel.notifications"],
  },
  "/api/notifications/email-render-preview": { read: null, write: ["admin_panel.notifications"] },
  "/api/notifications/admin-settings": {
    read: ["admin_panel.notifications"],
    write: ["admin_panel.notifications"],
  },
  // Admin connection tests (routes/config/connectionTests.js): requireSetupOrAdmin accepts any
  // admin_panel key, these need the matching settings right.
  "/api/db-test": { read: SETTINGS_DB, write: SETTINGS_DB },
  "/api/db-apply": { read: SETTINGS_DB, write: SETTINGS_DB },
  "/api/db-maintenance": { read: SETTINGS_DB, write: SETTINGS_DB },
  "/api/db-stats": { read: SETTINGS_DB, write: SETTINGS_DB },
  "/api/email-test": { read: ["admin_panel.general"], write: ["admin_panel.general"] },
  "/api/github-test": { read: ["admin_panel.general"], write: ["admin_panel.general"] },
  "/api/unifi-test": { read: ["admin_panel.integrations"], write: ["admin_panel.integrations"] },
  "/api/unifi-status": { read: ["admin_panel.integrations"], write: ["admin_panel.integrations"] },
  "/api/whatsapp": {
    read: [...TICKET_READ, "admin_panel.integrations"],
    write: [...TICKET_READ, "admin_panel.integrations"],
  },
};

const PREFIXES = Object.keys(MODULE_GUARDS).sort((a, b) => b.length - a.length);
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function findGuard(url: string): ModuleGuard | null {
  for (const prefix of PREFIXES) {
    if (url === prefix || url.startsWith(`${prefix}/`) || url.startsWith(`${prefix}?`)) {
      return MODULE_GUARDS[prefix] ?? null;
    }
  }
  return null;
}

function sessionUser(req: Request): SessionUser | null {
  const token = readRequestToken(req);
  if (!token) return null;
  try {
    const decoded = verifyToken(token);
    if (typeof decoded !== "object" || decoded === null) return null;
    const user = decoded as SessionUser;
    return isSessionPurpose(user.purpose) ? user : null;
  } catch {
    return null;
  }
}

function isInternalSystemToken(user: SessionUser): boolean {
  const record = user as SessionUser & { username?: unknown };
  return (
    String(user.role || "").toLowerCase() === "system" &&
    String(user.id) === "0" &&
    record.username === "system-checkmk"
  );
}

/** Legacy mounts without the /api prefix (server.js) share the /api guards. */
const LEGACY_ALIASES = ["/teams", "/users", "/profiles", "/auth", "/maintenance", "/rmm"];

export async function moduleGuard(req: Request, res: Response, next: NextFunction) {
  // Express matches routes case-insensitively: compare in lower case so /API/Email/... cannot
  // slip past a guard declared for /api/email.
  let url = (req.originalUrl.split("?")[0] ?? "").toLowerCase();
  if (LEGACY_ALIASES.some((a) => url === a || url.startsWith(`${a}/`))) url = `/api${url}`;
  const guard = findGuard(url);
  if (!guard) return next();
  const user = sessionUser(req);
  if (!user || String(user.role || "").toLowerCase() === "client") return next();
  // Server-signed token of the Checkmk sync's own internal calls (system role, no user):
  // it has no permission profile, the sync itself is already restricted.
  if (isInternalSystemToken(user)) return next();
  const keys = READ_METHODS.has(req.method) ? guard.read : guard.write;
  if (keys === null) return next();
  try {
    if (await userHasAnyPermission(user, [...keys])) return next();
  } catch (err) {
    console.error("[permissions] Module guard failed:", (err as Error).message);
    return res.status(500).json({ error: "Permission check failed." });
  }
  return res.status(403).json({
    error: "You do not have permission to perform this action.",
    code: "PERMISSION_DENIED",
  });
}
