import "./utils/installLogger.ts";
import { moduleGuard } from "./middleware/moduleGuards.ts";
import { requestLogger } from "./middleware/requestLogger.ts";
import { auditContextMiddleware, runAsAuditTask } from "./utils/platform/auditContext.ts";
import { bodyParser } from "./middleware/bodyParser.ts";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { resetRateLimitBuckets } from "./middleware/rateLimit.js";
dotenv.config({ quiet: true });
if (process.env.NODE_ENV !== "production") {
  resetRateLimitBuckets();
}
import { pool, initDBConnection, closeDBConnections } from "./database/db.js";
import { runPostSetupSchemaMigrations } from "./services/schema/runPostSetupSchemaMigrations.js";
import authRoutes from "./routes/auth/auth.js";
import clientErrorsRouter from "./routes/clientErrors.ts";
import { startBackupScheduler, stopBackupScheduler } from "./services/platform/backupScheduler.ts";
import userRoutes from "./routes/auth/users.js";
import profilesRouter from "./routes/auth/profiles.js";
import permissionsRouter from "./routes/config/permissions.js";
import teamsRoutes from "./routes/auth/teams.js";
import userSettingsRoutes from "./routes/auth/userSettings.js";
import clientsRoutes, { modulesRouterExport } from "./routes/clients/clients.js";
import campaignRoutes from "./routes/clients/campaign.js";
import materialTypesRoutes from "./routes/clients/materialTypes.js";
import contactsRoutes from "./routes/clients/contacts.js";
import prestatairesRoutes from "./routes/clients/prestataires.js";
import monitoringDocumentsRouter from "./routes/documents/monitoringDocuments.js";
import clientFilesRouter from "./routes/documents/clientFiles.js";
import vaultSecretsRouter from "./routes/documents/vaultSecrets.js";
import equipmentFilesRouter from "./routes/documents/equipmentFiles.js";
import clientPortalRouter from "./routes/clients/clientPortal.js";
import clientPortalBrandingRouter from "./routes/clients/clientPortalBranding.js";
import clientPortalUsersRouter from "./routes/clients/clientPortalUsers.js";
import knowledgeArticlesRouter from "./routes/knowledgeBase/knowledgeArticles.js";
import knowledgeFoldersRouter from "./routes/knowledgeBase/knowledgeFolders.js";
import knowledgeCategoriesRouter from "./routes/knowledgeBase/knowledgeCategories.js";
import knowledgeEmojisRouter from "./routes/knowledgeBase/knowledgeEmojis.js";
import publicKnowledgeRouter from "./routes/knowledgeBase/publicKnowledge.js";
import knowledgeWorkspaceRouter from "./routes/knowledgeBase/knowledgeWorkspace.js";
import { flushCollabRooms } from "./services/knowledge/knowledgeCollabHub.js";
import publicSupportFormsRouter from "./routes/publicSupportForms.js";
import settingsRoutes from "./routes/config/settings.js";
import generalSettingsRoutes from "./routes/config/generalSettings.js";
import loginBrandingRoutes from "./routes/config/loginBranding.js";
import notificationSoundsRouter from "./routes/config/notificationSounds.js";
import reportBrandingRoutes from "./routes/config/reportBranding.js";
import reportTemplatesRoutes from "./routes/config/reportTemplates.js";
import slaSettingsRoutes from "./routes/config/slaSettings.js";
import salesWorkTimeRoutes from "./routes/config/salesWorkTime.js";
import contractModuleOptionsRoutes from "./routes/config/contractModuleOptions.js";
import planningEventTypesRoutes from "./routes/config/planningEventTypes.js";
import equipmentFamiliesRoutes from "./routes/config/equipmentFamilies.js";
import maintenanceRoutes from "./routes/config/maintenance.js";
import updaterRoutes from "./routes/config/updater.js";
import setupRoutes from "./routes/config/setup.js";
import editionRoutes from "./routes/config/edition.js";
import licenseRoutes from "./routes/config/license.js";
import auditLogRoutes from "./routes/config/auditLog.ts";
import { startAuditLogMaintenance, stopAuditLogMaintenance } from "./services/platform/auditLog.ts";
import { requireProAuth } from "./middleware/edition.js";
import { getEditionPayload } from "./utils/platform/edition.js";
import { ensureFreshLicense, refreshProLicenseState } from "./utils/platform/proLicense.js";
import verifyJWT from "./middleware/auth.js";
import {
  restrictPortalAccountsOnUploads,
  restrictPortalAccountsToPortalApi,
} from "./middleware/portalScope.js";
import statsRoutes from "./routes/reporting/stats.js";
import techNewsRoutes from "./routes/techNews/techNews.js";
import emailRoutes from "./routes/mail/email.js";
import testsRoutes from "./routes/config/connectionTests.js";
import supportReportRoutes from "./routes/reporting/supportReport.js";
import eventsRoutes from "./routes/planning/events.js";
import planningToursRoutes from "./routes/planning/tours.js";
import ticketsRoutes from "./routes/tickets/tickets.js";
import projectsRoutes from "./routes/projects/projects.js";
import notificationsRoutes from "./routes/notifications/notifications.js";
import subscriptionsRoutes from "./routes/notifications/subscriptions.js";
import globalSearchRoutes from "./routes/search/globalSearch.js";
import geocodeRoutes from "./routes/search/geocode.js";
import bitdefenderRouter from "./routes/integrations/bitdefender.js";
import mailinblackRouter from "./routes/integrations/mailinblack.js";
import rmmRouter from "./routes/rmm/rmm.js";
import patchesRouter from "./routes/patches/patches.js";
import equipmentMonitoringAlertsRouter from "./routes/equipment/monitoringAlerts.js";
import equipmentMetaRouter from "./routes/equipment/equipmentMeta.js";
import supervisionAlertRulesRouter from "./routes/supervision/alertRules.js";
import monitoringAutomationRouter from "./routes/supervision/monitoringAutomation.js";
import supervisionAlertsRouter from "./routes/supervision/alerts.js";
import {
  followupsRouter as supervisionFollowupsRouter,
  interventionsRouter as supervisionInterventionsRouter,
} from "./routes/supervision/interventions.js";
import supervisionParkSnapshotsRouter from "./routes/supervision/parkSnapshots.js";
import checkmkRouter from "./routes/integrations/checkmk.js";
import proxmoxRouter from "./routes/integrations/proxmox/index.js";
import {
  startProxmoxSyncPoller,
  stopProxmoxSyncPoller,
} from "./services/integrations/proxmoxSyncPoller.js";
import {
  startIntegrationAlertsPoller,
  stopIntegrationAlertsPoller,
} from "./services/supervision/integrationAlertsPoller.js";
import {
  startMfaCampaignPoller,
  stopMfaCampaignPoller,
} from "./services/integrations/mfaCampaignPoller.js";
import virtRouter from "./routes/integrations/virt/index.js";
import { startVirtSyncPoller, stopVirtSyncPoller } from "./services/integrations/virtSyncPoller.js";
import {
  startPatchManagementPoller,
  stopPatchManagementPoller,
} from "./services/patches/patchManagementPoller.js";
import hycuRouter from "./routes/integrations/hycu.js";
import ovhRouter from "./routes/integrations/ovh.js";
import partnerCenterRouter from "./routes/integrations/partnerCenter.js";
import office365Router from "./routes/integrations/office365.js";
import unifiRouter from "./routes/integrations/unifi/index.js";
import unifiClientRouter from "./routes/clients/unifi-client.js";
import whatsappRouter from "./routes/integrations/whatsapp/index.js";
import inboundRouter from "./routes/integrations/inbound/index.js";
import mailFilterRouter from "./routes/mail/mailFilter.js";
import office365ClientRouter from "./routes/clients/office365-client.js";
import bitdefenderClientRouter from "./routes/clients/bitdefender-client.js";
import mailinblackClientRouter from "./routes/clients/mailinblack-client.js";
import aiRouter from "./routes/ai/index.js";
import { mountIntegrationRoutes } from "./routes/integrations/integrationMounts.js";
import { checkMaintenanceMode } from "./middleware/maintenance.js";
import { securityHeaders } from "./middleware/securityHeaders.js";
import { createCrossSiteWriteGuard } from "./middleware/csrf.js";
import {
  canRunAutoSchemaMigrations,
  isSetupMarkedComplete,
  markSetupComplete,
} from "./utils/platform/setupState.js";
import {
  startMailCollectorPoller,
  stopMailCollectorPoller,
} from "./services/mail/mailCollectorPoller.js";
import { startKpiReportPoller, stopKpiReportPoller } from "./services/reporting/kpiReportPoller.js";
import {
  startMonitoringAlertPoller,
  stopMonitoringAlertPoller,
} from "./services/supervision/monitoringAlertPoller.js";
import { closeStaleCheckmkSyncRuns } from "./utils/integrations/checkmkSyncRuns.js";
import {
  startNotificationSoonPoller,
  stopNotificationSoonPoller,
} from "./services/notifications/notificationSoonPoller.js";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
function resolveFrontendBuildDir() {
  const fromEnv = (process.env.FRONTEND_BUILD_DIR || "").trim();
  const candidates = [
    fromEnv,
    path.resolve(__dirname, "../frontend/build"),
    path.resolve(__dirname, "public"),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "index.html"))) return dir;
  }
  return null;
}
const app = express();
app.disable("x-powered-by");
// Express 5 defaults to the "simple" parser; keep nested query objects (a[b]=1) working.
app.set("query parser", "extended");
// Trust X-Forwarded-For only from private-network proxies (Docker, nginx on the same
// host/LAN). Trusting every hop let any client spoof its IP and dodge rate limits.
app.set("trust proxy", process.env.TRUST_PROXY?.trim() || "loopback, linklocal, uniquelocal");
const normalizeOrigin = (url) => {
  if (!url) return url;
  return url.replace(/\/+$/, "");
};
const DEV_DEFAULT_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"];
function isLocalDevOrigin(origin) {
  if (!origin) return false;
  try {
    const { hostname } = new URL(origin);
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
  } catch {
    return false;
  }
}
function getSelfSpaOrigins() {
  const port = process.env.PORT || 3001;
  const protocol = process.env.PROTOCOL || "http";
  return [`${protocol}://localhost:${port}`, `${protocol}://127.0.0.1:${port}`];
}
function getAllowedOrigins() {
  const fromEnv = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => normalizeOrigin(origin.trim()))
    .filter(Boolean);
  const frontendBase = normalizeOrigin((process.env.FRONTEND_BASE_URL || "").trim());
  const merged = [...fromEnv, ...getSelfSpaOrigins()];
  if (frontendBase) merged.push(frontendBase);
  if (merged.length > 0) return [...new Set(merged)];
  if (process.env.NODE_ENV !== "production") {
    return [...DEV_DEFAULT_ORIGINS, ...getSelfSpaOrigins()];
  }
  return getSelfSpaOrigins();
}
function isOriginAllowed(origin) {
  const normalizedOrigin = normalizeOrigin(origin);
  if (getAllowedOrigins().includes(normalizedOrigin)) return true;
  return !isSetupMarkedComplete() && isLocalDevOrigin(normalizedOrigin);
}
const corsOptions = {
  origin: (origin, callback) => {
    if (!origin) {
      callback(null, true);
      return;
    }
    if (isOriginAllowed(origin)) {
      callback(null, true);
      return;
    }
    const normalizedOrigin = normalizeOrigin(origin);
    const allowedOrigins = getAllowedOrigins();
    console.warn(`⚠️  CORS blocked — origin: "${origin}" (normalized: "${normalizedOrigin}")`);
    console.warn("   Allowed origins:", allowedOrigins);
    callback(null, false);
  },
  credentials: true,
  exposedHeaders: ["Content-Disposition", "X-Veritas-Installer-Version"],
};
app.use(requestLogger);
// Write requests carry who makes them down to the database (audit log triggers).
app.use(auditContextMiddleware);
app.use(cors(corsOptions));
app.use(securityHeaders);
app.use(cookieParser());
app.use(createCrossSiteWriteGuard(isOriginAllowed));
app.use(bodyParser);
app.use(checkMaintenanceMode);
app.use(
  "/uploads/login-branding",
  (req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'",
    );
    next();
  },
  express.static("uploads/login-branding"),
);
app.use(
  "/uploads/report-branding",
  (req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=86400");
    next();
  },
  express.static("uploads/report-branding"),
);
app.use(
  "/uploads/email-assets",
  (req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    next();
  },
  express.static("uploads/email-assets"),
);
// Only ticket attachments and avatars are linked directly. Everything else in uploads/
// (client and equipment files, knowledge assets, campaign reports, updater leftovers…)
// goes through permission-checked API routes and must not be reachable here.
const DIRECT_UPLOAD_FOLDERS = ["/tickets/", "/avatars/"];
app.use(
  "/uploads",
  verifyJWT,
  restrictPortalAccountsOnUploads,
  (req, res, next) => {
    let requested;
    try {
      requested = decodeURIComponent(req.path).replace(/\\/g, "/").toLowerCase();
    } catch {
      return res.status(400).end();
    }
    // "/tickets/../updates/…" would otherwise escape the allowed folder inside uploads/.
    if (requested.split("/").includes("..")) return res.status(404).end();
    if (DIRECT_UPLOAD_FOLDERS.some((folder) => requested.startsWith(folder))) return next();
    return res.status(404).end();
  },
  express.static("uploads"),
);
await initDBConnection();
if (await canRunAutoSchemaMigrations()) {
  try {
    await runPostSetupSchemaMigrations();
  } catch (err) {
    console.error("[startup] Post-installation migrations failed:", err.message);
  }
  // Docker rebuilds drop .setup-complete; rematerialize when DB install is already valid.
  if (!isSetupMarkedComplete()) {
    try {
      markSetupComplete();
      console.log("[setup] Restored .setup-complete marker from database state.");
    } catch (err) {
      console.warn("[setup] Could not restore .setup-complete marker:", err?.message || err);
    }
  }
} else if (!isSetupMarkedComplete()) {
  console.log(
    "[setup] Installation in progress — create the schema via the wizard: http://localhost:3000/setup",
  );
}
await refreshProLicenseState();
// License check in the background: this tick only asks the license server once the cached
// answer is due (every 15 minutes, a minute after a failed check), even on an idle instance.
setInterval(() => {
  ensureFreshLicense().catch((err) => {
    console.error("[license] background refresh:", err?.message || err);
  });
}, 60_000).unref?.();
app.use("/api", restrictPortalAccountsToPortalApi);
app.use(moduleGuard);
app.use("/api/client-errors", clientErrorsRouter);
app.use("/api/setup", setupRoutes);
app.use("/api/edition", editionRoutes);
app.use("/api/license", licenseRoutes);
app.use("/api/audit-log", auditLogRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/profiles", profilesRouter);
app.use("/api/permissions", permissionsRouter);
app.use("/api/teams", requireProAuth, teamsRoutes);
app.use("/api/user-settings", userSettingsRoutes);
app.use("/api/clients", campaignRoutes);
app.use("/api/clients", clientPortalBrandingRouter);
app.use("/api/clients", clientsRoutes);
app.use("/api/clients-general", clientsRoutes);
app.use("/api/clients/modules", modulesRouterExport);
app.use("/api/material-types", materialTypesRoutes);
app.use("/api/contacts", contactsRoutes);
app.use("/api/prestataires", prestatairesRoutes);
app.use("/api/monitoring-documents", requireProAuth, monitoringDocumentsRouter);
app.use("/api/client-files", requireProAuth, clientFilesRouter);
app.use("/api/vault-secrets", requireProAuth, vaultSecretsRouter);
app.use("/api/equipment-files", equipmentFilesRouter);
app.use("/api/client-portal", clientPortalRouter);
app.use("/api/client-portal-users", clientPortalUsersRouter);
app.use("/api/public/knowledge", publicKnowledgeRouter);
app.use("/api/public/support-forms", publicSupportFormsRouter);
app.use("/api/knowledge-articles", knowledgeArticlesRouter);
app.use("/api/knowledge", knowledgeWorkspaceRouter);
app.use("/api/knowledge-folders", knowledgeFoldersRouter);
app.use("/api/knowledge-categories", knowledgeCategoriesRouter);
app.use("/api/knowledge-emojis", knowledgeEmojisRouter);
app.use("/api/settings", settingsRoutes);
app.use("/api/general-settings", generalSettingsRoutes);
app.use("/api/login-branding", loginBrandingRoutes);
app.use("/api/notification-sounds", notificationSoundsRouter);
app.use("/api/report-branding", reportBrandingRoutes);
app.use("/api/report-templates", requireProAuth, reportTemplatesRoutes);
app.use("/api/sla-settings", slaSettingsRoutes);
app.use("/api/sales-work-time", requireProAuth, salesWorkTimeRoutes);
app.use("/api/contract-module-options", requireProAuth, contractModuleOptionsRoutes);
app.use("/api/planning-event-types", requireProAuth, planningEventTypesRoutes);
app.use("/api/equipment-families", equipmentFamiliesRoutes);
app.use("/api/maintenance", maintenanceRoutes);
app.use("/api/updater", updaterRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/tech-news", techNewsRoutes);
app.use("/api/email", requireProAuth, emailRoutes);
app.use("/api/events", requireProAuth, eventsRoutes);
app.use("/api/planning-tours", requireProAuth, planningToursRoutes);
app.use("/api/tickets", ticketsRoutes);
app.use("/api/projects", projectsRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/subscriptions", subscriptionsRoutes);
app.use("/api/search", globalSearchRoutes);
app.use("/api/geocode", geocodeRoutes);
app.use("/api/rmm", rmmRouter);
app.use("/api/patches", patchesRouter);
// Same router without /api (agents installed with the old address): portal accounts are
// confined the same way as under /api.
app.use("/rmm", (req, res, next) => {
  const scoped = Object.create(req);
  Object.defineProperty(scoped, "path", { value: `${req.baseUrl}${req.path}` });
  return restrictPortalAccountsToPortalApi(scoped, res, next);
});
app.use("/rmm", rmmRouter);
app.use("/api", testsRoutes);
app.use("/api", supportReportRoutes);
// Integrations, each behind its edition gate (routes/integrations/integrationMounts.js).
mountIntegrationRoutes(app, {
  ai: aiRouter,
  bitdefender: bitdefenderRouter,
  bitdefenderClient: bitdefenderClientRouter,
  mailinblack: mailinblackRouter,
  mailinblackClient: mailinblackClientRouter,
  ovh: ovhRouter,
  checkmk: checkmkRouter,
  whatsapp: whatsappRouter,
  hycu: hycuRouter,
  proxmox: proxmoxRouter,
  virt: virtRouter,
  unifi: unifiRouter,
  unifiClient: unifiClientRouter,
  office365: office365Router,
  office365Client: office365ClientRouter,
  partnerCenter: partnerCenterRouter,
});
app.use("/api/equipment-monitoring-alerts", equipmentMonitoringAlertsRouter);
app.use("/api/equipment", equipmentMetaRouter);
app.use("/api/supervision/alert-rules", supervisionAlertRulesRouter);
app.use("/api/supervision/monitoring-automation", monitoringAutomationRouter);
app.use("/api/supervision/alerts", supervisionAlertsRouter);
app.use("/api/supervision/interventions", supervisionInterventionsRouter);
app.use("/api/supervision/followups", supervisionFollowupsRouter);
app.use("/api/supervision/park-snapshots", supervisionParkSnapshotsRouter);
// Webhook and pushed-email collectors (secret token in the URL, no session).
app.use("/api/inbound", inboundRouter);
// Sender block / allow lists and quarantine of inbound emails.
app.use("/api/mail-filter", mailFilterRouter);
// Legacy mounts without /api: apply the same portal-account filter as /api, with the full
// path (e.g. a client calling GET /users/active must be refused like GET /api/users/active).
app.use(["/maintenance", "/users", "/profiles", "/teams"], (req, res, next) => {
  const scoped = Object.create(req);
  Object.defineProperty(scoped, "path", { value: `${req.baseUrl}${req.path}` });
  return restrictPortalAccountsToPortalApi(scoped, res, next);
});
app.use("/maintenance", maintenanceRoutes);
app.use("/auth", authRoutes);
app.use("/users", userRoutes);
app.use("/profiles", profilesRouter);
app.use("/teams", requireProAuth, teamsRoutes);
// Note: do not mount testsRoutes on "/" — its requireSetupOrAdmin catch-all would
// block the SPA and public pages. Public status lives under /api (and aliases below).
app.get("/status", (req, res) => {
  res.json({ status: "ok" });
});
app.get("/db-status", async (req, res) => {
  if (!process.env.DATABASE_URL?.trim()) {
    return res.json({ status: "error", error: "Database not configured" });
  }
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  } catch (err) {
    const payload = { status: "error" };
    if (process.env.NODE_ENV !== "production") payload.error = err.message;
    res.json(payload);
  }
});
app.get("/health/live", (req, res) => {
  res.status(200).json({
    status: "alive",
    timestamp: new Date().toISOString(),
  });
});
app.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({
      status: "healthy",
      timestamp: new Date().toISOString(),
      database: "connected",
    });
  } catch (err) {
    res.status(503).json({
      status: "unhealthy",
      timestamp: new Date().toISOString(),
      database: "disconnected",
      ...(process.env.NODE_ENV !== "production"
        ? {
            error: err.message,
          }
        : {}),
    });
  }
});
app.get("/api", (req, res) => {
  res.json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    database: "connected",
    message: "API endpoint accessible",
    endpoints: {
      health: "/api/health",
      status: "/api/status",
      dbStatus: "/api/db-status",
      maintenance: "/api/maintenance/status",
      auth: "/api/auth/me",
    },
  });
});
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({
      error: "Invalid request body.",
    });
  }
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body too large." });
  }
  next(err);
});
const frontendBuildDir = resolveFrontendBuildDir();
if (frontendBuildDir) {
  app.use(
    express.static(frontendBuildDir, {
      index: false,
      setHeaders(res, filePath) {
        // Files under /static/ carry a content hash in their name: they never change.
        // Everything else (index.html, service-worker.js, version.json, theme-init.js…)
        // keeps its name across builds and must be checked on every load.
        const hashed = filePath.split(path.sep).join("/").includes("/static/");
        res.setHeader(
          "Cache-Control",
          hashed && process.env.NODE_ENV === "production"
            ? "public, max-age=31536000, immutable"
            : "no-cache",
        );
      },
    }),
  );
  app.get("/{*splat}", (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (req.path.startsWith("/api") || req.path.startsWith("/uploads") || req.path === "/health") {
      return next();
    }
    // A missing file (a script of a previous build…) is a 404, never the app page: served as
    // a script, the HTML page left the screen blank until a hard refresh.
    if (req.path.startsWith("/static/") || /\.[a-z0-9]{1,8}$/i.test(req.path)) {
      return res.status(404).type("text/plain").send("Not found");
    }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(frontendBuildDir, "index.html"), (err) => {
      if (err) next(err);
    });
  });
}
const PORT = process.env.PORT || 3001;
function getServerIPs() {
  const interfaces = os.networkInterfaces();
  const ips = ["localhost"];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === "IPv4" && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}
