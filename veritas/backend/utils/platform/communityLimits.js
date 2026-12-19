import { pool } from "../../database/db.js";
import { COMMUNITY_LIMITS, isCommunity, isPro } from "./edition.js";
import {
  ensureFreshLicense,
  getLicensedMspAgentLimit,
  refreshLicenseIfOlderThan,
} from "./proLicense.js";
// Before refusing a user over the subscribed count, the license is re-read if older than this:
// users just added to the subscription count without waiting for the next 15-minute check.
const AGENT_LIMIT_RECHECK_MS = 30_000;
const ACTIVE_MSP_AGENTS_SQL = `
  SELECT COUNT(*)::int AS count
  FROM v_b_users
  WHERE is_active = true
    AND COALESCE(role, '') <> 'client'
`;
const ACTIVE_CLIENT_PORTAL_SQL = `
  SELECT COUNT(*)::int AS count
  FROM v_b_users
  WHERE is_active = true
    AND COALESCE(role, '') = 'client'
`;
const CLIENTS_COUNT_SQL = `SELECT COUNT(*)::int AS count FROM v_b_clients`;
const CONTACTS_COUNT_SQL = `SELECT COUNT(*)::int AS count FROM v_b_contacts`;
const RMM_AGENTS_COUNT_SQL = `
  SELECT COUNT(*)::int AS count
  FROM v_b_rmm_agents
  WHERE COALESCE(status, 'active') = 'active'
`;
function editionLimitError(code, message) {
  const err = new Error(message);
  err.status = 403;
  err.code = code;
  return err;
}
function communityLimitError(code, message) {
  return editionLimitError(code, message);
}
async function countQuery(sql) {
  const result = await pool.query(sql);
  return Number(result.rows[0]?.count) || 0;
}
/**
 * Seat count an account joins through a change of role or activation: "agent" (users, the
 * internal roles), "client" (client portal accounts), or null when it joins none or stays in the
 * count it is already in. Reactivating an account and turning a portal account into an internal
 * one both take a seat.
 * @param {{ role?: string | null, isActive?: boolean, nextRole?: string | null, nextIsActive?: boolean }} change
 * @returns {"agent" | "client" | null}
 */
export function seatJoinedByAccountChange({ role, isActive, nextRole, nextIsActive }) {
  const seatOf = (accountRole, active) => {
    if (!active) return null;
    return String(accountRole || "").toLowerCase() === "client" ? "client" : "agent";
  };
  const current = seatOf(role, Boolean(isActive));
  const next = seatOf(nextRole ?? role, nextIsActive ?? Boolean(isActive));
  return next && next !== current ? next : null;
}
/**
 * Users are the billing unit: active internal accounts (role other than client), the ones the
 * code calls "MSP agents" (`mspAgents`, `COMMUNITY_AGENT_LIMIT`). Community caps them, Pro caps
 * them at the subscribed count (5 minimum, enforced by the license server).
 */
