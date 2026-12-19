import verifyJWT from "../../middleware/auth.js";
import { requirePro, requireProAuth } from "../../middleware/edition.js";
import { isCommunity } from "../../utils/platform/edition.js";
import { ensureFreshLicense } from "../../utils/platform/proLicense.js";

/**
 * Edition of each integration API, in one place. It follows the admin catalogue
 * (frontend `integrationsCatalog.js`, `COMMUNITY_FREE_INTEGRATION_IDS`): Bitdefender,
 * Mailinblack and OVH are free, every other integration (AI included) is sold with Veritas Pro.
 *
 * - `free`: open in Community; each route checks the session itself.
 * - `pro`: session, then a Pro license (Community: 403 `PRO_FEATURE_REQUIRED`).
 * - `pro-webhook`: Pro license checked first, for routers that carry an inbound webhook called
 *   without a session (Checkmk notifications, Meta for WhatsApp). In Community the webhook is
 *   refused with the same 403; the other routes of these routers check the session themselves.
 *
 * Mail collection (`/api/inbound`, `/api/mail-filter`) is not an integration: it stays in
 * Community and is mounted apart.
 */
export const INTEGRATION_ROUTES = [
  { path: "/api/ai", router: "ai", edition: "pro" },
  { path: "/api/bitdefender", router: "bitdefender", edition: "free" },
  { path: "/api/client-bitdefender", router: "bitdefenderClient", edition: "free" },
  { path: "/api/mailinblack", router: "mailinblack", edition: "free" },
  { path: "/api/client-mailinblack", router: "mailinblackClient", edition: "free" },
  { path: "/api/ovh", router: "ovh", edition: "free" },
  { path: "/api/checkmk", router: "checkmk", edition: "pro-webhook" },
  { path: "/api/whatsapp", router: "whatsapp", edition: "pro-webhook" },
  { path: "/api/hycu", router: "hycu", edition: "pro" },
  { path: "/api/proxmox", router: "proxmox", edition: "pro" },
  { path: "/api/virt", router: "virt", edition: "pro" },
  { path: "/api/unifi", router: "unifi", edition: "pro" },
  { path: "/api/client-unifi", router: "unifiClient", edition: "pro" },
  { path: "/api/office365", router: "office365", edition: "pro" },
  { path: "/api/client-office365", router: "office365Client", edition: "pro" },
  { path: "/api/partner-center", router: "partnerCenter", edition: "pro" },
];

const GATES = {
  free: [],
  pro: [requireProAuth],
  "pro-webhook": [requirePro],
};

/**
 * Status routes a Pro integration still answers in Community, with the body below, so the
 * interface hides the feature without an error (AI: off, needs Veritas Pro). In Pro they reach
 * the integration's router like any other route.
 */
export const COMMUNITY_STATUS_ROUTES = [
  {
    path: "/api/ai/status",
    body: { enabled: false, configured: false, proRequired: true, features: {} },
  },
];

async function answerStatusInCommunity(body, _req, res, next) {
  try {
    await ensureFreshLicense();
  } catch {
    /* the cached edition decides */
  }
  if (isCommunity()) return res.json(body);
  return next();
}

/**
 * Mounts every integration router behind its edition gate.
 * @param {import("express").Express} app
 * @param {Record<string, import("express").RequestHandler>} routers keyed like `INTEGRATION_ROUTES`
 */
export function mountIntegrationRoutes(app, routers) {
  for (const { path, body } of COMMUNITY_STATUS_ROUTES) {
    app.get(path, verifyJWT, (req, res, next) => answerStatusInCommunity(body, req, res, next));
  }
  for (const { path, router, edition } of INTEGRATION_ROUTES) {
    const handler = routers?.[router];
    if (!handler) throw new Error(`[integrations] No router "${router}" for ${path}`);
    app.use(path, ...GATES[edition], handler);
  }
}