const PROTOCOL = process.env.PROTOCOL || "http";
const SERVER_IPS = getServerIPs();
const server = app.listen(PORT, "0.0.0.0", () => {
  const urls = SERVER_IPS.map((ip) => `${PROTOCOL}://${ip}:${PORT}`);
  const editionInfo = getEditionPayload();
  console.log(`✅ Server running on:`);
  urls.forEach((url) => console.log(`   ${url}`));
  const licenseNote = editionInfo.license?.devBypass
    ? " (dev Pro bypass)"
    : editionInfo.license?.valid
      ? ` (license ${editionInfo.license.status || "active"})`
      : editionInfo.limits
        ? " (Community limits active)"
        : "";
  console.log(`   Veritas edition: ${editionInfo.edition}${licenseNote}`);
  // Named in the audit log (tickets and replies created from e-mails, from alerts): their
  // timers keep the context they were started in.
  try {
    runAsAuditTask("mail_collector", startMailCollectorPoller);
  } catch (err) {
    console.error("[mail-collector-poller] Failed to start:", err?.message || err);
  }
  try {
    startKpiReportPoller();
  } catch (err) {
    console.error("[kpi-report-poller] Failed to start:", err?.message || err);
  }
  try {
    startNotificationSoonPoller();
  } catch (err) {
    console.error("[notification-soon-poller] Failed to start:", err?.message || err);
  }
  // Une synchro Checkmk encore « running » au démarrage a été tuée par l'arrêt du serveur :
  // on la ferme, sinon le centre de supervision l'affiche bloquée (ex. 92 %) pour toujours.
  closeStaleCheckmkSyncRuns({ olderThanMs: 0, reason: "Interrompue (redémarrage du serveur)" })
    .then((n) => n && console.log(`[checkmk-fleet-sync] ${n} synchro(s) interrompue(s) fermée(s)`))
    .catch((err) => console.warn("[checkmk-fleet-sync] cleanup:", err?.message || err));
  try {
    runAsAuditTask("supervision", startMonitoringAlertPoller);
  } catch (err) {
    console.error("[monitoring-alert-poller] Failed to start:", err?.message || err);
  }
  try {
    startProxmoxSyncPoller();
    startIntegrationAlertsPoller();
  } catch (err) {
    console.error("[proxmox-sync] Failed to start:", err?.message || err);
  }
  try {
    startVirtSyncPoller();
  } catch (err) {
    console.error("[virt-sync] Failed to start:", err?.message || err);
  }
  try {
    startMfaCampaignPoller();
  } catch (err) {
    console.error("[mfa-campaign-poller] Failed to start:", err?.message || err);
  }
  // Windows update deployments and the CVE catalog (Cybersécurité › Correctifs).
  try {
    runAsAuditTask("patch_management", startPatchManagementPoller);
  } catch (err) {
    console.error("[patches] Failed to start:", err?.message || err);
  }
  startBackupScheduler();
  startAuditLogMaintenance();
});
// Last resort: unhandled errors answer JSON without leaking the stack trace.
app.use((err, req, res, _next) => {
  console.error(`[http] ${req.method} ${req.path} failed:`, err);
  if (res.headersSent) return;
  res.status(err.status && err.status < 500 ? err.status : 500).json({ error: "Internal error." });
});
// Graceful shutdown: stop accepting connections, let in-flight requests finish, stop the
// pollers, close the database pools. Docker sends SIGTERM and kills after 10 s.
const SHUTDOWN_TIMEOUT_MS = 8_000;
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[shutdown] ${signal} received, closing…`);
  const forceExit = setTimeout(() => {
    console.error("[shutdown] Timed out, forcing exit.");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();
  for (const stop of [
    stopMailCollectorPoller,
    stopKpiReportPoller,
    stopNotificationSoonPoller,
    stopMonitoringAlertPoller,
    stopProxmoxSyncPoller,
    stopIntegrationAlertsPoller,
    stopVirtSyncPoller,
    stopMfaCampaignPoller,
    stopPatchManagementPoller,
    stopBackupScheduler,
    stopAuditLogMaintenance,
  ]) {
    try {
      stop();
    } catch {}
  }
  await flushCollabRooms().catch(() => {});
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeIdleConnections?.();
  });
  await closeDBConnections();
  console.log("[shutdown] Done.");
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  console.error("[process] Unhandled promise rejection:", reason);
});
