/**
 * Mapping assistant: Checkmk hosts not linked to any equipment, with suggested pairs.
 * Applying a suggestion goes through the regular PATCH …/checkmk-mapping route (same
 * permissions and equipment log as a manual mapping).
 */
import express from "express";
import { pool } from "../../../database/db.js";
import verifyJWT from "../../../middleware/auth.js";
import { requireAnyPermission } from "../../../middleware/permissions.js";
import { authenticateCheckMK, checkmkFetch, getCheckMKSettings } from "./utils.js";
import {
  rankHostsForEquipment,
  suggestCheckmkMappings,
} from "../../../utils/integrations/checkmkMappingSuggestions.js";
import {
  resolveCheckmkMappingFamily,
  resolveCheckmkMappingTable,
} from "../../../utils/supervision/checkmkMappableFamilies.js";

const router = express.Router();

/** Familles parcourues par l'assistant global (postes et familles personnalisées exclus : trop de bruit). */
const FAMILY_TABLES = {
  servers: "v_b_clients_m_servers",
  stockage: "v_b_clients_m_stockage",
  firewall: "v_b_clients_m_firewall",
  switch: "v_b_clients_m_switch",
  wifi: "v_b_clients_m_wifi",
  alimentation: "v_b_clients_m_alimentation",
  routeur: "v_b_clients_m_routeur",
  toip: "v_b_clients_m_toip",
  internet: "v_b_clients_m_internet",
};

async function tableColumns(table) {
  const { rows } = await pool.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1`,
    [table],
  );
  return new Set(rows.map((row) => row.column_name));
}

/** Every active equipment of the monitored families, mapped or not. */
async function loadEquipmentForMapping(familyTables = FAMILY_TABLES) {
  const out = [];
  for (const [family, table] of Object.entries(familyTables)) {
    try {
      const columns = await tableColumns(table);
      if (!columns.size) continue;
      const ip = columns.has("ip") ? "COALESCE(e.ip::text, e.data->>'ip')" : "e.data->>'ip'";
      const host = columns.has("checkmk_host_name")
        ? "COALESCE(e.checkmk_host_name, e.data->>'checkmk_host_name', e.data->'checkmkMapping'->>'checkmk_host_name')"
        : "COALESCE(e.data->>'checkmk_host_name', e.data->'checkmkMapping'->>'checkmk_host_name')";
      const { rows } = await pool.query(
        `SELECT e.id::text AS id, e.client_id,
                COALESCE(NULLIF(e.name, ''), NULLIF(e.data->>'nom', ''), NULLIF(e.data->>'hostname', ''), e.item_key) AS name,
                ${ip} AS ip,
                NULLIF(TRIM(${host}), '') AS host_name,
                c.name AS client_name
           FROM ${table} e
           LEFT JOIN v_b_clients c ON c.id = e.client_id
          WHERE e.is_active IS DISTINCT FROM false`,
      );
      for (const row of rows) {
        out.push({
          equipmentId: row.id,
          clientId: row.client_id,
          clientName: row.client_name || null,
          family,
          name: row.name || "",
          ip: row.ip || null,
          hostName: row.host_name || null,
        });
      }
    } catch (err) {
      if (err?.code !== "42P01") console.warn(`[checkmk mapping-assistant] ${table}:`, err.message);
    }
  }
  return out;
}

/** Host inventory from Checkmk's configuration (name, alias, IP, folder, site). */
function normalizeHostConfigItems(items = []) {
  return items
    .map((item) => {
      const extensions = item?.extensions || {};
      const attributes = extensions.attributes || item?.attributes || {};
      const hostName = String(item?.id || item?.title || attributes.name || "").trim();
      if (!hostName) return null;
      return {
        hostName,
        alias: attributes.alias || null,
        ip: attributes.ipaddress || attributes.ipv4address || attributes.address || null,
        folder: extensions.folder || attributes.folder || null,
        site: attributes.site || null,
      };
    })
    .filter(Boolean);
}

async function loadCheckmkHosts() {
  const settings = await getCheckMKSettings();
  if (!settings?.apiUrl || !settings.username || !settings.password) {
    const error = new Error("Checkmk is not configured");
    error.status = 400;
    throw error;
  }
  const auth = await authenticateCheckMK(
    settings.apiUrl,
    settings.username,
    settings.password,
    settings.verifyTls,
  );
  const url = new URL(`${settings.apiUrl}/domain-types/host_config/collections/all`);
  url.searchParams.set("effective_attributes", "true");
  const response = await checkmkFetch(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json", Authorization: auth.auth_header },
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    const error = new Error(`Checkmk ${response.status}: ${text.slice(0, 150)}`);
    error.status = 502;
    throw error;
  }
  const body = await response.json();
  return normalizeHostConfigItems(body?.value || body?.items || []);
}

router.get(
  "/mapping-assistant",
  verifyJWT,
  requireAnyPermission("admin_panel.integrations", "clients_detail.devices"),
  async (req, res) => {
    try {
      const rawClient = req.query.clientId;
      const clientId = rawClient != null && rawClient !== "" ? Number(rawClient) : null;
      const [hosts, equipment] = await Promise.all([loadCheckmkHosts(), loadEquipmentForMapping()]);
      res.json(
        suggestCheckmkMappings({
          hosts,
          equipment,
          clientId: Number.isFinite(clientId) ? clientId : null,
        }),
      );
    } catch (err) {
      console.error("[checkmk mapping-assistant]", err?.message || err);
      res.status(err?.status || 500).json({ error: err?.message || "Server error" });
    }
  },
);

/** Ranked hosts for one equipment: the equipment card uses the same engine as the assistant. */
router.get(
  "/mapping-assistant/equipment",
  verifyJWT,
  requireAnyPermission("admin_panel.integrations", "clients_detail.devices"),
  async (req, res) => {
    const family = resolveCheckmkMappingFamily(req.query.family);
    const equipmentId = String(req.query.equipmentId || "").trim();
    if (!family || !equipmentId) {
      return res.status(400).json({ error: "family and equipmentId are required" });
    }
    try {
      const familyTables = { ...FAMILY_TABLES, [family]: resolveCheckmkMappingTable(family) };
      const [hosts, equipment] = await Promise.all([
        loadCheckmkHosts(),
        loadEquipmentForMapping(familyTables),
      ]);
      res.json(rankHostsForEquipment({ hosts, equipment, target: { family, equipmentId } }));
    } catch (err) {
      console.error("[checkmk mapping-assistant/equipment]", err?.message || err);
      res.status(err?.status || 500).json({ error: err?.message || "Server error" });
    }
  },
);

export default router;