export async function assertMspAgentLimit(extra = 0, options = {}) {
  await ensureFreshLicense();
  const count = await countQuery(ACTIVE_MSP_AGENTS_SQL);
  if (isCommunity()) {
    if (count + extra > COMMUNITY_LIMITS.mspAgents) {
      throw editionLimitError(
        "COMMUNITY_AGENT_LIMIT",
        `Community limit: maximum ${COMMUNITY_LIMITS.mspAgents} users. Upgrade to Veritas Pro.`,
      );
    }
    return;
  }
  if (!isPro()) return;
  const limit = getLicensedMspAgentLimit();
  if (limit == null || count + extra <= limit) return;
  if (!options.rechecked) {
    await refreshLicenseIfOlderThan(AGENT_LIMIT_RECHECK_MS);
    return assertMspAgentLimit(extra, { rechecked: true });
  }
  throw editionLimitError(
    "PRO_AGENT_LIMIT",
    `Pro limit: maximum ${limit} user(s) under your subscription. Update your subscription or deactivate accounts.`,
  );
}
/** Active internal accounts: the users a Pro license counts. */
export async function getActiveMspAgentCount() {
  return countQuery(ACTIVE_MSP_AGENTS_SQL);
}
export async function getActiveClientPortalCount() {
  return countQuery(ACTIVE_CLIENT_PORTAL_SQL);
}
export async function assertCommunityClientPortalLimit(extra = 0) {
  if (!isCommunity()) return;
  const count = await getActiveClientPortalCount();
  if (count + extra > COMMUNITY_LIMITS.clientPortalUsers) {
    throw communityLimitError(
      "COMMUNITY_CLIENT_PORTAL_LIMIT",
      `Community limit: maximum ${COMMUNITY_LIMITS.clientPortalUsers} client portal accounts.`,
    );
  }
}
export async function assertCommunityClientsLimit(extra = 0) {
  if (!isCommunity()) return;
  const count = await countQuery(CLIENTS_COUNT_SQL);
  if (count + extra > COMMUNITY_LIMITS.clients) {
    throw communityLimitError(
      "COMMUNITY_CLIENT_LIMIT",
      `Community limit: maximum ${COMMUNITY_LIMITS.clients} companies.`,
    );
  }
}
export async function assertCommunityContactsLimit(extra = 0) {
  if (!isCommunity()) return;
  const count = await countQuery(CONTACTS_COUNT_SQL);
  if (count + extra > COMMUNITY_LIMITS.contacts) {
    throw communityLimitError(
      "COMMUNITY_CONTACT_LIMIT",
      `Community limit: maximum ${COMMUNITY_LIMITS.contacts} contacts.`,
    );
  }
}
export async function assertCommunityRmmAgentLimit(extra = 0) {
  if (!isCommunity()) return;
  const count = await countQuery(RMM_AGENTS_COUNT_SQL);
  if (count + extra > COMMUNITY_LIMITS.rmmAgents) {
    throw communityLimitError(
      "COMMUNITY_RMM_AGENT_LIMIT",
      `Community limit: maximum ${COMMUNITY_LIMITS.rmmAgents} RMM agents. Veritas Pro has no RMM endpoint limit.`,
    );
  }
}
export function assertCommunitySitesLimit(sites) {
  if (!isCommunity()) return;
  const count = Array.isArray(sites) ? sites.length : 0;
  const limit = COMMUNITY_LIMITS.sitesPerClient;
  if (count > limit) {
    throw communityLimitError(
      "COMMUNITY_SITES_LIMIT",
      `Community limit: maximum ${limit} sites per company. Upgrade to Veritas Pro.`,
    );
  }
}
function assertCommunityTicketTemplatesLimit(templates) {
  if (!isCommunity()) return;
  const count = Array.isArray(templates) ? templates.length : 0;
  const limit = COMMUNITY_LIMITS.ticketTemplates;
  if (count > limit) {
    throw communityLimitError(
      "COMMUNITY_TICKET_TEMPLATES_LIMIT",
      `Community limit: maximum ${limit} templates. Upgrade to Veritas Pro.`,
    );
  }
}
function assertCommunityTicketMacrosLimit(macros) {
  if (!isCommunity()) return;
  const count = Array.isArray(macros) ? macros.length : 0;
  const limit = COMMUNITY_LIMITS.ticketMacros;
  if (count > limit) {
    throw communityLimitError(
      "COMMUNITY_TICKET_MACROS_LIMIT",
      `Community limit: maximum ${limit} macros. Upgrade to Veritas Pro.`,
    );
  }
}
export function assertCommunityTicketAutomationLimits(config) {
  assertCommunityTicketTemplatesLimit(config?.commentTemplates);
  assertCommunityTicketMacrosLimit(config?.macros);
}
export function sendCommunityLimitError(res, err) {
  return res.status(err.status || 403).json({
    error: err.message,
    code: err.code || "EDITION_LIMIT",
  });
}
