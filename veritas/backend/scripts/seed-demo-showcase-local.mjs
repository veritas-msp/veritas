/**
 * Données de vitrine pour les captures d'écran du site, sur la base LOCALE uniquement.
 * (À ne pas confondre avec seed-demo-showcase.mjs, qui complète la base de démo séparée
 * créée par demo-db.mjs.)
 * Complète le jeu de démonstration de seed-demo-data.mjs (entreprises « DEMO-xx ») avec :
 *   - une file de supervision vivante : alertes Checkmk, Proxmox VE, Azure, Bitdefender,
 *     HYCU, UniFi, Mailinblack, OVHcloud et agent RMM, dont certaines prises en charge
 *     par un technicien, liées à un ticket ou déjà revenues plusieurs fois ;
 *   - les relevés Checkmk des équipements concernés (statut vert / orange / rouge) ;
 *   - la carte d'infrastructure et d'impact de deux entreprises (DEMO-08, DEMO-04) ;
 *   - deux modèles de rapport personnalisés, deux rapports enregistrés, deux envois
 *     programmés du rapport KPI ;
 *   - un tenant Microsoft 365 (licences, utilisateurs, MFA) pour DEMO-08 ;
 *   - un historique de tickets résolus sur 90 jours (SLA, satisfaction) et une validation
 *     de résolution en attente côté client sur le ticket 82.
 *
 *   node scripts/seed-demo-showcase-local.mjs          # crée ou rafraîchit (relançable)
 *   node scripts/seed-demo-showcase-local.mjs --purge  # retire tout ce que ce script a créé
 *                                                      # et remet les réglages à l'identique
 *
 * Réglages touchés (valeurs d'origine gardées dans v_b_settings « DEMO_SHOWCASE_SEED_STATE »
 * et restaurées par --purge) : INTEGRATION_CHECKMK_ENABLED=true (sans identifiants : la file
 * n'affiche les alertes d'outils que si Checkmk est activé), CHECKMK_SYNC_INTERVAL_MINUTES=1440
 * (le poller ne lance qu'une synchro par jour et les relevés restent « frais » 48 h), module
 * Office 365 de DEMO-08 (liste des tenants).
 *
 * Tout ce qui est créé est reconnaissable : identifiants déterministes (UUID dérivés d'une clé),
 * marqueur « demoSeed » dans les champs JSON, préfixe « demo-showcase- » des modèles.
 * Relancer le script supprime ses propres lignes puis les recrée (âges et fraîcheur remis à
 * jour) ; les tickets d'historique gardent leur numéro d'une exécution à l'autre.
 *
 * À lancer AVANT un « seed-demo-data.mjs --reset » : celui-ci supprime les entreprises de démo
 * et laisserait orphelines les lignes de ce script (cartes, alertes, relevés).
 * Refuse de tourner si la base n'est pas locale.
 */
import crypto from "node:crypto";
import zlib from "node:zlib";
import { closeDBConnections, initDBConnection, pool } from "../database/db.js";
import { buildBitdefenderAlerts } from "../utils/supervision/integrationAlerts/bitdefender.js";
import { buildHycuAlerts } from "../utils/supervision/integrationAlerts/hycu.js";
import { buildMailinblackAlerts } from "../utils/supervision/integrationAlerts/mailinblack.js";
import { buildOvhDomainAlerts } from "../utils/supervision/integrationAlerts/ovh.js";
import { buildUnifiAlerts } from "../utils/supervision/integrationAlerts/unifi.js";
import { formatMonitorIssueLabel } from "../utils/supervision/monitorIssueLabel.js";

const SEED = "demo-showcase";
const STATE_KEY = "DEMO_SHOWCASE_SEED_STATE";
const NOW = new Date();
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ago = (ms) => new Date(NOW.getTime() - ms);
const iso = (d) => (d ? new Date(d).toISOString() : null);

// Réglages appliqués pendant la vitrine (restaurés par --purge).
const MANAGED_SETTINGS = [
  {
    key: "INTEGRATION_CHECKMK_ENABLED",
    value: "true",
    label: "Intégration Checkmk activée",
    section: "checkmk",
  },
  {
    key: "CHECKMK_SYNC_INTERVAL_MINUTES",
    value: "1440",
    label: "Intervalle de synchronisation Checkmk (minutes)",
    section: "checkmk",
  },
];
// Entreprises dont le module Office 365 est activé pour la liste des tenants.
const O365_CLIENT_NUMBERS = ["DEMO-08"];

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

/** UUID stable dérivé d'une clé : relancer le script retrouve les mêmes lignes. */
function uid(key) {
  const h = crypto.createHash("sha1").update(`veritas-demo-showcase:${key}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

/** Hexadécimal stable (identifiants d'outils tiers : postes GravityZone…). */
const hexId = (key, len = 24) =>
  crypto.createHash("sha1").update(`veritas-demo-showcase:${key}`).digest("hex").slice(0, len);

// Générateur pseudo-aléatoire déterministe (mulberry32) : même historique à chaque exécution.
let prngState = 2026;
function rand() {
  prngState = (prngState + 0x6d2b79f5) | 0;
  let t = prngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const weighted = (pairs) => {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [value, w] of pairs) {
    r -= w;
    if (r <= 0) return value;
  }
  return pairs[pairs.length - 1][0];
};

function slugPart(value, max = 80) {
  return (
    String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max) || "x"
  );
}

const json = (value) => JSON.stringify(value);

// ---------------------------------------------------------------------------
// Signature manuscrite (PNG généré, pas de dépendance) pour les rapports enregistrés
// ---------------------------------------------------------------------------
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function signatureDataUrl(variant = 0) {
  const w = 360;
  const h = 120;
  const px = new Float32Array(w * h); // couverture d'encre 0..1
  const ink = (x, y, r) => {
    for (let yy = Math.floor(y - r - 1); yy <= Math.ceil(y + r + 1); yy++) {
      for (let xx = Math.floor(x - r - 1); xx <= Math.ceil(x + r + 1); xx++) {
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const d = Math.hypot(xx - x, yy - y);
        const a = Math.max(0, Math.min(1, r + 0.5 - d));
        const i = yy * w + xx;
        px[i] = Math.max(px[i], a);
      }
    }
  };
  const stroke = (fn, steps = 900, width = 1.5) => {
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const [x, y] = fn(t);
      ink(x, y, width * (0.75 + 0.35 * Math.sin(t * Math.PI)));
    }
  };
  const k = variant + 1;
  // Paraphe : boucles cursives décroissantes, puis soulignement appuyé.
  stroke((t) => {
    const x = 28 + t * 250;
    const env = 1 - 0.55 * t;
    const y =
      66 -
      30 *
        env *
        Math.sin(t * Math.PI * (5 + k)) *
        Math.abs(Math.sin(t * Math.PI * (2.2 + k * 0.3))) +
      9 * Math.sin(t * Math.PI * (11 + 2 * k));
    return [x + 10 * Math.cos(t * Math.PI * (9 + k)), y];
  }, 1600);
  stroke((t) => [60 + t * 260, 92 - 10 * t + 4 * Math.sin(t * Math.PI * 2)], 500, 1.3);
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 4 + 1) + 1 + x * 4;
      raw[o] = 30;
      raw[o + 1] = 58;
      raw[o + 2] = 138;
      raw[o + 3] = Math.round(px[y * w + x] * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

// ---------------------------------------------------------------------------
// Référentiel : ce que l'on retrouve dans les données de démo existantes
// ---------------------------------------------------------------------------
const EQUIPMENT_TABLES = {
  servers: "v_b_clients_m_servers",
  firewall: "v_b_clients_m_firewall",
  switch: "v_b_clients_m_switch",
  wifi: "v_b_clients_m_wifi",
  stockage: "v_b_clients_m_stockage",
  alimentation: "v_b_clients_m_alimentation",
  toip: "v_b_clients_m_toip",
  internet: "v_b_clients_m_internet",
  routeur: "v_b_clients_m_routeur",
  ordinateurs: "v_b_clients_m_ordinateurs",
  save: "v_b_clients_m_save",
  ndd: "v_b_clients_m_ndd",
  antispam: "v_b_clients_m_antispam",
};
// Type d'inventaire (nodeType de la carte d'impact) par famille.
const INVENTORY_TYPE = {
  servers: "Serveurs",
  firewall: "Firewalls",
  switch: "Switch",
  wifi: "BorneWifi",
  stockage: "NAS",
  alimentation: "Alimentation",
  toip: "TOIP",
  internet: "Internet",
  routeur: "Routeur",
};

async function loadContext(client) {
  const clients = (
    await client.query(
      `SELECT id, client_number, name, sites FROM v_b_clients
        WHERE client_number LIKE 'DEMO-%' ORDER BY client_number`,
    )
  ).rows;
  if (!clients.length) {
    throw new Error("Aucune entreprise DEMO-xx : lancez d'abord scripts/seed-demo-data.mjs.");
  }
  const byNumber = new Map(clients.map((c) => [c.client_number, c]));
  const ids = clients.map((c) => Number(c.id));

  const techRows = (
    await client.query(
      `SELECT id, email, username FROM v_b_users WHERE email LIKE '%@demo.veritas.test'`,
    )
  ).rows;
  const tech = (local) => {
    const row = techRows.find((u) => u.email.startsWith(`${local}@`));
    if (!row) throw new Error(`Technicien de démo introuvable : ${local}`);
    return row;
  };
  const techs = {
    manon: tech("manon.dubois"),
    alexandre: tech("alexandre.martin"),
    lea: tech("lea.bernard"),
    nathan: tech("nathan.petit"),
  };

  // Tout le matériel des entreprises de démo, retrouvé par entreprise + nom.
  const equipment = new Map();
  for (const [family, table] of Object.entries(EQUIPMENT_TABLES)) {
    const { rows } = await client.query(
      `SELECT id, client_id, name, data FROM ${table} WHERE client_id = ANY($1::int[])`,
      [ids],
    );
    for (const row of rows) {
      const c = clients.find((x) => Number(x.id) === Number(row.client_id));
      const key = `${c.client_number}|${row.name}`;
      if (!equipment.has(key)) {
        equipment.set(key, { ...row, id: String(row.id), family, clientNumber: c.client_number });
      }
    }
  }
  const contacts = new Map();
  const contactRows = (
    await client.query(
      `SELECT l.client_id, c.id, c.prenom, c.nom, c.email
         FROM v_b_contact_client_links l JOIN v_b_contacts c ON c.id = l.contact_id
        WHERE l.client_id = ANY($1::int[]) ORDER BY c.id`,
      [ids],
    )
  ).rows;
  for (const row of contactRows) {
    const list = contacts.get(Number(row.client_id)) || [];
    list.push(row);
    contacts.set(Number(row.client_id), list);
  }
  const missing = [];
  const eq = (clientNumber, name, { optional = false } = {}) => {
    const row = equipment.get(`${clientNumber}|${name}`) || null;
    if (!row && !optional) missing.push(`${clientNumber} ${name}`);
    return row;
  };
  return { clients, byNumber, techs, equipment, eq, contacts, missing };
}

// ---------------------------------------------------------------------------
// Purge : uniquement ce que ce script a créé
// ---------------------------------------------------------------------------
const TICKET_SLOTS = 200; // identifiants d'historique possibles (uid("ticket:n"))
const ticketIds = () => Array.from({ length: TICKET_SLOTS }, (_, i) => uid(`ticket:${i}`));
const MFA_USER_SLOTS = 60;
const mfaUserIds = () => Array.from({ length: MFA_USER_SLOTS }, (_, i) => uid(`m365:user:${i}`));
const OWN_EQUIPMENT_IDS = () => [
  uid("server:GAR-TMS-AZ01"),
  uid("save:hycu:instance"),
  uid("save:hycu:job:exchange"),
  uid("save:hycu:job:onedrive"),
  uid("ndd:nuances-architecture.com"),
];
const T82_COMMENT_ID = uid("ticket82:resolution-comment");
const T82_VALIDATION_ID = uid("ticket82:validation");

async function readState(client) {
  const row = (await client.query(`SELECT value FROM v_b_settings WHERE key = $1`, [STATE_KEY]))
    .rows[0];
  if (!row?.value) return null;
  try {
    return JSON.parse(row.value);
  } catch {
    return null;
  }
}

async function purge(client, { full }) {
  const counts = {};
  const del = async (label, sql, params) => {
    const r = await client.query(sql, params);
    counts[label] = (counts[label] || 0) + (r.rowCount || 0);
  };

  // Supervision : alertes (les événements suivent en cascade), interventions, relevés.
  const myInterventions = (
    await client.query(
      `SELECT id FROM v_b_supervision_interventions WHERE meta->>'demoSeed' = $1`,
      [SEED],
    )
  ).rows.map((r) => r.id);
  if (myInterventions.length) {
    // Une alerte réelle arrivée entre-temps sur le même équipement a pu rejoindre l'intervention.
    await client.query(
      `UPDATE v_b_supervision_alerts SET intervention_id = NULL
        WHERE intervention_id = ANY($1::uuid[]) AND COALESCE(meta->>'demoSeed', '') <> $2`,
      [myInterventions, SEED],
    );
  }
  await del(
    "v_b_supervision_alerts",
    `DELETE FROM v_b_supervision_alerts WHERE meta->>'demoSeed' = $1`,
    [SEED],
  );
  await del(
    "v_b_supervision_interventions",
    `DELETE FROM v_b_supervision_interventions WHERE meta->>'demoSeed' = $1`,
    [SEED],
  );
  await del(
    "v_b_equipment_checkmk_monitoring",
    `DELETE FROM v_b_equipment_checkmk_monitoring WHERE monitoring_data->>'demoSeed' = $1`,
    [SEED],
  );
  await del(
    "v_b_checkmk_sync_runs",
    `DELETE FROM v_b_checkmk_sync_runs WHERE details->>'demoSeed' = $1`,
    [SEED],
  );

  // Cartes d'impact : nœuds et liens à identifiant déterministe.
  const nodeIds = IMPACT_MAPS.flatMap((map) => map.nodes.map((n) => impactNodeId(map, n.key)));
  await del(
    "v_b_client_impact_edges",
    `DELETE FROM v_b_client_impact_edges
      WHERE id = ANY($1::uuid[]) OR source_node_id = ANY($2::uuid[]) OR target_node_id = ANY($2::uuid[])`,
    [IMPACT_MAPS.flatMap((map) => map.edges.map((e) => impactEdgeId(map, e))), nodeIds],
  );
  await del(
    "v_b_client_impact_nodes",
    `DELETE FROM v_b_client_impact_nodes WHERE id = ANY($1::uuid[])`,
    [nodeIds],
  );

  // Rapports.
  await del(
    "v_b_report_templates",
    `DELETE FROM v_b_report_templates WHERE id LIKE 'demo-showcase-%'`,
  );
  await del("v_b_d_monitoring", `DELETE FROM v_b_d_monitoring WHERE config->>'demoSeed' = $1`, [
    SEED,
  ]);
  await del(
    "v_b_kpi_report_schedules",
    `DELETE FROM v_b_kpi_report_schedules WHERE id = ANY($1::uuid[])`,
    [[uid("kpi:weekly"), uid("kpi:monthly-roux")]],
  );

  // Microsoft 365.
  await del("v_b_clients_m_o365", `DELETE FROM v_b_clients_m_o365 WHERE id = $1`, [
    uid("o365:DEMO-08"),
  ]);
  await del(
    "v_b_clients_c_azure_mfa",
    `DELETE FROM v_b_clients_c_azure_mfa WHERE user_id = ANY($1::text[])`,
    [mfaUserIds()],
  );

  // Tickets d'historique : enfants toujours, lignes seulement en purge complète (sinon elles
  // sont mises à jour sur place pour garder leur numéro).
  const tIds = ticketIds();
  for (const table of [
    "v_b_ticket_comments",
    "v_b_ticket_activity",
    "v_b_ticket_status_history",
    "v_b_ticket_assignees",
    "v_b_ticket_watchers",
    "v_b_ticket_tag_links",
    "v_b_ticket_satisfaction",
    "v_b_ticket_resolution_validations",
  ]) {
    await del(table, `DELETE FROM ${table} WHERE ticket_id = ANY($1::uuid[])`, [tIds]);
  }
  if (full) {
    await del("v_b_tickets", `DELETE FROM v_b_tickets WHERE id = ANY($1::uuid[])`, [tIds]);
  }
  // Ticket 82 : commentaire de résolution et validation client en attente.
  await del(
    "v_b_ticket_resolution_validations",
    `DELETE FROM v_b_ticket_resolution_validations WHERE id = $1`,
    [T82_VALIDATION_ID],
  );
  await del("v_b_ticket_comments", `DELETE FROM v_b_ticket_comments WHERE id = $1`, [
    T82_COMMENT_ID,
  ]);

  // Matériel créé par ce script (VM Azure, sauvegardes HYCU, nom de domaine).
  const own = OWN_EQUIPMENT_IDS();
  for (const table of ["v_b_clients_m_servers", "v_b_clients_m_save", "v_b_clients_m_ndd"]) {
    await del(table, `DELETE FROM ${table} WHERE id = ANY($1::uuid[])`, [own]);
  }

  if (full) {
    const state = await readState(client);
    if (state) {
      for (const [key, prev] of Object.entries(state.settings || {})) {
        await client.query(`DELETE FROM v_b_settings WHERE key = $1`, [key]);
        if (prev) {
          await client.query(
            `INSERT INTO v_b_settings (key, value, label, section, value_encrypted, value_iv, value_auth_tag)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              key,
              prev.value,
              prev.label,
              prev.section,
              prev.value_encrypted,
              prev.value_iv,
              prev.value_auth_tag,
            ],
          );
        }
        counts.settingsRestored = (counts.settingsRestored || 0) + 1;
      }
      for (const [id, modules] of Object.entries(state.clientModules || {})) {
        await client.query(`UPDATE v_b_clients SET modules = $2::jsonb WHERE id = $1`, [
          Number(id),
          modules == null ? null : json(modules),
        ]);
        counts.clientModulesRestored = (counts.clientModulesRestored || 0) + 1;
      }
      await client.query(`DELETE FROM v_b_settings WHERE key = $1`, [STATE_KEY]);
    }
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Réglages : instantané avant modification, puis valeurs de vitrine
// ---------------------------------------------------------------------------
async function applySettings(client, ctx) {
  let state = await readState(client);
  if (!state) {
    state = { createdAt: NOW.toISOString(), settings: {}, clientModules: {} };
    for (const s of MANAGED_SETTINGS) {
      const prev = (
        await client.query(
          `SELECT value, label, section, value_encrypted, value_iv, value_auth_tag
             FROM v_b_settings WHERE key = $1`,
          [s.key],
        )
      ).rows[0];
      state.settings[s.key] = prev || null;
    }
    for (const number of O365_CLIENT_NUMBERS) {
      const c = ctx.byNumber.get(number);
      if (!c) continue;
      const prev = (await client.query(`SELECT modules FROM v_b_clients WHERE id = $1`, [c.id]))
        .rows[0];
      state.clientModules[c.id] = prev?.modules ?? null;
    }
    await client.query(
      `INSERT INTO v_b_settings (key, value, label, section) VALUES ($1, $2, $3, 'demo')`,
      [
        STATE_KEY,
        json(state),
        "Vitrine (seed-demo-showcase-local) : valeurs à restaurer par --purge",
      ],
    );
  }
  for (const s of MANAGED_SETTINGS) {
    const upd = await client.query(
      `UPDATE v_b_settings SET value = $2, value_encrypted = NULL, value_iv = NULL, value_auth_tag = NULL
        WHERE key = $1`,
      [s.key, s.value],
    );
    if (!upd.rowCount) {
      await client.query(
        `INSERT INTO v_b_settings (key, value, label, section) VALUES ($1, $2, $3, $4)`,
        [s.key, s.value, s.label, s.section],
      );
    }
  }
  for (const number of O365_CLIENT_NUMBERS) {
    const c = ctx.byNumber.get(number);
    if (!c) continue;
    await client.query(
      `UPDATE v_b_clients
          SET modules = COALESCE(modules, '{}'::jsonb) || '{"Office365": true}'::jsonb
        WHERE id = $1`,
      [c.id],
    );
  }
  return state;
}

// ---------------------------------------------------------------------------
// Matériel ajouté pour la vitrine (VM Azure, sauvegardes HYCU, domaine OVH)
// ---------------------------------------------------------------------------
async function seedOwnEquipment(client, ctx) {
  const garnier = ctx.byNumber.get("DEMO-04");
  const lefevre = ctx.byNumber.get("DEMO-02");
  const nuances = ctx.byNumber.get("DEMO-05");
  const created = {};
  if (garnier) {
    const id = uid("server:GAR-TMS-AZ01");
    await client.query(
      `INSERT INTO v_b_clients_m_servers (id, client_id, item_key, name, data, is_active, created_at, updated_at)
       VALUES ($1, $2, 'gar-tms-az01-azure', 'GAR-TMS-AZ01', $3::jsonb, TRUE, $4, NOW())`,
      [
        id,
        garnier.id,
        json({
          ip: "10.40.1.4",
          nom: "GAR-TMS-AZ01",
          role: ["Application", "Gestion des transports (TMS)"],
          site: "",
          type: "virtuel",
          vlan: "",
          modeHA: false,
          memoire: "16 Go",
          systeme: "Windows Server 2022 Datacenter",
          location: "Azure France Central",
          hypervisor: "Microsoft Azure",
          processeur: "4 vCPU (Standard_D4s_v5)",
          emplacement: "Azure France Central",
          numeroSerie: "",
          purchaseDate: "",
          hostServerName: "",
          expirationGarantie: "",
          remoteAccessSolution: "rdp",
          demoSeed: SEED,
        }),
        ago(140 * DAY),
      ],
    );
    created.azureVm = { id, name: "GAR-TMS-AZ01", clientId: Number(garnier.id) };
  }
  if (lefevre) {
    const instanceId = uid("hycu:instance-id");
    await client.query(
      `INSERT INTO v_b_clients_m_save (id, client_id, item_key, name, data, is_active, created_at, updated_at)
       VALUES ($1, $2, 'instance', 'HYCU Instance', $3::jsonb, TRUE, $4, NOW())`,
      [
        uid("save:hycu:instance"),
        lefevre.id,
        json({
          type: "instance",
          instanceId,
          logiciel: "HYCU",
          server: "HYCU R-Cloud (SaaS)",
          version: "5.2",
          expiration: "2027-09-30",
          demoSeed: SEED,
        }),
        ago(200 * DAY),
      ],
    );
    const jobs = [
      {
        key: "exchange",
        nom: "M365 — Exchange Online",
        horaire: "21:00",
        status: "FAILED",
        last: ago(33 * HOUR),
      },
      {
        key: "onedrive",
        nom: "M365 — OneDrive et SharePoint",
        horaire: "23:00",
        status: "OK",
        last: ago(61 * HOUR),
      },
    ];
    created.hycuJobs = [];
    for (const job of jobs) {
      const id = uid(`save:hycu:job:${job.key}`);
      const jobUuid = uid(`hycu:job-uuid:${job.key}`);
      await client.query(
        `INSERT INTO v_b_clients_m_save
           (id, client_id, item_key, name, data, is_active, created_at, updated_at,
            last_backup_start, last_backup_date, last_backup_duration, hycu_job_uuid, hycu_job_name)
         VALUES ($1, $2, $3, $4, $5::jsonb, TRUE, $6, NOW(), $7, $8, $9, $10, $11)`,
        [
          id,
          lefevre.id,
          `job-${instanceId}`,
          `HYCU - ${job.nom}`,
          json({
            nom: job.nom,
            type: "job",
            actif: true,
            horaire: job.horaire,
            retention: "1 an",
            instanceId,
            regularite: "Quotidienne",
            serveurLie: [],
            typeBackup: "Incrémentale",
            destination: "HYCU R-Cloud (Azure France Central)",
            stockageLie: "",
            hycu_job_uuid: jobUuid,
            demoSeed: SEED,
          }),
          ago(200 * DAY),
          new Date(job.last.getTime() - 27 * MIN),
          job.last,
          "00:27:12",
          jobUuid,
          job.nom,
        ],
      );
      created.hycuJobs.push({ ...job, id, jobUuid, name: `HYCU - ${job.nom}` });
    }
  }
  if (nuances) {
    const id = uid("ndd:nuances-architecture.com");
    const expiration = new Date(NOW.getTime() + 12 * DAY).toISOString().slice(0, 10);
    await client.query(
      `INSERT INTO v_b_clients_m_ndd (id, client_id, item_key, name, data, is_active, created_at, updated_at)
       VALUES ($1, $2, 'nuances-architecture-com', 'nuances-architecture.com', $3::jsonb, TRUE, $4, NOW())`,
      [
        id,
        nuances.id,
        json({
          nom: "nuances-architecture.com",
          name: "nuances-architecture.com",
          domain: "nuances-architecture.com",
          domaine: "nuances-architecture.com",
          isManual: true,
          autoRenew: false,
          registrar: "OVH",
          expiration,
          hasDnsZone: true,
          providerId: "manual",
          nameServers: ["dns110.ovh.net", "ns110.ovh.net"],
          renewalMode: "manual",
          auto_renewal: false,
          expirationDate: expiration,
          demoSeed: SEED,
        }),
        ago(300 * DAY),
      ],
    );
    created.ndd = { id, domain: "nuances-architecture.com", expiration };
  }
  return created;
}

// ---------------------------------------------------------------------------
// Relevés Checkmk (statut des équipements, fraîcheur des alertes, carte d'impact)
// ---------------------------------------------------------------------------
const OK_SERVICES = {
  servers: ["Check_MK", "CPU load", "Memory", "Filesystem C:/", "Uptime", "NTP Time"],
  hypervisor: ["Check_MK", "CPU load", "Memory", "Filesystem /", "Proxmox VE Node Info"],
  firewall: ["PING", "CPU utilization", "Interface wan1", "Fortinet Sessions"],
  switch: ["PING", "CPU utilization", "Interface 1", "Interface 48", "Uptime"],
  wifi: ["PING", "Uptime", "Clients Wi-Fi"],
  stockage: ["PING", "Filesystem /volume1", "SMART Disk 1", "SMART Disk 2", "RAID"],
  alimentation: ["Battery capacity", "Output load", "Battery runtime"],
  toip: ["PING", "SIP Trunk"],
  internet: ["PING"],
};
const OK_OUTPUT = {
  Check_MK: "[agent] Version: 2.3.0p18, OS: windows, execution time 2.1 sec",
  "CPU load": "15 min load: 1.42, 15 min load per core: 0.18 (8 cores)",
  "CPU utilization": "Total CPU: 12.4%",
  Memory: "RAM: 48.2% - 7.71 GiB of 16.00 GiB",
  "Filesystem C:/": "Used: 54.1% - 64.9 GiB of 120 GiB",
  "Filesystem /": "Used: 23.4% - 21.9 GiB of 93.9 GiB",
  "Filesystem /volume1": "Used: 61.7% - 9.87 TiB of 16.0 TiB",
  Uptime: "Up since 2026-11-28 06:12:40, uptime: 18 d 3 h",
  "NTP Time": "Offset: 0.4 ms, stratum 3",
  PING: "OK - rta 0.6 ms, lost 0%",
  "Interface wan1": "[wan1] (up), speed 1 GBit/s, in: 38.2 MB/s, out: 6.1 MB/s",
  "Interface 1": "[1] (up), speed 1 GBit/s",
  "Interface 48": "[48] (up), speed 10 GBit/s (uplink)",
  "Fortinet Sessions": "Sessions: 1 842",
  "Clients Wi-Fi": "Clients connectés : 14",
  "SMART Disk 1": "Powered on: 14 210 h, reallocated sectors: 0, temperature: 36 °C",
  "SMART Disk 2": "Powered on: 14 208 h, reallocated sectors: 0, temperature: 37 °C",
  RAID: "RAID 5 (4 disques) : sain",
  "Proxmox VE Node Info": "Status: online, version 8.2.7, 3 VMs running",
  "Battery capacity": "Battery capacity: 100%, time remaining: 42 min",
  "Output load": "Output load: 31%",
  "Battery runtime": "Runtime: 42 min",
  "SIP Trunk": "Trunk SIP enregistré, 10/10 canaux disponibles",
};

function mkService(title, state, output, sinceMs) {
  const lastChange = Math.floor((NOW.getTime() - sinceMs) / 1000);
  return {
    title,
    description: title,
    state,
    plugin_output: output,
    last_state_change: lastChange,
    extensions: { description: title, state, plugin_output: output, last_state_change: lastChange },
  };
}

// ---------------------------------------------------------------------------
// File de supervision
// ---------------------------------------------------------------------------
async function insertAlert(client, ctx, item, opts = {}) {
  const raisedAt = opts.raisedAt || NOW;
  const c = ctx.clients.find((x) => Number(x.id) === Number(item.clientId));
  const meta = {
    ...item.meta,
    clientName: item.meta?.clientName || c?.name || null,
    ...(opts.metaExtra || {}),
    demoSeed: SEED,
  };
  // Outils tiers : synchro « lente », pas de périmé avant 24 h (la vitrine reste fraîche).
  if (/^(pve|virt|bd|hycu|unifi):/.test(item.queueItemId) && !meta.staleAfterMinutes) {
    meta.staleAfterMinutes = 1440;
  }
  const { rows } = await client.query(
    `INSERT INTO v_b_supervision_alerts
       (queue_item_id, domain, severity, client_id, equipment_id, ref_key, title, subtitle, label,
        status, meta, last_seen_at, created_at, updated_at, occurrences)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'open', $10::jsonb, NOW(), $11, NOW(), $12)
     RETURNING id`,
    [
      item.queueItemId,
      item.domain || "devices",
      item.severity,
      item.clientId,
      item.equipmentId ? String(item.equipmentId) : null,
      item.refKey || null,
      String(item.title || "").slice(0, 255),
      item.subtitle || null,
      String(item.label || item.title || "").slice(0, 255),
      json(meta),
      raisedAt,
      opts.occurrences || 1,
    ],
  );
  const alertId = rows[0].id;
  const occurrences = opts.occurrences || 1;
  // Historique : première ouverture, puis rechutes éventuelles.
  const firstOpen = new Date(raisedAt.getTime() - (occurrences - 1) * 5 * HOUR);
  await client.query(
    `INSERT INTO v_b_supervision_alert_events (alert_id, action, old_status, new_status, meta, created_at)
     VALUES ($1, 'opened', NULL, 'open', $2::jsonb, $3)`,
    [alertId, json({ source: "seen", demoSeed: SEED }), firstOpen],
  );
  for (let i = 1; i < occurrences; i++) {
    const back = new Date(firstOpen.getTime() + i * 5 * HOUR);
    await client.query(
      `INSERT INTO v_b_supervision_alert_events (alert_id, action, old_status, new_status, note, meta, created_at)
       VALUES ($1, 'resolved', 'open', 'closed', 'Auto-resolved (recovered)', $2::jsonb, $3),
              ($1, 'reopened', 'closed', 'open', NULL, $4::jsonb, $5)`,
      [
        alertId,
        json({ source: "auto_resolve", reason: "recovered" }),
        new Date(back.getTime() - 3 * HOUR),
        json({ source: "seen" }),
        back,
      ],
    );
  }
  // The builders of integration alerts give their own `id` (queue key): the row id must win.
  return { ...item, id: alertId, raisedAt, meta };
}

/** « Je prends » : intervention ouverte au nom du technicien, alertes rattachées. */
async function takeAlerts(
  client,
  alerts,
  techUser,
  { at, note = null, minutes = null, journal = [] },
) {
  const first = alerts[0];
  const host = String(first.meta?.equipmentName || first.meta?.hostName || "").trim();
  const title =
    host && !first.title.toLowerCase().includes(host.toLowerCase())
      ? `${first.title} - ${host}`
      : first.title;
  const { rows } = await client.query(
    `INSERT INTO v_b_supervision_interventions
       (client_id, equipment_id, title, status, assignee_user_id, created_by, meta, created_at, updated_at)
     VALUES ($1, $2, $3, 'open', $4, $4, $5::jsonb, $6, $6)
     RETURNING id`,
    [
      first.clientId,
      first.equipmentId || null,
      title.slice(0, 255),
      techUser.id,
      json({ demoSeed: SEED }),
      at,
    ],
  );
  const interventionId = rows[0].id;
  for (const [i, alert] of alerts.entries()) {
    const when = new Date(Math.max(at.getTime(), alert.raisedAt.getTime() + 2 * MIN));
    await client.query(
      `UPDATE v_b_supervision_alerts
          SET status = 'acked', intervention_id = $2, acked_at = $3, acked_by = $4
        WHERE id = $1`,
      [alert.id, interventionId, when, techUser.id],
    );
    await client.query(
      `INSERT INTO v_b_supervision_alert_events (alert_id, action, actor_user_id, old_status, new_status, meta, created_at)
       VALUES ($1, 'acked', $2, 'open', 'acked', $3::jsonb, $4)`,
      [alert.id, techUser.id, json({ demoSeed: SEED }), when],
    );
    const label = alert.title.includes(host) || !host ? alert.title : `${alert.title} - ${host}`;
    await client.query(
      `INSERT INTO v_b_supervision_intervention_entries (intervention_id, kind, body, author_user_id, meta, created_at)
       VALUES ($1, 'system', $2, $3, $4::jsonb, $5)`,
      [
        interventionId,
        i === 0 ? `Prise en charge : ${label}` : `Alerte rattachée : ${label}`,
        techUser.id,
        json({ alertId: alert.id, demoSeed: SEED }),
        when,
      ],
    );
  }
  if (note) {
    await client.query(
      `INSERT INTO v_b_supervision_intervention_entries (intervention_id, kind, body, minutes, author_user_id, meta, created_at)
       VALUES ($1, 'note', $2, $3, $4, $5::jsonb, $6)`,
      [
        interventionId,
        note,
        minutes,
        techUser.id,
        json({ demoSeed: SEED }),
        new Date(at.getTime() + 9 * MIN),
      ],
    );
  }
  // Journal de suivi : [type (note | action), texte, minutes passées, date]
  for (const [kind, body, mins, when] of journal) {
    await client.query(
      `INSERT INTO v_b_supervision_intervention_entries (intervention_id, kind, body, minutes, author_user_id, meta, created_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [interventionId, kind, body, mins, techUser.id, json({ demoSeed: SEED }), when],
    );
  }
  await client.query(
    `UPDATE v_b_supervision_interventions
        SET updated_at = GREATEST(created_at, COALESCE((SELECT MAX(created_at) FROM v_b_supervision_intervention_entries WHERE intervention_id = $1), created_at))
      WHERE id = $1`,
    [interventionId],
  );
  return interventionId;
}

async function ackAlert(client, alert, techUser, at, note = null) {
  await client.query(
    `UPDATE v_b_supervision_alerts SET status = 'acked', acked_at = $2, acked_by = $3, note = $4 WHERE id = $1`,
    [alert.id, at, techUser.id, note],
  );
  await client.query(
    `INSERT INTO v_b_supervision_alert_events (alert_id, action, actor_user_id, old_status, new_status, note, meta, created_at)
     VALUES ($1, 'ack', $2, 'open', 'acked', $3, $4::jsonb, $5)`,
    [alert.id, techUser.id, note, json({ demoSeed: SEED }), at],
  );
}

async function linkAlert(client, alert, ticketId, techUser, at) {
  await client.query(
    `UPDATE v_b_supervision_alerts
        SET status = 'linked', linked_ticket_id = $2, linked_ticket_kind = 'support',
            acked_at = $3, acked_by = $4
      WHERE id = $1`,
    [alert.id, ticketId, at, techUser.id],
  );
  await client.query(
    `INSERT INTO v_b_supervision_alert_events (alert_id, action, actor_user_id, old_status, new_status, meta, created_at)
     VALUES ($1, 'link', $2, 'open', 'linked', $3::jsonb, $4)`,
    [alert.id, techUser.id, json({ linkedTicketId: ticketId, demoSeed: SEED }), at],
  );
}

/** Alerte Checkmk au format de supervisionAlertReconcile.js (buildDesiredAlertItem). */
function mkAlertItem(
  ctx,
  equipment,
  { serviceName, severity, output, hostDown = false, raisedAt },
) {
  const c = ctx.byNumber.get(equipment.clientNumber);
  const hostName = equipment.name;
  const serviceKey = hostDown ? "__host_down__" : serviceName;
  const criterionKey = severity === "critical" ? "monitor_critical" : "monitor_warning";
  const title = formatMonitorIssueLabel(severity === "critical" ? "Critical" : "Warning", {
    primaryService: serviceName,
    serviceName,
    failingServices: [serviceName],
    hostName,
    pluginOutput: output,
    alertAt: iso(raisedAt),
  });
  const queueItemId = `mk:${slugPart(c.id, 40)}:${slugPart(equipment.id, 40)}:${slugPart(serviceKey, 120)}`;
  return {
    queueItemId,
    domain: "devices",
    severity,
    clientId: Number(c.id),
    equipmentId: equipment.id,
    title,
    label: title,
    subtitle: equipment.name,
    meta: {
      criterionKey,
      family: equipment.family,
      hostName,
      serviceName,
      serviceKey,
      fingerprint: `${criterionKey}|${severity}|${serviceKey}`,
      checkmkAlertAt: iso(raisedAt),
      pluginOutput: output,
      clientName: c.name,
      equipmentName: equipment.name,
      source: "monitoring_reconcile",
      lastSyncedAt: NOW.toISOString(),
    },
  };
}

/** Alerte Proxmox VE / Azure au format de proxmox/sync.js et virt/shared.js. */
function hostedAlertItem(
  ctx,
  equipment,
  { prefix, sourceId, source, key, severity, service, output },
) {
  const c = ctx.byNumber.get(equipment.clientNumber);
  const label = severity === "critical" ? "Critical" : "Warning";
  const queueItemId = `${prefix}:${sourceId}:${equipment.id}:${slugPart(key, 100)}`;
  const title = `${label} - ${service}`;
  return {
    queueItemId,
    domain: "devices",
    severity,
    clientId: Number(c.id),
    equipmentId: equipment.id,
    title,
    label: title,
    subtitle: equipment.name,
    meta: {
      criterionKey: severity === "critical" ? "monitor_critical" : "monitor_warning",
      family: "servers",
      serviceName: service,
      serviceKey: key,
      fingerprint: `${severity}|${key}`,
      pluginOutput: output,
      clientName: c.name,
      equipmentName: equipment.name,
      source,
      ...(prefix === "pve" ? { proxmoxClusterId: sourceId } : { virtConnectionId: sourceId }),
    },
  };
}

/** Alerte de l'agent RMM Veritas (domaine « rmm », préfixe « rmm- »). */
function rmmAlertItem(ctx, computer, { kind, criterionKey, severity, title, output }) {
  const c = ctx.byNumber.get(computer.clientNumber);
  return {
    queueItemId: `rmm-${computer.id}-${kind}`,
    domain: "rmm",
    severity,
    clientId: Number(c.id),
    equipmentId: computer.id,
    refKey: computer.id,
    title,
    label: title,
    subtitle: computer.name,
    meta: {
      tone: severity === "critical" ? "bad" : "warn",
      family: "ordinateurs",
      criterionKey,
      pluginOutput: output,
      clientName: c.name,
      equipmentName: computer.name,
      source: "rmm_agent",
      ticketSubject: `${title} — ${computer.name}`,
    },
  };
}

async function seedSupervision(client, ctx, own) {
  const { eq, techs } = ctx;
  const out = { alerts: [], interventions: 0, monitoring: 0 };
  const add = async (item, opts) => {
    if (!item) return null;
    const row = await insertAlert(client, ctx, item, opts);
    out.alerts.push(row);
    return row;
  };
  const tickets = new Map(
    (
      await client.query(
        `SELECT t.ticket_number::int AS n, t.id FROM v_b_tickets t
           JOIN v_b_clients c ON c.id = t.client_id
          WHERE c.client_number LIKE 'DEMO-%' AND t.ticket_number IN (67, 79, 83)`,
      )
    ).rows.map((r) => [r.n, r.id]),
  );

  // --- Relevés Checkmk ----------------------------------------------------------------
  // [entreprise, équipement, services en défaut [service, état, sortie, depuis], hôte DOWN]
  const sw = (cn, n) => eq(cn, n, { optional: true });
  const failing = {
    "DEMO-08|ROU-APP-01": [
      [
        "Memory",
        2,
        "RAM: 94.6% - 15.14 GiB of 16.00 GiB (warn/crit at 80.0%/90.0% used)(!!)",
        25 * MIN,
      ],
    ],
    "DEMO-08|ROU-HV-01": [
      [
        "CPU load",
        1,
        "15 min load: 18.42 (warn/crit at 16.00/24.00)(!), 15 min load per core: 0.58 (32 cores)",
        70 * MIN,
      ],
    ],
    "DEMO-08|FW-ROU-01": [
      [
        "VPN Tunnel BE-USINE",
        2,
        "Tunnel IPsec BE-USINE : phase 2 down (pair 203.0.113.42), aucun trafic depuis 47 min(!!)",
        52 * MIN,
      ],
    ],
    "DEMO-04|GAR-FILES-01": [
      [
        "Filesystem D:/",
        2,
        "Used: 96.3% - 1.84 TiB of 1.91 TiB (warn/crit at 85.0%/95.0% used)(!!), trend: +12.4 GiB / 24 hours - time left until disk full: 5 days",
        3 * HOUR,
      ],
    ],
    "DEMO-04|SW-GAR-01": [
      [
        "Interface 24",
        1,
        "[24] (Quai 3) Operational state: down(!) (expected: up), speed 1 GBit/s",
        160 * MIN,
      ],
    ],
    "DEMO-07|BEL-SRV-01": [
      [
        "CPU utilization",
        1,
        "Total CPU: 87.4% (warn/crit at 80.0%/90.0%)(!), 3 processus sqlservr.exe",
        15 * MIN,
      ],
    ],
    "DEMO-01|NAS-MOR-01": [
      [
        "SMART Disk 3",
        1,
        "Reallocated sectors: 24(!), pending sectors: 3, temperature: 41 °C",
        2 * DAY + 3 * HOUR,
      ],
    ],
    "DEMO-03|VET-SRV-01": [
      [
        "Backup Sauvegarde VMs",
        2,
        "Last backup: Failed - VSS snapshot creation failed (0x800423F4), last success 2 days ago(!!)",
        5 * DAY + 2 * HOUR,
      ],
    ],
  };
  const monitored = [
    // Cartes d'impact : DEMO-08 et DEMO-04, infrastructure complète.
    ...[
      "SDSL Orange - Usine Saint-Étienne",
      "4G de secours - Usine Saint-Étienne",
      "SDSL Orange - Bureau d'études",
      "FW-ROU-01",
      "SW-ROU-01",
      "SW-ROU-02",
      "SW-ROU-03",
      "AP-ROU-01",
      "AP-ROU-02",
      "AP-ROU-03",
      "ROU-HV-01",
      "ROU-AD-01",
      "ROU-FILES-01",
      "ROU-APP-01",
      "NAS-ROU-01",
      "UPS-ROU-BAIE",
    ].map((n) => ["DEMO-08", n]),
    ...[
      "Fibre Orange - Plateforme Lomme",
      "4G de secours - Plateforme Lomme",
      "Fibre Orange - Entrepôt Arras",
      "FW-GAR-01",
      "SW-GAR-01",
      "SW-GAR-02",
      "SW-GAR-03",
      "GAR-HV-01",
      "GAR-AD-01",
      "GAR-FILES-01",
      "NAS-GAR-01",
      "UPS-GAR-BAIE",
      "IPBX-GAR",
    ].map((n) => ["DEMO-04", n]),
    // Autres équipements portant une alerte Checkmk ou Proxmox.
    ["DEMO-02", "LEF-HV-01"],
    ["DEMO-02", "LEF-AD-01"],
    ["DEMO-06", "MSA-HV-01"],
    ["DEMO-06", "SW-MSA-01"],
    ["DEMO-06", "SW-MSA-02"],
    ["DEMO-07", "BEL-SRV-01"],
    ["DEMO-01", "NAS-MOR-01"],
    ["DEMO-03", "VET-SRV-01"],
  ];
  const downHosts = new Set(["DEMO-06|SW-MSA-02", "DEMO-08|ROU-FILES-01"]);
  for (const [cn, name] of monitored) {
    const e = sw(cn, name);
    if (!e || (!OK_SERVICES[e.family] && e.family !== "servers")) continue;
    const isHypervisor = e.family === "servers" && /-HV-/.test(e.name);
    const base = OK_SERVICES[isHypervisor ? "hypervisor" : e.family] || OK_SERVICES.servers;
    const key = `${cn}|${name}`;
    const fails = failing[key] || [];
    const down = downHosts.has(key);
    const services = base
      .filter((s) => !fails.some(([f]) => f === s))
      .map((s) =>
        mkService(s, down ? 3 : 0, down ? "Host is down" : OK_OUTPUT[s] || "OK", 18 * DAY),
      )
      .concat(fails.map(([s, state, output, since]) => mkService(s, state, output, since)));
    const crit = fails.filter(([, st]) => st === 2).length;
    const warn = fails.filter(([, st]) => st === 1).length;
    const c = ctx.byNumber.get(cn);
    await client.query(
      `INSERT INTO v_b_equipment_checkmk_monitoring
         (id, equipment_id, client_id, equipment_family, checkmk_host_name, checkmk_site,
          monitoring_data, host_details, last_synced_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'msp', $6::jsonb, $7::jsonb, $8, $9, NOW())`,
      [
        uid(`mkmon:${cn}:${name}`),
        e.id,
        c.id,
        e.family,
        e.name,
        json({ services, demoSeed: SEED }),
        json({
          name: e.name,
          state: down ? "DOWN" : "UP",
          address: e.data?.ip || null,
          serviceStats: { ok: services.length - crit - warn, warn, crit },
        }),
        ago(4 * MIN),
        ago(120 * DAY),
      ],
    );
    out.monitoring += 1;
  }
  // Dernière synchro planifiée « réussie » : le poller attend l'intervalle (24 h) avant la
  // suivante et la pastille de synchro de la supervision est verte.
  await client.query(
    `INSERT INTO v_b_checkmk_sync_runs
       (started_at, finished_at, status, trigger_source, targets_total, synced, skipped, failed,
        alerts_created, alerts_resolved, message, details)
     VALUES ($1, $2, 'success', 'poller', $3, $3, 0, 0, $4, 2, 'Synchronisation planifiée', $5::jsonb)`,
    [
      ago(6 * MIN),
      ago(4 * MIN),
      out.monitoring,
      Object.keys(failing).length,
      json({ demoSeed: SEED }),
    ],
  );

  // --- Checkmk ------------------------------------------------------------------------
  const mk = async (cn, name, serviceName, severity, output, raisedMs, opts = {}) => {
    const e = eq(cn, name, { optional: true });
    if (!e) return null;
    const raisedAt = ago(raisedMs);
    return add(
      mkAlertItem(ctx, e, { serviceName, severity, output, raisedAt, hostDown: opts.hostDown }),
      {
        raisedAt,
        occurrences: opts.occurrences,
        metaExtra: { channel: opts.channel || "sync" },
      },
    );
  };
  const fail = (key) => failing[key][0];
  const [, , memOut] = fail("DEMO-08|ROU-APP-01");
  await mk("DEMO-08", "ROU-APP-01", "Memory", "critical", memOut, 25 * MIN, { channel: "webhook" });
  await mk("DEMO-08", "ROU-HV-01", "CPU load", "warning", fail("DEMO-08|ROU-HV-01")[2], 70 * MIN);
  const vpn = await mk(
    "DEMO-08",
    "FW-ROU-01",
    "VPN Tunnel BE-USINE",
    "critical",
    fail("DEMO-08|FW-ROU-01")[2],
    52 * MIN,
    { channel: "webhook" },
  );
  // Panne du serveur de fichiers de DEMO-08 (carte d'impact : partages CAO et plans).
  const rouFiles = eq("DEMO-08", "ROU-FILES-01", { optional: true });
  const filesDown = await mk(
    "DEMO-08",
    "ROU-FILES-01",
    "Host DOWN",
    "critical",
    `CRIT - ${rouFiles?.data?.ip || "192.168.117.12"}: rta nan, lost 100%`,
    22 * MIN,
    { hostDown: true, channel: "webhook" },
  );
  const garFs = await mk(
    "DEMO-04",
    "GAR-FILES-01",
    "Filesystem D:/",
    "critical",
    fail("DEMO-04|GAR-FILES-01")[2],
    3 * HOUR,
    { occurrences: 2 },
  );
  await mk(
    "DEMO-04",
    "SW-GAR-01",
    "Interface 24",
    "warning",
    fail("DEMO-04|SW-GAR-01")[2],
    160 * MIN,
  );
  const msaSw = eq("DEMO-06", "SW-MSA-02", { optional: true });
  await mk(
    "DEMO-06",
    "SW-MSA-02",
    "Host DOWN",
    "critical",
    `CRIT - ${msaSw?.data?.ip || "192.168.15.3"}: rta nan, lost 100%`,
    40 * MIN,
    { hostDown: true, occurrences: 3, channel: "webhook" },
  );
  const belCpu = await mk(
    "DEMO-07",
    "BEL-SRV-01",
    "CPU utilization",
    "warning",
    fail("DEMO-07|BEL-SRV-01")[2],
    15 * MIN,
  );
  await mk(
    "DEMO-01",
    "NAS-MOR-01",
    "SMART Disk 3",
    "warning",
    fail("DEMO-01|NAS-MOR-01")[2],
    2 * DAY + 3 * HOUR,
  );
  const vetBackup = await mk(
    "DEMO-03",
    "VET-SRV-01",
    "Backup Sauvegarde VMs",
    "critical",
    fail("DEMO-03|VET-SRV-01")[2],
    5 * DAY + 2 * HOUR,
  );

  // --- Proxmox VE ---------------------------------------------------------------------
  const CLUSTER = { "DEMO-08": 9408, "DEMO-04": 9404, "DEMO-02": 9402, "DEMO-06": 9406 };
  const pve = async (cn, name, key, severity, service, output, raisedMs) => {
    const e = eq(cn, name, { optional: true });
    if (!e) return null;
    return add(
      hostedAlertItem(ctx, e, {
        prefix: "pve",
        sourceId: CLUSTER[cn],
        source: "proxmox",
        key,
        severity,
        service,
        output,
      }),
      { raisedAt: ago(raisedMs) },
    );
  };
  await pve(
    "DEMO-08",
    "ROU-HV-01",
    "storage-local-lvm-warning",
    "warning",
    "Storage local-lvm",
    "84% used (warn/crit at 80%/90%)",
    4 * HOUR,
  );
  const garBackup = await pve(
    "DEMO-04",
    "GAR-FILES-01",
    "backup-failed",
    "critical",
    "Proxmox backup",
    "vzdump « Nuit-VMs » en échec pour la VM 102 (GAR-FILES-01) : ERROR: backup write data failed - No space left on device",
    7 * HOUR,
  );
  await pve(
    "DEMO-02",
    "LEF-AD-01",
    "backup-stale",
    "warning",
    "Proxmox backup",
    "Dernière sauvegarde réussie il y a 52 h (seuil 36 h)",
    4 * HOUR + 20 * MIN,
  );
  await pve(
    "DEMO-06",
    "MSA-HV-01",
    "storage-nas-backup-critical",
    "critical",
    "Storage nas-backup",
    "93% used (warn/crit at 80%/90%)",
    26 * HOUR,
  );

  // --- Azure (connexion de virtualisation) --------------------------------------------
  if (own.azureVm) {
    const vm = { ...own.azureVm, family: "servers", clientNumber: "DEMO-04" };
    await add(
      hostedAlertItem(ctx, vm, {
        prefix: "virt",
        sourceId: 9504,
        source: "azure",
        key: "backup-failed",
        severity: "critical",
        service: "Azure Backup",
        output:
          "Coffre rsv-garnier-frc : dernière sauvegarde de GAR-TMS-AZ01 en échec (UserErrorGuestAgentStatusUnavailable)",
      }),
      { raisedAt: ago(10 * HOUR) },
    );
    await add(
      hostedAlertItem(ctx, vm, {
        prefix: "virt",
        sourceId: 9504,
        source: "azure",
        key: "health-warning",
        severity: "warning",
        service: "Azure VM",
        output:
          "Resource Health : Dégradé - maintenance de l'hôte planifiée par Azure le 18/12 à 02:00",
      }),
      { raisedAt: ago(3 * HOUR) },
    );
  }

  // --- Bitdefender GravityZone --------------------------------------------------------
  const bd = (cn, args) => {
    const c = ctx.byNumber.get(cn);
    return buildBitdefenderAlerts({
      clientId: Number(c.id),
      clientName: c.name,
      companyId: hexId(`gz-company:${cn}`),
      companyName: c.name,
      ...args,
    });
  };
  const endpoint = (cn, name, extra) => ({
    id: hexId(`gz-endpoint:${cn}:${name}`),
    name,
    checked: true,
    ...extra,
  });
  const [bdMalware] = bd("DEMO-08", {
    endpoints: [endpoint("DEMO-08", "ROU-BE-01", { malwareDetected: true })],
  });
  const bdMalwareRow = await add(bdMalware, { raisedAt: ago(6 * DAY + 5 * HOUR) });
  const [bdInfected] = bd("DEMO-06", {
    endpoints: [endpoint("DEMO-06", "MSA-ACCUEIL-01", { infected: true })],
  });
  const bdInfectedRow = await add(bdInfected, { raisedAt: ago(3 * HOUR + 10 * MIN) });
  const [bdLicense] = bd("DEMO-03", {
    license: {
      expirationDate: new Date(NOW.getTime() + 19 * DAY).toISOString(),
      totalSlots: 35,
      usedSlots: 31,
    },
  });
  await add(bdLicense, { raisedAt: ago(26 * HOUR) });
  const [bdSig] = bd("DEMO-01", {
    endpoints: [endpoint("DEMO-01", "MOR-COMPTA-01", { signatureOutdated: true })],
  });
  await add(bdSig, { raisedAt: ago(2 * DAY + 6 * HOUR) });

  // --- HYCU ---------------------------------------------------------------------------
  if (own.hycuJobs?.length) {
    const c = ctx.byNumber.get("DEMO-02");
    const jobsByUuid = new Map(
      own.hycuJobs.map((j) => [
        j.jobUuid.toLowerCase(),
        { uuid: j.jobUuid, name: j.nom, status: j.status, lastBackupAt: j.last.toISOString() },
      ]),
    );
    const hycuAlerts = buildHycuAlerts({
      clientId: Number(c.id),
      clientName: c.name,
      saves: own.hycuJobs.map((j) => ({ id: j.id, name: j.name, jobUuid: j.jobUuid })),
      jobsByUuid,
    });
    for (const alert of hycuAlerts) {
      await add(alert, {
        raisedAt: ago(alert.meta.serviceKey === "job-status" ? 9 * HOUR : 13 * HOUR),
      });
    }
  }

  // --- UniFi --------------------------------------------------------------------------
  const unifi = async (cn, names, { console: hostName, site, raised }) => {
    const c = ctx.byNumber.get(cn);
    const byMac = new Map();
    const devices = [];
    for (const name of names) {
      const e = eq(cn, name, { optional: true });
      if (!e) continue;
      const mac = String(e.data?.adresseMac || e.data?.mac || "").toLowerCase();
      byMac.set(mac.replace(/[^0-9a-f]/g, ""), { id: e.id, name: e.name, family: e.family });
      devices.push({
        id: hexId(`unifi-device:${cn}:${name}`),
        mac,
        name,
        model: e.data?.modele || null,
        ip: e.data?.ip || null,
        status: "offline",
        hostId: hexId(`unifi-host:${cn}`),
        category: e.family === "switch" ? "switching" : "wifi",
      });
    }
    const alerts = buildUnifiAlerts({
      clientId: Number(c.id),
      clientName: c.name,
      devices,
      equipmentIndex: { byUnifiId: new Map(), byMac },
      scope: "site",
      hostName,
      siteName: site,
    });
    for (const [i, alert] of alerts.entries()) await add(alert, { raisedAt: ago(raised[i]) });
  };
  await unifi("DEMO-08", ["AP-ROU-02"], {
    console: "UCK-ROUX",
    site: "Bureau d'études",
    raised: [35 * MIN],
  });
  await unifi("DEMO-07", ["SW-BEL-02", "AP-2E"], {
    console: "UDM-BELVEDERE",
    site: "Hôtel",
    raised: [26 * MIN, 24 * MIN],
  });

  // --- Mailinblack --------------------------------------------------------------------
  {
    const c = ctx.byNumber.get("DEMO-04");
    const row = [...ctx.equipment.values()].find(
      (e) => e.clientNumber === "DEMO-04" && e.family === "antispam" && /mailinblack/i.test(e.name),
    );
    const [mib] = buildMailinblackAlerts({
      clientId: Number(c.id),
      clientName: c.name,
      rowId: row?.id || null,
      customerId: "MB-204871",
      customer: {
        name: "garnier-logistique.com",
        status: "suspended",
        expiration: row?.data?.expiration || null,
      },
    });
    await add(mib, { raisedAt: ago(5 * HOUR) });
  }

  // --- OVHcloud -----------------------------------------------------------------------
  if (own.ndd) {
    const c = ctx.byNumber.get("DEMO-05");
    const [ovh] = buildOvhDomainAlerts({
      clientId: Number(c.id),
      clientName: c.name,
      rowId: own.ndd.id,
      details: {
        domain: own.ndd.domain,
        expiration: own.ndd.expiration,
        autoRenew: false,
        renewalMode: "manual",
        serviceStatus: "ok",
      },
    });
    await add(ovh, { raisedAt: ago(2 * DAY + 1 * HOUR) });
  }

  // --- Agent RMM Veritas --------------------------------------------------------------
  const rmm = async (cn, name, spec, raisedMs) => {
    const e = eq(cn, name, { optional: true });
    if (!e) return null;
    return add(rmmAlertItem(ctx, e, spec), { raisedAt: ago(raisedMs) });
  };
  await rmm(
    "DEMO-08",
    "ROU-QUAI-01",
    {
      kind: "offline",
      criterionKey: "agent_offline",
      severity: "warning",
      title: "Agent hors ligne depuis 3 jours",
      output: "Dernier contact de l'agent il y a 3 j 2 h (seuil 48 h)",
    },
    26 * HOUR,
  );
  await rmm(
    "DEMO-04",
    "GAR-COMPTA-01",
    {
      kind: "disk",
      criterionKey: "disk_critical",
      severity: "critical",
      title: "Disque C: plein à 97 %",
      output: "C: 228,1 Go utilisés sur 235,4 Go (seuil critique 95 %)",
    },
    50 * MIN,
  );
  await rmm(
    "DEMO-03",
    "VET-RH-01",
    {
      kind: "updates",
      criterionKey: "updates_pending",
      severity: "warning",
      title: "14 mises à jour Windows en attente",
      output: "Dont 3 mises à jour de sécurité ; dernier redémarrage il y a 23 jours",
    },
    3 * DAY,
  );

  // --- Prises en charge, accusés de réception, tickets liés ---------------------------
  if (filesDown) {
    await takeAlerts(client, [filesDown], techs.alexandre, {
      at: ago(19 * MIN),
      journal: [
        [
          "note",
          "ROU-FILES-01 ne répond plus (ping, SMB, agent Checkmk). Les autres VM de ROU-HV-01 répondent : panne limitée à la VM du serveur de fichiers. Partages CAO et plans inaccessibles à l'usine et au bureau d'études.",
          5,
          ago(17 * MIN),
        ],
        [
          "action",
          "Console Proxmox : VM figée sur un écran bleu (CRITICAL_PROCESS_DIED) après la mise à jour Windows de la nuit. Redémarrage forcé de la VM.",
          10,
          ago(12 * MIN),
        ],
        [
          "note",
          "Appel à Stéphanie Mercier : production prévenue, le bureau d'études travaille en local en attendant le retour des partages.",
          5,
          ago(9 * MIN),
        ],
        [
          "action",
          "VM redémarrée, vérification du volume E: (chkdsk) en cours. Retour des partages estimé d'ici 15 minutes.",
          10,
          ago(3 * MIN),
        ],
      ],
    });
    out.interventions += 1;
  }
  if (vpn) {
    await takeAlerts(client, [vpn], techs.manon, {
      at: ago(41 * MIN),
      note: "Box SDSL du bureau d'études redémarrée à distance par l'opérateur ; j'attends la remontée du tunnel avant de rappeler M. Roux.",
      minutes: 15,
    });
    out.interventions += 1;
  }
  if (garFs && garBackup) {
    await takeAlerts(client, [garBackup, garFs], techs.nathan, {
      at: ago(2 * HOUR + 30 * MIN),
      note: "Volume D: saturé par les exports de l'ERP transport. Purge des exports de plus de 2 ans en cours, extension du disque prévue ce soir puis relance de la sauvegarde.",
      minutes: 40,
    });
    out.interventions += 1;
  }
  if (bdInfectedRow) {
    await takeAlerts(client, [bdInfectedRow], techs.lea, {
      at: ago(2 * HOUR + 45 * MIN),
      note: "Poste isolé du réseau, analyse complète en cours.",
      minutes: 20,
    });
    out.interventions += 1;
  }
  if (belCpu)
    await ackAlert(
      client,
      belCpu,
      techs.alexandre,
      ago(8 * MIN),
      "Réindexation SQL planifiée, à surveiller.",
    );
  if (vetBackup && tickets.get(67))
    await linkAlert(client, vetBackup, tickets.get(67), techs.manon, ago(5 * DAY));
  if (bdMalwareRow && tickets.get(83))
    await linkAlert(client, bdMalwareRow, tickets.get(83), techs.lea, ago(6 * DAY));

  return out;
}

// ---------------------------------------------------------------------------
// Cartes d'infrastructure et d'impact
// ---------------------------------------------------------------------------
// Nœud : équipement de démo (eq) ou nœud libre (manual) ; lien : amont → aval.
const IMPACT_MAPS = [
  {
    clientNumber: "DEMO-08",
    nodes: [
      {
        key: "grp-usine",
        manual: "group",
        label: "Usine Saint-Étienne — baie serveur",
        x: 230,
        y: -30,
        width: 720,
        height: 410,
        meta: { color: "#2563eb", description: "Local technique, bâtiment A" },
      },
      {
        key: "grp-be",
        manual: "group",
        label: "Bureau d'études (9 rue Balay)",
        x: -30,
        y: 610,
        width: 1230,
        height: 140,
        meta: { color: "#16a34a", description: "Relié à l'usine par tunnel IPsec" },
      },
      {
        key: "vendor-orange",
        manual: "vendor",
        label: "Orange Business",
        x: -300,
        y: 110,
        meta: { description: "Opérateur SDSL — support 24/7, contrat GTR 4 h" },
      },
      { key: "sdsl-usine", eq: "SDSL Orange - Usine Saint-Étienne", x: 0, y: 60 },
      { key: "4g-usine", eq: "4G de secours - Usine Saint-Étienne", x: 0, y: 160 },
      { key: "sdsl-be", eq: "SDSL Orange - Bureau d'études", x: 0, y: 650 },
      { key: "fw", eq: "FW-ROU-01", x: 260, y: 110 },
      { key: "sw-core", eq: "SW-ROU-01", x: 500, y: 110 },
      { key: "ups", eq: "UPS-ROU-BAIE", x: 260, y: 290 },
      { key: "hv", eq: "ROU-HV-01", x: 740, y: 20 },
      { key: "nas", eq: "NAS-ROU-01", x: 740, y: 190 },
      { key: "vm-ad", eq: "ROU-AD-01", x: 1010, y: -40 },
      { key: "vm-files", eq: "ROU-FILES-01", x: 1010, y: 60 },
      { key: "vm-app", eq: "ROU-APP-01", x: 1010, y: 160 },
      { key: "sw-atelier", eq: "SW-ROU-03", x: 740, y: 450 },
      { key: "ap-1", eq: "AP-ROU-01", x: 1010, y: 410 },
      { key: "ap-3", eq: "AP-ROU-03", x: 1010, y: 500 },
      {
        key: "vpn-be",
        manual: "link",
        label: "Tunnel IPsec BE ↔ Usine",
        x: 500,
        y: 650,
        meta: { description: "FortiGate 200F ↔ box SDSL du bureau d'études" },
      },
      { key: "sw-be", eq: "SW-ROU-02", x: 740, y: 650 },
      { key: "ap-2", eq: "AP-ROU-02", x: 1010, y: 650 },
      {
        key: "app-ad",
        manual: "directory",
        label: "Active Directory rou.local",
        x: 1290,
        y: -40,
        meta: { description: "Comptes, GPO, DNS interne" },
      },
      {
        key: "app-m365",
        manual: "application",
        label: "Microsoft 365",
        x: 1550,
        y: -40,
        meta: {
          description: "Exchange Online, Teams, SharePoint — 26 licences, synchro Entra Connect",
        },
      },
      {
        key: "app-files",
        manual: "application",
        label: "Partages de fichiers",
        x: 1290,
        y: 60,
        meta: { description: "Plans CAO, dossiers clients, qualité" },
      },
      {
        key: "app-erp",
        manual: "application",
        label: "ERP production (GPAO)",
        x: 1290,
        y: 160,
        meta: {
          description: "Ordres de fabrication, stocks, expéditions — SQL Server sur ROU-APP-01",
        },
      },
      {
        key: "app-compta",
        manual: "application",
        label: "Comptabilité et paie",
        x: 1290,
        y: 250,
        meta: { description: "Base SQL partagée avec l'ERP" },
      },
      {
        key: "app-voip",
        manual: "application",
        label: "Téléphonie IP (Centrex)",
        x: 1290,
        y: 340,
        meta: { description: "28 postes SIP, trunk via la SDSL de l'usine" },
      },
    ],
    edges: [
      ["vendor-orange", "sdsl-usine"],
      ["vendor-orange", "sdsl-be"],
      ["sdsl-usine", "fw", "Lien principal"],
      ["4g-usine", "fw", "Secours"],
      ["fw", "sw-core"],
      ["ups", "sw-core"],
      ["ups", "hv"],
      ["ups", "nas"],
      ["sw-core", "hv"],
      ["sw-core", "nas"],
      ["sw-core", "sw-atelier"],
      ["sw-atelier", "ap-1"],
      ["sw-atelier", "ap-3"],
      ["fw", "vpn-be"],
      ["sdsl-be", "vpn-be"],
      ["vpn-be", "sw-be"],
      ["sw-be", "ap-2"],
      ["vm-ad", "app-ad"],
      ["app-ad", "app-m365", "Entra Connect"],
      ["vm-files", "app-files"],
      ["nas", "app-files", "Sauvegarde"],
      ["vm-app", "app-erp"],
      ["vm-app", "app-compta"],
      ["fw", "app-voip", "SIP"],
    ],
  },
  {
    clientNumber: "DEMO-04",
    nodes: [
      {
        key: "grp-lomme",
        manual: "group",
        label: "Plateforme Lomme — baie serveur",
        x: 230,
        y: -20,
        width: 720,
        height: 370,
        meta: { color: "#7c3aed", description: "Bureau d'exploitation, RDC" },
      },
      { key: "fibre-lomme", eq: "Fibre Orange - Plateforme Lomme", x: 0, y: 60 },
      { key: "4g-lomme", eq: "4G de secours - Plateforme Lomme", x: 0, y: 160 },
      { key: "fibre-arras", eq: "Fibre Orange - Entrepôt Arras", x: 0, y: 470 },
      { key: "fw", eq: "FW-GAR-01", x: 260, y: 110 },
      { key: "sw-core", eq: "SW-GAR-01", x: 500, y: 110 },
      { key: "ups", eq: "UPS-GAR-BAIE", x: 260, y: 260 },
      { key: "hv", eq: "GAR-HV-01", x: 740, y: 30 },
      { key: "nas", eq: "NAS-GAR-01", x: 740, y: 200 },
      { key: "vm-ad", eq: "GAR-AD-01", x: 1010, y: -20 },
      { key: "vm-files", eq: "GAR-FILES-01", x: 1010, y: 80 },
      { key: "azure-tms", eq: "GAR-TMS-AZ01", x: 1010, y: 200 },
      { key: "ipbx", eq: "IPBX-GAR", x: 740, y: -110 },
      {
        key: "vpn-arras",
        manual: "link",
        label: "VPN Arras ↔ Lomme",
        x: 500,
        y: 470,
        meta: { description: "IPsec site à site, FortiGate 100F" },
      },
      { key: "sw-arras", eq: "SW-GAR-02", x: 740, y: 470 },
      {
        key: "app-ad",
        manual: "directory",
        label: "Active Directory garnier.local",
        x: 1290,
        y: -20,
        meta: { description: "Comptes et droits des 2 sites" },
      },
      {
        key: "app-files",
        manual: "application",
        label: "Serveur de fichiers (exploitation)",
        x: 1290,
        y: 80,
        meta: { description: "Lettres de voiture, plannings chauffeurs" },
      },
      {
        key: "app-tms",
        manual: "application",
        label: "TMS — gestion des transports",
        x: 1290,
        y: 200,
        meta: { description: "Hébergé sur Azure France Central, utilisé par les 2 sites" },
      },
      {
        key: "app-voip",
        manual: "application",
        label: "Téléphonie du standard",
        x: 1010,
        y: -110,
        meta: { description: "Accueil et quais, 18 postes" },
      },
    ],
    edges: [
      ["fibre-lomme", "fw", "Lien principal"],
      ["4g-lomme", "fw", "Secours"],
      ["fw", "sw-core"],
      ["ups", "sw-core"],
      ["ups", "hv"],
      ["ups", "nas"],
      ["sw-core", "hv"],
      ["sw-core", "nas"],
      ["sw-core", "ipbx"],
      ["ipbx", "app-voip"],
      ["fw", "azure-tms", "VPN Azure"],
      ["fw", "vpn-arras"],
      ["fibre-arras", "vpn-arras"],
      ["vpn-arras", "sw-arras"],
      ["vm-ad", "app-ad"],
      ["vm-files", "app-files"],
      ["azure-tms", "app-tms"],
      ["sw-arras", "app-tms"],
    ],
  },
];
const impactNodeId = (map, key) => uid(`impact:${map.clientNumber}:node:${key}`);
const impactEdgeId = (map, [s, t]) => uid(`impact:${map.clientNumber}:edge:${s}>${t}`);

async function seedImpactMaps(client, ctx, own) {
  const out = {};
  for (const map of IMPACT_MAPS) {
    const c = ctx.byNumber.get(map.clientNumber);
    if (!c) continue;
    const placed = new Set();
    let nodes = 0;
    for (const n of map.nodes) {
      let kind = "manual";
      let refId = null;
      let nodeType = n.manual;
      let label = n.label;
      if (n.eq) {
        const e =
          n.eq === "GAR-TMS-AZ01" && own.azureVm
            ? { id: own.azureVm.id, family: "servers", name: "GAR-TMS-AZ01" }
            : ctx.eq(map.clientNumber, n.eq, { optional: true });
        if (!e) continue;
        kind = "equipment";
        refId = e.id;
        nodeType = INVENTORY_TYPE[e.family] || e.family;
        label = e.name;
      }
      await client.query(
        `INSERT INTO v_b_client_impact_nodes (id, client_id, kind, ref_id, node_type, label, x, y, width, height, meta)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)`,
        [
          impactNodeId(map, n.key),
          c.id,
          kind,
          refId,
          nodeType,
          label,
          n.x,
          n.y,
          n.manual === "group" ? n.width : null,
          n.manual === "group" ? n.height : null,
          json(kind === "manual" ? n.meta || {} : {}),
        ],
      );
      placed.add(n.key);
      nodes += 1;
    }
    let edges = 0;
    for (const edge of map.edges) {
      const [s, t, label = null] = edge;
      if (!placed.has(s) || !placed.has(t)) continue;
      await client.query(
        `INSERT INTO v_b_client_impact_edges (id, client_id, source_node_id, target_node_id, label)
         VALUES ($1, $2, $3, $4, $5)`,
        [impactEdgeId(map, edge), c.id, impactNodeId(map, s), impactNodeId(map, t), label],
      );
      edges += 1;
    }
    out[map.clientNumber] = { clientId: Number(c.id), nodes, edges };
  }
  return out;
}

// ---------------------------------------------------------------------------
// Rapports : modèles personnalisés, rapports enregistrés, envois KPI programmés
// ---------------------------------------------------------------------------
const f = (id, type, label, extra = {}) => ({
  id,
  type,
  label,
  required: false,
  help: "",
  placeholder: "",
  width: "full",
  options: [],
  config: {},
  visibleWhen: null,
  ...extra,
});
const TEMPLATE_INTERVENTION = {
  id: "demo-showcase-intervention-site",
  label: "Rapport d'intervention sur site",
  description:
    "Compte rendu remis au client à la fin d'une intervention : travaux, matériel, contrôles, photos et signatures.",
  icon: "mdi:clipboard-check-outline",
  sections: [
    {
      id: "sec-contexte",
      title: "Contexte",
      description: "Qui, où, quand.",
      visibleWhen: null,
      fields: [
        f("fld-client", "client", "Entreprise", { required: true }),
        f("fld-site", "site", "Site", { width: "half" }),
        f("fld-contact", "contact", "Interlocuteur sur place", { width: "half" }),
        f("fld-ticket", "ticket", "Ticket lié", { width: "half", config: { followUp: true } }),
        f("fld-tech", "technician", "Technicien", {
          width: "half",
          required: true,
          config: { defaultCurrentUser: true },
        }),
        f("fld-arrivee", "datetime", "Arrivée sur site", {
          width: "half",
          required: true,
          config: { defaultToday: true },
        }),
        f("fld-type", "select", "Type d'intervention", {
          width: "half",
          options: ["Curative", "Préventive", "Installation", "Audit"],
        }),
      ],
    },
    {
      id: "sec-travaux",
      title: "Travaux réalisés",
      description: "",
      visibleWhen: null,
      fields: [
        f("fld-operations", "operations", "Opérations", {
          required: true,
          config: {
            items: [
              "Diagnostic",
              "Mise à jour du firmware",
              "Remplacement de matériel",
              "Tests de bon fonctionnement",
            ],
            listMode: "mixed",
          },
        }),
        f("fld-materiel", "materials", "Matériel posé ou repris"),
        f("fld-duree", "number", "Temps passé (heures)", { width: "half", placeholder: "1,5" }),
        f("fld-termine", "yesno", "Intervention terminée", { width: "half", required: true }),
        f("fld-suite", "textarea", "Suite à donner", {
          visibleWhen: {
            match: "all",
            rules: [{ fieldId: "fld-termine", operator: "equals", value: "false" }],
          },
        }),
      ],
    },
    {
      id: "sec-controles",
      title: "Contrôles avant départ",
      description: "Cochez ce qui a été vérifié.",
      visibleWhen: null,
      fields: [
        f("fld-checklist", "checklist", "Points de contrôle", {
          config: {
            items: [
              "Sauvegarde de la nuit vérifiée",
              "Supervision au vert",
              "Antivirus actif sur les postes concernés",
              "Onduleur testé",
              "Baie rangée et câbles étiquetés",
            ],
            listMode: "mixed",
            requireMode: "any",
          },
        }),
        f("fld-photos", "photos", "Photos (avant / après)", { config: { maxPhotos: 8 } }),
        f("fld-observations", "textarea", "Observations et recommandations"),
      ],
    },
    {
      id: "sec-validation",
      title: "Validation",
      description: "",
      visibleWhen: null,
      fields: [
        f("fld-info", "info", "Information", {
          config: {
            text: "En signant, le client confirme la réalisation des travaux décrits ci-dessus. Un exemplaire du rapport lui est envoyé par e-mail.",
          },
        }),
        f("fld-note", "rating", "Satisfaction du client", { config: { max: 5 } }),
        f("fld-sign-tech", "signature", "Signature du technicien", {
          width: "half",
          required: true,
          config: { signerLabel: "Technicien", showName: true },
        }),
        f("fld-sign-client", "signature", "Signature du client", {
          width: "half",
          required: true,
          config: { signerLabel: "Client", showName: true },
        }),
      ],
    },
  ],
};
const TEMPLATE_PREVENTIVE = {
  id: "demo-showcase-maintenance-preventive",
  label: "Visite de maintenance préventive",
  description: "Contrôle trimestriel de l'infrastructure prévu au contrat d'infogérance.",
  icon: "mdi:server-network",
  sections: [
    {
      id: "sec-visite",
      title: "Visite",
      description: "",
      visibleWhen: null,
      fields: [
        f("fld-client", "client", "Entreprise", { required: true }),
        f("fld-site", "site", "Site", { width: "half" }),
        f("fld-tech", "technician", "Technicien", {
          width: "half",
          config: { defaultCurrentUser: true },
        }),
        f("fld-date", "date", "Date de la visite", {
          width: "half",
          required: true,
          config: { defaultToday: true },
        }),
        f("fld-trimestre", "select", "Trimestre", {
          width: "half",
          options: ["T1", "T2", "T3", "T4"],
        }),
      ],
    },
    {
      id: "sec-infra",
      title: "Infrastructure",
      description: "",
      visibleWhen: null,
      fields: [
        f("fld-checks", "checklist", "Contrôles", {
          required: true,
          config: {
            items: [
              "Firewall : firmware et licences à jour",
              "Switchs : ports en erreur, firmware",
              "Hyperviseur : espace disque, snapshots oubliés",
              "NAS : état SMART des disques",
              "Sauvegardes : test de restauration réalisé",
              "Onduleur : test d'autonomie",
              "Certificats SSL : échéances",
            ],
            listMode: "fixed",
            requireMode: "all",
          },
        }),
        f("fld-espace", "number", "Espace libre du serveur de fichiers (%)", { width: "half" }),
        f("fld-autonomie", "number", "Autonomie de l'onduleur (min)", { width: "half" }),
        f("fld-etat", "radio", "État général", {
          options: ["Bon", "À surveiller", "Critique"],
          required: true,
        }),
        f("fld-reco", "textarea", "Recommandations"),
      ],
    },
    {
      id: "sec-signature",
      title: "Signature",
      description: "",
      visibleWhen: null,
      fields: [
        f("fld-sign-client", "signature", "Signature du client", {
          config: { signerLabel: "Client", showName: true },
        }),
      ],
    },
  ],
};

const localDateTime = (d) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

async function seedReports(client, ctx) {
  const author = ctx.techs.alexandre;
  const out = { templates: 0, saved: 0, schedules: 0 };
  for (const [i, tpl] of [TEMPLATE_INTERVENTION, TEMPLATE_PREVENTIVE].entries()) {
    await client.query(
      `INSERT INTO v_b_report_templates
         (id, label, description, icon, enabled, display_order, sections, created_by, created_by_name, created_at, updated_at)
       VALUES ($1, $2, $3, $4, TRUE, $5, $6::jsonb, $7, $8, $9, $9)`,
      [
        tpl.id,
        tpl.label,
        tpl.description,
        tpl.icon,
        i + 1,
        json(tpl.sections),
        author.id,
        author.username,
        ago((40 - i * 10) * DAY),
      ],
    );
    out.templates += 1;
  }

  const save = async (tpl, cn, values, { name, createdAt, by }) => {
    const c = ctx.byNumber.get(cn);
    if (!c) return;
    const clientValue = { id: Number(c.id), name: c.name };
    values["fld-client"] = clientValue;
    const firstDate = values["fld-arrivee"] || values["fld-date"];
    await client.query(
      `INSERT INTO v_b_d_monitoring (name, user_id, client_name, report_period, config, data, created_at, updated_at, is_trashed)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $7, FALSE)`,
      [
        name,
        by.id,
        c.name,
        String(firstDate).slice(0, 10),
        json({
          reportType: "custom",
          templateId: tpl.id,
          templateLabel: tpl.label,
          templateIcon: tpl.icon,
          template: {
            id: tpl.id,
            label: tpl.label,
            description: tpl.description,
            icon: tpl.icon,
            enabled: true,
            sections: tpl.sections,
          },
          client: { id: Number(c.id), name: c.name, nom: c.name },
          vaultFileId: null,
          visibleToClient: false,
          demoSeed: SEED,
        }),
        json({ reportType: "custom", custom: { templateId: tpl.id, values } }),
        createdAt,
      ],
    );
    out.saved += 1;
  };

  // Intervention sur site chez DEMO-08 (remplacement du switch de l'atelier).
  {
    const visit = ago(3 * DAY + 15 * HOUR);
    visit.setHours(9, 10, 0, 0);
    const contact = (ctx.contacts.get(Number(ctx.byNumber.get("DEMO-08")?.id)) || [])[1];
    await save(
      TEMPLATE_INTERVENTION,
      "DEMO-08",
      {
        "fld-site": "Usine Saint-Étienne",
        "fld-contact": contact
          ? { id: contact.id, name: `${contact.prenom} ${contact.nom}`, email: contact.email || "" }
          : { id: null, name: "", email: "" },
        "fld-ticket": { id: null, number: "", followUp: true },
        "fld-tech": ctx.techs.nathan.username,
        "fld-arrivee": localDateTime(visit),
        "fld-type": "Curative",
        "fld-operations": [
          {
            id: "op-1",
            description: "Diagnostic",
            observations:
              "Switch de l'atelier figé, 6 ports PoE hors service (bornes Wi-Fi et badgeuses)",
            status: "ok",
            preset: true,
          },
          {
            id: "op-2",
            description: "Mise à jour du firmware",
            observations: "Switch de remplacement passé en 16.11.0021 avant pose",
            status: "ok",
            preset: true,
          },
          {
            id: "op-3",
            description: "Remplacement de matériel",
            observations: "Ancien switch déposé, configuration VLAN 10/20/40 restaurée",
            status: "ok",
            preset: true,
          },
          {
            id: "op-4",
            description: "Tests de bon fonctionnement",
            observations: "Bornes AP-ROU-01 et AP-ROU-03 en ligne, badgeuses OK",
            status: "ok",
            preset: true,
          },
        ],
        "fld-materiel": [
          {
            id: "mat-1",
            qte: "1",
            reference: "Switch 24 ports PoE+ GS728TP",
            serial: "6LP2185C00F3A",
            operation: "depot",
          },
          {
            id: "mat-2",
            qte: "1",
            reference: "Switch 24 ports PoE+ (défectueux)",
            serial: "5KM1974B01A72",
            operation: "recuperation",
          },
          {
            id: "mat-3",
            qte: "6",
            reference: "Cordons RJ45 Cat6 1 m",
            serial: "",
            operation: "depot",
          },
        ],
        "fld-duree": "2.5",
        "fld-termine": true,
        "fld-suite": "",
        "fld-checklist": [
          { id: "chk-1", label: "Sauvegarde de la nuit vérifiée", done: true, preset: true },
          { id: "chk-2", label: "Supervision au vert", done: true, preset: true },
          {
            id: "chk-3",
            label: "Antivirus actif sur les postes concernés",
            done: false,
            preset: true,
          },
          { id: "chk-4", label: "Onduleur testé", done: true, preset: true },
          { id: "chk-5", label: "Baie rangée et câbles étiquetés", done: true, preset: true },
        ],
        "fld-photos": [],
        "fld-observations":
          "Le switch de l'atelier est dans une armoire exposée à la poussière : prévoir un coffret ventilé avec filtre (devis transmis).",
        "fld-info": null,
        "fld-note": 5,
        "fld-sign-tech": { image: signatureDataUrl(0), name: ctx.techs.nathan.username },
        "fld-sign-client": {
          image: signatureDataUrl(1),
          name: contact ? `${contact.prenom} ${contact.nom}` : "",
        },
      },
      {
        name: `Rapport d'intervention sur site · Mécanique de Précision Roux · ${visit.toLocaleDateString("fr-FR").replace(/\//g, "-")}`,
        createdAt: new Date(visit.getTime() + 3 * HOUR),
        by: ctx.techs.nathan,
      },
    );
  }
  // Visite préventive trimestrielle chez DEMO-06.
  {
    const visit = ago(9 * DAY);
    visit.setHours(14, 0, 0, 0);
    const contact = (ctx.contacts.get(Number(ctx.byNumber.get("DEMO-06")?.id)) || [])[0];
    const items = TEMPLATE_PREVENTIVE.sections[1].fields[0].config.items;
    await save(
      TEMPLATE_PREVENTIVE,
      "DEMO-06",
      {
        "fld-site": "Hôtel de ville",
        "fld-tech": ctx.techs.lea.username,
        "fld-date": visit.toISOString().slice(0, 10),
        "fld-trimestre": "T4",
        "fld-checks": items.map((label, i) => ({
          id: `chk-${i + 1}`,
          label,
          done: true,
          preset: true,
        })),
        "fld-espace": "24",
        "fld-autonomie": "18",
        "fld-etat": "À surveiller",
        "fld-reco":
          "Stockage de sauvegarde du NAS à 93 % : extension à 8 To recommandée avant la fin du trimestre. Remplacer la batterie de l'onduleur (autonomie mesurée 18 min pour 30 attendues).",
        "fld-sign-client": {
          image: signatureDataUrl(2),
          name: contact ? `${contact.prenom} ${contact.nom}` : "",
        },
      },
      {
        name: `Visite de maintenance préventive · Mairie de Saint-Aubin-les-Prés · ${visit.toLocaleDateString("fr-FR").replace(/\//g, "-")}`,
        createdAt: new Date(visit.getTime() + 2 * HOUR),
        by: ctx.techs.lea,
      },
    );
  }

  // Envois programmés du rapport KPI (destinataires en .test : jamais délivrables).
  const nextWeekly = new Date(NOW);
  nextWeekly.setDate(nextWeekly.getDate() + ((8 - nextWeekly.getDay()) % 7 || 7));
  nextWeekly.setHours(8, 0, 0, 0);
  const nextMonthly = new Date(NOW.getFullYear(), NOW.getMonth() + 1, 1, 8, 0, 0, 0);
  const roux = ctx.byNumber.get("DEMO-08");
  const schedules = [
    {
      id: uid("kpi:weekly"),
      name: "Point hebdomadaire — direction",
      recipients: "direction@demo.veritas.test, manon.dubois@demo.veritas.test",
      categories: ["support", "devices", "enterprise", "knowledge"],
      period: "30d",
      frequency: "weekly",
      weekday: 1,
      monthday: null,
      lastSent: new Date(nextWeekly.getTime() - 7 * DAY),
      next: nextWeekly,
      clientId: null,
    },
    {
      id: uid("kpi:monthly-roux"),
      name: "Rapport mensuel — Mécanique de Précision Roux",
      recipients: "alexandre.martin@demo.veritas.test",
      categories: ["support", "devices", "enterprise"],
      period: "30d",
      frequency: "monthly",
      weekday: null,
      monthday: 1,
      lastSent: new Date(NOW.getFullYear(), NOW.getMonth(), 1, 8, 0, 0, 0),
      next: nextMonthly,
      clientId: roux ? Number(roux.id) : null,
    },
  ];
  for (const s of schedules) {
    await client.query(
      `INSERT INTO v_b_kpi_report_schedules
         (id, created_by, name, recipients, categories, period_preset, frequency, weekday, monthday,
          send_hour, enabled, last_sent_at, next_run_at, last_error, created_at, updated_at, client_id)
       VALUES ($1, $2, $3, $4, $5::text[], $6, $7, $8, $9, 8, TRUE, $10, $11, NULL, $12, NOW(), $13)`,
      [
        s.id,
        author.id,
        s.name,
        s.recipients,
        s.categories,
        s.period,
        s.frequency,
        s.weekday,
        s.monthday,
        s.lastSent,
        s.next,
        ago(75 * DAY),
        s.clientId,
      ],
    );
    out.schedules += 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Microsoft 365 (DEMO-08)
// ---------------------------------------------------------------------------
async function seedMicrosoft365(client, ctx) {
  const c = ctx.byNumber.get("DEMO-08");
  if (!c) return null;
  const domain = "roux-mecanique.fr";
  const BP = "O365_BUSINESS_PREMIUM";
  const BB = "O365_BUSINESS_ESSENTIALS";
  const EX = "EXCHANGESTANDARD";
  // [prénom, nom, service, fonction, licence, MFA (méthodes), admin, jours depuis la dernière connexion, actif]
  const people = [
    ["Laurent", "Roux", "Direction", "Gérant", BP, ["microsoftAuthenticatorPush"], null, 0, true],
    [
      "Stéphanie",
      "Mercier",
      "Administration",
      "Responsable administrative",
      BP,
      ["microsoftAuthenticatorPush", "mobilePhone"],
      null,
      0,
      true,
    ],
    [
      "Damien",
      "Bertrand",
      "Production",
      "Responsable de production",
      BP,
      ["microsoftAuthenticatorPush"],
      null,
      1,
      true,
    ],
    [
      "Émilie",
      "Robin",
      "Bureau d'études",
      "Ingénieure méthodes",
      BP,
      ["microsoftAuthenticatorPush", "fido2"],
      null,
      0,
      true,
    ],
    [
      "Julien",
      "Fabre",
      "Bureau d'études",
      "Dessinateur projeteur",
      BP,
      ["microsoftAuthenticatorPush"],
      null,
      0,
      true,
    ],
    [
      "Hugo",
      "Renard",
      "Bureau d'études",
      "Technicien méthodes",
      BP,
      ["mobilePhone"],
      null,
      2,
      true,
    ],
    [
      "Sandrine",
      "Morel",
      "Comptabilité",
      "Comptable",
      BP,
      ["microsoftAuthenticatorPush"],
      null,
      0,
      true,
    ],
    [
      "Céline",
      "Arnaud",
      "Ressources humaines",
      "Assistante RH",
      BP,
      ["microsoftAuthenticatorPush"],
      null,
      1,
      true,
    ],
    [
      "Aurélie",
      "Vidal",
      "Commercial",
      "Chargée d'affaires",
      BP,
      ["microsoftAuthenticatorPush"],
      null,
      0,
      true,
    ],
    [
      "Nicolas",
      "Bonnet",
      "Commercial",
      "Technico-commercial",
      BP,
      ["microsoftAuthenticatorPush", "windowsHelloForBusiness"],
      null,
      3,
      true,
    ],
    [
      "Laura",
      "Blanchard",
      "Commercial",
      "Assistante ADV",
      BP,
      ["microsoftAuthenticatorPush"],
      null,
      0,
      true,
    ],
    [
      "Thomas",
      "Brunet",
      "Qualité",
      "Responsable qualité",
      BP,
      ["microsoftAuthenticatorPush"],
      null,
      1,
      true,
    ],
    ["Sophie", "Leroy", "Achats", "Acheteuse", BP, ["microsoftAuthenticatorPush"], null, 0, true],
    ["Pauline", "Guérin", "Accueil", "Standardiste", BB, [], null, 0, true],
    ["Kévin", "Lopez", "Production", "Chef d'atelier", BB, ["mobilePhone"], null, 4, true],
    ["Maxime", "Colin", "Logistique", "Responsable expéditions", BB, [], null, 1, true],
    ["Benoît", "Garcia", "Maintenance", "Technicien de maintenance", BB, [], null, 47, true],
    [
      "Romain",
      "Chevalier",
      "Bureau d'études",
      "Dessinateur (parti le 31/10)",
      BP,
      ["microsoftAuthenticatorPush"],
      null,
      52,
      false,
    ],
    ["Atelier", "Quai", "Production", "Boîte partagée des quais", EX, [], null, 0, true],
    [
      "Admin",
      "MSP",
      "Informatique",
      "Compte d'administration du prestataire",
      null,
      ["microsoftAuthenticatorPush", "fido2"],
      "Global Administrator",
      2,
      true,
    ],
  ];
  const ascii = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const users = people.map(([prenom, nom, dept, title, lic, methods, admin, days, enabled], i) => {
    const upn = admin
      ? "admin.msp@rouxmecanique.onmicrosoft.com"
      : prenom === "Atelier"
        ? `quais@${domain}`
        : `${ascii(prenom)}.${ascii(nom)}@${domain}`;
    const last = ago(days * DAY + (3 + i) * HOUR);
    return {
      i,
      id: uid(`m365:user:${i}`),
      name: `${prenom} ${nom}`,
      displayName: `${prenom} ${nom}`,
      userPrincipalName: upn,
      email: upn,
      department: dept,
      title,
      jobTitle: title,
      accountEnabled: enabled,
      isServiceAccount: prenom === "Atelier",
      licenses: lic ? lic : "",
      lastLoginDate: last.toISOString(),
      createdDate: ago((420 - i * 9) * DAY).toISOString(),
      methods,
      admin,
    };
  });
  const count = (sku) => users.filter((u) => u.licenses === sku).length;
  const licences = [
    {
      nom: BP,
      skuId: "cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46",
      displayName: "Microsoft 365 Business Premium",
      total: 16,
      utilisees: count(BP),
      disponibles: 16 - count(BP),
    },
    {
      nom: BB,
      skuId: "3b555118-da6a-4418-894f-7df1e2096870",
      displayName: "Microsoft 365 Business Basic",
      total: 6,
      utilisees: count(BB),
      disponibles: 6 - count(BB),
    },
    {
      nom: EX,
      skuId: "4b9405b0-7788-4568-add1-99614e613b69",
      displayName: "Exchange Online (Plan 1)",
      total: 2,
      utilisees: count(EX),
      disponibles: 2 - count(EX),
    },
    {
      nom: "FLOW_FREE",
      skuId: "f30db892-07e9-47e9-837c-80727f46fd3d",
      displayName: "Microsoft Power Automate Free",
      total: 10000,
      utilisees: 3,
      disponibles: 9997,
    },
  ];
  const withMfa = users.filter((u) => u.methods.length);
  const admins = users.filter((u) => u.admin);
  const days = Array.from({ length: 30 }, (_, k) => {
    const d = ago((30 - k) * DAY);
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    const base = weekend ? 0.12 : 1;
    return {
      date: d.toISOString().slice(0, 10),
      sent: Math.round((210 + 60 * Math.sin(k)) * base),
      received: Math.round((540 + 90 * Math.cos(k / 2)) * base),
      read: Math.round((470 + 70 * Math.cos(k / 2)) * base),
      channelMessages: Math.round(40 * base),
      chatMessages: Math.round((260 + 50 * Math.sin(k / 3)) * base),
      totalMeetings: Math.round((9 + 4 * Math.sin(k)) * base),
      oneOnOneCalls: Math.round(14 * base),
    };
  });
  const sum = (key) => days.reduce((s, d) => s + d[key], 0);
  const data = {
    tenantId: uid("m365:tenant"),
    lastUpdate: ago(2 * HOUR).toISOString(),
    licences,
    users: users.map(({ i, methods, admin, ...u }) => u),
    exchangeData: {
      emailActivity: {
        sent: sum("sent"),
        received: sum("received"),
        read: sum("read"),
        dailyActivity: days.map(({ date, sent, received, read }) => ({
          date,
          sent,
          received,
          read,
        })),
      },
      mailboxes: {
        total: 19,
        totalSize: "86,4 Go",
        averageSize: "4,5 Go",
        totalItems: 412870,
        quotas: users
          .filter((u) => u.licenses)
          .slice(0, 10)
          .map((u, k) => ({
            displayName: u.name,
            email: u.email,
            storageUsed: Math.round((2.1 + k * 0.9) * 1024 ** 3),
            itemCount: 9000 + k * 3100,
          })),
      },
      topUsers: users.slice(0, 6).map((u, k) => ({
        name: u.name,
        email: u.email,
        sent: 610 - k * 70,
        received: 1500 - k * 140,
        read: 1380 - k * 120,
      })),
    },
    teamsData: {
      teams: {
        total: 5,
        activeUsers: 16,
        teamsList: [
          {
            id: uid("team:1"),
            displayName: "Direction",
            description: "Comité de direction",
            memberCount: 5,
            channelCount: 3,
          },
          {
            id: uid("team:2"),
            displayName: "Bureau d'études",
            description: "Projets clients et plans",
            memberCount: 6,
            channelCount: 7,
          },
          {
            id: uid("team:3"),
            displayName: "Production",
            description: "Planning atelier",
            memberCount: 7,
            channelCount: 4,
          },
          {
            id: uid("team:4"),
            displayName: "Qualité",
            description: "Non-conformités, audits",
            memberCount: 4,
            channelCount: 2,
          },
          {
            id: uid("team:5"),
            displayName: "Commercial",
            description: "Affaires en cours",
            memberCount: 4,
            channelCount: 3,
          },
        ],
      },
      activity: {
        activeUsers: 16,
        messages: {
          total: sum("channelMessages") + sum("chatMessages"),
          teamChat: sum("channelMessages"),
          privateChat: sum("chatMessages"),
        },
        meetings: {
          total: sum("totalMeetings"),
          organized: Math.round(sum("totalMeetings") * 0.6),
        },
      },
      calls: {
        total: sum("oneOnOneCalls"),
        totalDuration: "41 h 20 min",
        averageDuration: "8 min",
      },
      licensedActivity: {
        dailyActivity: days.map(
          ({ date, channelMessages, chatMessages, totalMeetings, oneOnOneCalls }) => ({
            date,
            channelMessages,
            chatMessages,
            totalMeetings,
            oneOnOneCalls,
          }),
        ),
      },
    },
    onedriveData: {
      storage: { totalUsed: "312 Go", totalFiles: 184230, averagePerUser: "19,5 Go" },
      usersNearQuota: [
        {
          name: "Émilie Robin",
          email: `emilie.robin@${domain}`,
          usagePercent: 91,
          used: "932 Go",
          files: 41200,
        },
      ],
    },
    sharepointData: {
      stats: { totalSites: 6 },
      sites: [
        {
          id: uid("site:1"),
          name: "Intranet Roux",
          webUrl: "https://rouxmecanique.sharepoint.com/sites/intranet",
          createdDateTime: ago(400 * DAY).toISOString(),
          lastActivityDate: ago(1 * DAY).toISOString(),
        },
        {
          id: uid("site:2"),
          name: "Bureau d'études",
          webUrl: "https://rouxmecanique.sharepoint.com/sites/be",
          createdDateTime: ago(380 * DAY).toISOString(),
          lastActivityDate: ago(0).toISOString(),
        },
        {
          id: uid("site:3"),
          name: "Qualité ISO 9001",
          webUrl: "https://rouxmecanique.sharepoint.com/sites/qualite",
          createdDateTime: ago(360 * DAY).toISOString(),
          lastActivityDate: ago(4 * DAY).toISOString(),
        },
        {
          id: uid("site:4"),
          name: "Production",
          webUrl: "https://rouxmecanique.sharepoint.com/sites/production",
          createdDateTime: ago(350 * DAY).toISOString(),
          lastActivityDate: ago(2 * DAY).toISOString(),
        },
        {
          id: uid("site:5"),
          name: "Commercial",
          webUrl: "https://rouxmecanique.sharepoint.com/sites/commercial",
          createdDateTime: ago(300 * DAY).toISOString(),
          lastActivityDate: ago(1 * DAY).toISOString(),
        },
        {
          id: uid("site:6"),
          name: "Projet ERP 2024",
          webUrl: "https://rouxmecanique.sharepoint.com/sites/erp2024",
          createdDateTime: ago(700 * DAY).toISOString(),
          lastActivityDate: ago(210 * DAY).toISOString(),
        },
      ],
    },
    securityData: {
      secureScore: { currentScore: 54.2, maxScore: 78 },
      mfa: {
        totalUsers: users.length,
        usersWithMFA: withMfa.length,
        mfaRate: Math.round((withMfa.length / users.length) * 100),
      },
      adminStats: {
        total: admins.length,
        withMFA: admins.filter((u) => u.methods.length).length,
        mfaRate: 100,
      },
      administrators: admins.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.userPrincipalName,
        role: u.admin,
      })),
      secureScoreRecommendations: [
        {
          id: "BlockLegacyAuthentication",
          titleFr: "Bloquer l'authentification héritée",
          categoryFr: "Identité",
          maxScore: 8,
          currentScore: 0,
          state: "Default",
          service: "AzureAD",
          remediationFr:
            "Créer une stratégie d'accès conditionnel bloquant les protocoles hérités (POP, IMAP, SMTP AUTH).",
          userImpactFr: "Les anciens clients de messagerie devront être reconfigurés.",
        },
        {
          id: "MFARegistrationV2",
          titleFr: "Exiger l'enregistrement MFA de tous les utilisateurs",
          categoryFr: "Identité",
          maxScore: 9,
          currentScore: 6.3,
          state: "InProgress",
          service: "AzureAD",
          remediationFr:
            "Activer la campagne d'enregistrement MFA ; 4 comptes n'ont encore aucune méthode.",
          userImpactFr: "Chaque utilisateur enregistre l'application Authenticator.",
        },
        {
          id: "mdo_safeattachments",
          titleFr: "Activer les pièces jointes fiables (Defender)",
          categoryFr: "Données",
          maxScore: 6,
          currentScore: 6,
          state: "Completed",
          service: "MDO",
          remediationFr: "",
          userImpactFr: "",
        },
        {
          id: "SelfServicePasswordReset",
          titleFr: "Activer la réinitialisation de mot de passe en libre-service",
          categoryFr: "Identité",
          maxScore: 1,
          currentScore: 0,
          state: "Default",
          service: "AzureAD",
          remediationFr: "Activer SSPR pour tous les utilisateurs avec deux méthodes.",
          userImpactFr: "Moins d'appels au support pour les mots de passe oubliés.",
        },
        {
          id: "DLPEnabled",
          titleFr: "Créer une stratégie de protection contre la perte de données",
          categoryFr: "Données",
          maxScore: 4,
          currentScore: 0,
          state: "Planned",
          service: "MIP",
          remediationFr: "Stratégie DLP sur les plans clients (SharePoint Bureau d'études).",
          userImpactFr: "Avertissement lors du partage externe de documents sensibles.",
        },
      ],
    },
  };
  await client.query(
    `INSERT INTO v_b_clients_m_o365 (id, client_id, item_key, name, data, is_active, created_at, updated_at)
     VALUES ($1, $2, $3, 'Microsoft 365', $4::jsonb, TRUE, $5, NOW())`,
    [uid("o365:DEMO-08"), c.id, data.tenantId, json({ ...data, demoSeed: SEED }), ago(300 * DAY)],
  );
  for (const u of users) {
    await client.query(
      `INSERT INTO v_b_clients_c_azure_mfa
         (client_id, user_id, display_name, user_principal_name, account_enabled, has_mfa, mfa_methods,
          latest_mfa_registration_date, last_sync, created_at, updated_at, is_admin, admin_role)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, NOW(), NOW(), NOW(), $9, $10)`,
      [
        c.id,
        u.id,
        u.name,
        u.userPrincipalName,
        u.accountEnabled,
        u.methods.length > 0,
        json(u.methods),
        u.methods.length ? ago((200 - u.i * 7) * DAY) : null,
        Boolean(u.admin),
        u.admin,
      ],
    );
  }
  return { users: users.length, mfaRows: users.length, licences: licences.length };
}

// ---------------------------------------------------------------------------
// Historique de tickets (SLA, satisfaction) et validation client en attente
// ---------------------------------------------------------------------------
const SLA_POLICY = {
  low: { resolutionHours: 48, firstResponseHours: 8 },
  normal: { resolutionHours: 24, firstResponseHours: 4 },
  high: { resolutionHours: 8, firstResponseHours: 2 },
  urgent: { resolutionHours: 4, firstResponseHours: 1 },
};
// [catégorie, type, priorité habituelle, titre, demande, première réponse, résolution, intervention, action]
const HISTORY = [
  [
    "Réseau / Internet",
    "incident",
    "urgent",
    "Coupure Internet sur tout le site",
    "Plus d'accès Internet ni à la messagerie depuis 8 h 15 sur l'ensemble des postes.",
    "La ligne principale ne répond plus, nous basculons sur le lien de secours et ouvrons un incident chez l'opérateur.",
    "Incident opérateur sur la collecte. Bascule sur le lien 4G pendant la coupure, ligne principale rétablie à 10 h 05 et trafic revenu dessus.",
    "À distance",
    "Diagnostic",
  ],
  [
    "Réseau / Internet",
    "incident",
    "normal",
    "Wi-Fi instable en salle de réunion",
    "Les connexions Wi-Fi décrochent toutes les 10 minutes en salle de réunion.",
    "Je consulte les journaux de la borne et l'occupation des canaux.",
    "Canal 5 GHz saturé par un réseau voisin : borne passée sur le canal 100, puissance ajustée. Plus de décrochage constaté.",
    "À distance",
    "Paramétrage réseau",
  ],
  [
    "Réseau / Internet",
    "demande",
    "normal",
    "Accès VPN pour un nouveau collaborateur",
    "Pouvez-vous ouvrir l'accès VPN à notre nouvelle recrue qui commence lundi ?",
    "C'est noté, nous préparons le compte VPN.",
    "Compte VPN créé, client VPN installé sur son portable et connexion testée avec lui.",
    "À distance",
    "Configuration",
  ],
  [
    "Réseau / Internet",
    "incident",
    "high",
    "Lenteurs sur le partage commun",
    "Ouvrir un fichier sur le partage commun prend plus d'une minute depuis ce matin.",
    "Nous analysons le trafic du switch principal.",
    "Port du switch négocié en 100 Mb/s à cause d'un cordon abîmé : cordon remplacé, débit revenu à 1 Gb/s.",
    "Sur site",
    "Remplacement de matériel",
  ],
  [
    "Serveur",
    "incident",
    "urgent",
    "Serveur de fichiers inaccessible",
    "Le lecteur P: n'est plus accessible depuis ce matin pour personne.",
    "Je me connecte au serveur tout de suite.",
    "Service Serveur bloqué après la mise à jour de la nuit : service redémarré, accès rétabli pour tous les postes. Mise à jour reportée en fenêtre de maintenance.",
    "À distance",
    "Restauration de service",
  ],
  [
    "Serveur",
    "demande",
    "low",
    "Augmenter l'espace du partage Plans",
    "Le partage Plans arrive à saturation, pouvez-vous l'agrandir ?",
    "Nous vérifions l'espace disponible sur l'hyperviseur.",
    "Volume D: étendu de 500 Go après ajout d'espace sur le stockage de l'hyperviseur.",
    "À distance",
    "Configuration",
  ],
  [
    "Serveur",
    "incident",
    "high",
    "Redémarrage inattendu du serveur cette nuit",
    "Le serveur a redémarré tout seul vers 3 h, l'ERP était coupé ce matin.",
    "Nous consultons les journaux du serveur.",
    "Redémarrage déclenché par une mise à jour du BIOS poussée par l'outil constructeur ; déploiement automatique désactivé, mises à jour planifiées.",
    "À distance",
    "Analyse de logs",
  ],
  [
    "Sauvegarde",
    "incident",
    "normal",
    "Sauvegarde de la nuit en avertissement",
    "Nous avons reçu un mail d'avertissement de la sauvegarde ce matin.",
    "Je regarde le détail du job.",
    "Une VM restait verrouillée par un snapshot orphelin : snapshot supprimé, job relancé et terminé avec succès.",
    "À distance",
    "Sauvegarde / restauration",
  ],
  [
    "Sauvegarde",
    "demande",
    "high",
    "Restauration d'un dossier supprimé",
    "Le dossier « Devis 2026 » a été supprimé par erreur hier soir.",
    "Nous lançons la restauration depuis la sauvegarde de la nuit.",
    "Dossier restauré depuis la sauvegarde de la veille (2 140 fichiers), vérifié avec l'utilisateur.",
    "À distance",
    "Sauvegarde / restauration",
  ],
  [
    "Sauvegarde",
    "demande",
    "low",
    "Test de restauration trimestriel",
    "Comme prévu au contrat, merci de réaliser le test de restauration du trimestre.",
    "Test planifié cet après-midi.",
    "Restauration complète d'une VM dans un réseau isolé validée en 38 minutes. Rapport transmis.",
    "À distance",
    "Test et validation",
  ],
  [
    "Poste / Matériel",
    "incident",
    "high",
    "Écran noir au démarrage du poste",
    "Mon ordinateur reste sur un écran noir au démarrage.",
    "Nous passons dans la matinée.",
    "Barrette mémoire défectueuse remplacée, poste redémarré et testé.",
    "Sur site",
    "Remplacement d'une pièce",
  ],
  [
    "Poste / Matériel",
    "demande",
    "normal",
    "Préparation d'un poste pour une arrivée lundi",
    "Une nouvelle collaboratrice arrive lundi, il lui faut un poste complet.",
    "Nous préparons le poste en atelier.",
    "Poste préparé (Windows 11, Office, logiciels métier, antivirus), livré et installé à son bureau.",
    "En atelier",
    "Installation",
  ],
  [
    "Poste / Matériel",
    "incident",
    "normal",
    "Ordinateur portable très lent",
    "Mon portable met 10 minutes à démarrer et rame toute la journée.",
    "Je prends la main à distance pour analyser.",
    "Disque saturé et démarrage encombré : nettoyage effectué, passage en SSD proposé au devis.",
    "À distance",
    "Nettoyage / maintenance",
  ],
  [
    "Poste / Matériel",
    "demande",
    "low",
    "Second écran pour le poste de l'accueil",
    "L'accueil aurait besoin d'un deuxième écran.",
    "Nous commandons un écran 24 pouces.",
    "Écran 24 pouces livré et branché, affichage étendu configuré.",
    "Sur site",
    "Livraison matériel",
  ],
  [
    "Poste / Matériel",
    "incident",
    "normal",
    "Clavier et souris sans fil ne répondent plus",
    "Clavier et souris ne fonctionnent plus, même avec des piles neuves.",
    "Nous passons avec un ensemble de remplacement.",
    "Récepteur USB défectueux : ensemble clavier-souris remplacé.",
    "Sur site",
    "Remplacement de matériel",
  ],
  [
    "Impression",
    "incident",
    "normal",
    "L'imprimante du 1er étage n'imprime plus",
    "Les impressions partent mais rien ne sort au 1er étage.",
    "Je regarde la file d'impression sur le serveur.",
    "File d'impression bloquée : spouleur redémarré, pilote mis à jour, impressions de test OK.",
    "À distance",
    "Restauration de service",
  ],
  [
    "Impression",
    "demande",
    "low",
    "Ajouter le scan vers e-mail sur le copieur",
    "Pouvez-vous configurer le scan vers e-mail sur le copieur ?",
    "Nous préparons la configuration SMTP du copieur.",
    "Profil d'envoi configuré sur le copieur, scan testé avec 3 utilisateurs.",
    "À distance",
    "Configuration",
  ],
  [
    "Impression",
    "incident",
    "normal",
    "Bourrage papier récurrent sur le copieur",
    "Le copieur bourre une feuille sur trois.",
    "Nous contactons le prestataire du copieur.",
    "Rouleaux d'entraînement remplacés par le prestataire, copieur testé sur 200 pages.",
    "Sur site",
    "Escalade fournisseur",
  ],
  [
    "Logiciel métier",
    "incident",
    "high",
    "Erreur à l'ouverture du logiciel de gestion",
    "Message « base inaccessible » à l'ouverture du logiciel de gestion.",
    "Je me connecte au poste et au serveur de base de données.",
    "Base locale corrompue après une coupure de courant : réparée et resynchronisée avec le serveur.",
    "À distance",
    "Réparation",
  ],
  [
    "Logiciel métier",
    "demande",
    "normal",
    "Mise à jour annuelle du logiciel de paie",
    "L'éditeur demande d'installer la version 2027 avant la paie de janvier.",
    "Mise à jour planifiée en fin de journée.",
    "Version 2027 installée sur le serveur et les 3 postes, bulletins de test validés avec la comptable.",
    "À distance",
    "Mise à jour",
  ],
  [
    "Logiciel métier",
    "incident",
    "normal",
    "Export comptable impossible",
    "L'export vers l'expert-comptable échoue avec « accès refusé ».",
    "Je vérifie les droits sur le dossier d'export.",
    "Droits manquants sur le dossier d'export après la migration du serveur : corrigés, export réalisé.",
    "À distance",
    "Paramétrage logiciel",
  ],
  [
    "Messagerie",
    "incident",
    "normal",
    "Mails bloqués dans la boîte d'envoi",
    "Mes mails restent dans la boîte d'envoi depuis ce matin.",
    "Je prends la main sur votre poste.",
    "Profil Outlook corrompu : profil reconstruit, envoi rétabli et messages en attente partis.",
    "À distance",
    "Réparation",
  ],
  [
    "Messagerie",
    "demande",
    "low",
    "Créer une adresse générique contact@",
    "Nous voudrions une adresse contact@ partagée entre 4 personnes.",
    "Nous créons la boîte partagée.",
    "Boîte partagée créée et ajoutée aux 4 utilisateurs concernés.",
    "À distance",
    "Création de compte",
  ],
  [
    "Messagerie",
    "incident",
    "high",
    "Réception d'un mail suspect",
    "Plusieurs collègues ont reçu un mail de « facture impayée » avec un lien bizarre.",
    "Ne cliquez pas sur le lien, nous analysons le message.",
    "Hameçonnage confirmé : expéditeur bloqué, message purgé de toutes les boîtes, aucun clic constaté. Rappel de vigilance envoyé.",
    "À distance",
    "Analyse de logs",
  ],
  [
    "Microsoft 365",
    "demande",
    "normal",
    "Licence Microsoft 365 pour un nouvel arrivant",
    "Il faut une licence Microsoft 365 pour notre nouveau commercial.",
    "Nous attribuons la licence.",
    "Licence Business Premium attribuée, MFA configurée avec l'utilisateur.",
    "À distance",
    "Création de compte",
  ],
  [
    "Microsoft 365",
    "incident",
    "normal",
    "Teams ne se lance plus",
    "Teams se ferme dès l'ouverture sur mon poste.",
    "Je regarde à distance.",
    "Cache Teams vidé et client réinstallé, fonctionnement normal.",
    "À distance",
    "Réparation",
  ],
  [
    "Microsoft 365",
    "demande",
    "low",
    "Partager un dossier SharePoint avec un partenaire",
    "Nous devons partager le dossier d'un projet avec un sous-traitant.",
    "Nous préparons un accès invité.",
    "Accès invité créé sur le dossier du projet, avec expiration à 90 jours.",
    "À distance",
    "Configuration",
  ],
  [
    "Sécurité",
    "incident",
    "urgent",
    "Connexion inhabituelle sur un compte",
    "Alerte reçue : connexion à mon compte depuis l'étranger.",
    "Nous bloquons le compte immédiatement.",
    "Connexion bloquée, mot de passe réinitialisé, sessions révoquées et MFA vérifiée. Aucune règle de transfert malveillante trouvée.",
    "À distance",
    "Mise en conformité",
  ],
  [
    "Sécurité",
    "demande",
    "normal",
    "Activer la double authentification pour la direction",
    "Nous voulons la double authentification pour les comptes de la direction.",
    "Nous planifions l'activation avec chacun.",
    "MFA activée pour 4 comptes, application Authenticator enregistrée avec chaque utilisateur.",
    "À distance",
    "Configuration",
  ],
  [
    "Sécurité",
    "incident",
    "normal",
    "Antivirus : fichier mis en quarantaine",
    "L'antivirus a bloqué l'installateur envoyé par notre fournisseur.",
    "Je vérifie le fichier.",
    "Faux positif confirmé sur l'installateur fournisseur : exclusion ciblée ajoutée, installation réalisée.",
    "À distance",
    "Analyse de logs",
  ],
  [
    "Comptes utilisateurs",
    "demande",
    "normal",
    "Réinitialisation de mot de passe",
    "J'ai oublié mon mot de passe après les congés.",
    "Je vous rappelle pour vérifier votre identité.",
    "Mot de passe réinitialisé après vérification, changement imposé à la prochaine connexion.",
    "À distance",
    "Réinitialisation mot de passe",
  ],
  [
    "Comptes utilisateurs",
    "demande",
    "normal",
    "Départ d'un collaborateur : couper les accès",
    "Un collaborateur quitte l'entreprise vendredi soir.",
    "Nous préparons la désactivation pour vendredi 18 h.",
    "Comptes désactivés, boîte mail convertie en boîte partagée pour son responsable, licence libérée.",
    "À distance",
    "Mise en conformité",
  ],
  [
    "Comptes utilisateurs",
    "demande",
    "low",
    "Compte pour un stagiaire",
    "Un stagiaire arrive pour 2 mois.",
    "Nous créons le compte.",
    "Compte créé avec accès limités et date d'expiration en fin de stage.",
    "À distance",
    "Création de compte",
  ],
  [
    "Comptes utilisateurs",
    "incident",
    "normal",
    "Compte verrouillé après plusieurs tentatives",
    "Mon compte se verrouille toutes les heures.",
    "Je regarde l'origine des tentatives.",
    "Ancien mot de passe enregistré sur le téléphone : supprimé, compte déverrouillé.",
    "À distance",
    "Réinitialisation mot de passe",
  ],
  [
    "Téléphonie",
    "incident",
    "high",
    "Plus de tonalité sur plusieurs postes",
    "Plusieurs téléphones n'ont plus de tonalité depuis la coupure de courant.",
    "Nous vérifions l'enregistrement du trunk SIP.",
    "Trunk SIP désenregistré après la coupure électrique : IPBX redémarré, appels entrants et sortants OK.",
    "À distance",
    "Restauration de service",
  ],
  [
    "Téléphonie",
    "demande",
    "low",
    "Modifier le message d'accueil du standard",
    "Pouvez-vous changer le message d'accueil pour les fêtes ?",
    "Envoyez-nous le texte, nous l'enregistrons.",
    "Nouveau message enregistré et horaires de fermeture des fêtes programmés.",
    "À distance",
    "Paramétrage logiciel",
  ],
  [
    "Téléphonie",
    "demande",
    "low",
    "Renvoi d'appel pendant les congés",
    "Le standard doit être renvoyé vers le portable d'astreinte pendant les congés.",
    "C'est noté.",
    "Renvoi programmé vers le portable d'astreinte du 23/12 au 02/01.",
    "À distance",
    "Configuration",
  ],
];
const CONTACT_REPLIES = [
  "Merci pour la rapidité !",
  "Parfait, tout fonctionne de notre côté.",
  "Merci, c'est bon pour nous.",
  "Super, merci beaucoup.",
  "Bien reçu, merci.",
];
const SATISFACTION_MESSAGES = [
  "Réactif et efficace, merci.",
  "Très bonne prise en charge.",
  "Problème réglé rapidement, merci à l'équipe.",
  "Technicien très pédagogue.",
  "Rien à redire.",
  "Un peu long à démarrer mais résultat impeccable.",
];

/** Heure ouvrée plausible (8 h – 17 h 30, du lundi au vendredi) à N jours d'aujourd'hui. */
function workingDate(daysAgo) {
  const d = new Date(NOW.getTime() - daysAgo * DAY);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  d.setHours(8 + Math.floor(rand() * 9), Math.floor(rand() * 60), Math.floor(rand() * 60), 0);
  return d;
}

async function seedTicketHistory(client, ctx) {
  prngState = 2026; // même historique à chaque exécution
  const techList = [
    [ctx.techs.alexandre, 30],
    [ctx.techs.manon, 28],
    [ctx.techs.nathan, 24],
    [ctx.techs.lea, 18],
  ];
  const clientWeights = [
    ["DEMO-08", 16],
    ["DEMO-04", 14],
    ["DEMO-06", 11],
    ["DEMO-02", 10],
    ["DEMO-07", 9],
    ["DEMO-03", 8],
    ["DEMO-01", 7],
    ["DEMO-05", 5],
  ].filter(([cn]) => ctx.byNumber.has(cn));
  // Âges (jours) : plus de tickets sur les semaines récentes.
  const ages = [];
  for (let i = 0; i < 26; i++) ages.push(1 + rand() * 13);
  for (let i = 0; i < 18; i++) ages.push(14 + rand() * 16);
  for (let i = 0; i < 22; i++) ages.push(30 + rand() * 30);
  for (let i = 0; i < 14; i++) ages.push(60 + rand() * 29);
  ages.sort((a, b) => b - a); // du plus ancien au plus récent : numéros croissants
  // Dépassements SLA (environ 6 %) : résolution tardive ou première réponse tardive.
  const breachResolution = new Set([9, 33, 58]);
  const breachFirstResponse = new Set([21, 47]);

  const out = { tickets: 0, satisfaction: 0, comments: 0, met: 0, breached: 0 };
  for (const [i, age] of ages.entries()) {
    const id = uid(`ticket:${i}`);
    const [category, type, basePriority, title, ask, reply, resolution, intervention, action] =
      HISTORY[Math.floor(rand() * HISTORY.length)];
    const cn = weighted(clientWeights);
    const c = ctx.byNumber.get(cn);
    const priority =
      rand() < 0.2
        ? weighted([
            ["low", 1],
            ["normal", 3],
            ["high", 2],
            ["urgent", basePriority === "urgent" ? 2 : 0.3],
          ])
        : basePriority;
    const policy = SLA_POLICY[priority];
    const tech = weighted(techList);
    const contacts = ctx.contacts.get(Number(c.id)) || [];
    const requester = contacts.length ? pick(contacts) : null;
    const sites = Array.isArray(c.sites) ? c.sites : [];
    const channel =
      category === "Sauvegarde" && type === "incident"
        ? "api"
        : type === "incident"
          ? weighted([
              ["phone", 5],
              ["email", 3],
              ["web", 2],
            ])
          : weighted([
              ["email", 5],
              ["web", 4],
              ["phone", 1],
            ]);

    const createdAt = workingDate(age);
    const frFactor = breachFirstResponse.has(i) ? 1.2 + rand() * 0.6 : 0.08 + rand() * 0.45;
    let firstResponseAt = new Date(
      createdAt.getTime() + Math.max(4 * MIN, policy.firstResponseHours * HOUR * frFactor),
    );
    const resFactor = breachResolution.has(i) ? 1.25 + rand() * 0.9 : 0.18 + rand() * 0.62;
    let resolvedAt = new Date(createdAt.getTime() + policy.resolutionHours * HOUR * resFactor);
    if (resolvedAt <= firstResponseAt) resolvedAt = new Date(firstResponseAt.getTime() + 25 * MIN);
    const latest = ago(2 * HOUR);
    if (resolvedAt > latest) {
      resolvedAt = latest;
      if (firstResponseAt >= resolvedAt)
        firstResponseAt = new Date(resolvedAt.getTime() - 30 * MIN);
    }
    const firstDue = new Date(createdAt.getTime() + policy.firstResponseHours * HOUR);
    const resDue = new Date(createdAt.getTime() + policy.resolutionHours * HOUR);
    const recent = NOW.getTime() - resolvedAt.getTime() < 3 * DAY;
    const status = recent ? "resolved" : "closed";
    // Clôture directe par le technicien (« sans validation client ») : clos = résolu.
    const closedAt = status === "closed" ? resolvedAt : null;
    const sla = {
      policy,
      enabled: true,
      priority,
      timeMode: "business_hours",
      firstResponseAt: firstResponseAt.toISOString(),
      resolutionDueAt: resDue.toISOString(),
      firstResponseDueAt: firstDue.toISOString(),
      resolutionBreached: resolvedAt > resDue,
      firstResponseBreached: firstResponseAt > firstDue,
    };
    if (!sla.resolutionBreached && !sla.firstResponseBreached) out.met += 1;
    else out.breached += 1;

    const row = (
      await client.query(
        `INSERT INTO v_b_tickets
           (id, title, description, status, priority, type, channel, client_id, requester_contact_id,
            assigned_user_id, created_by, category, created_at, updated_at, resolved_at, closed_at,
            sla_info, site_id, is_deleted, deleted_at, equipment_info)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18,
                 FALSE, NULL, '{"concerned": false}'::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title, description = EXCLUDED.description, status = EXCLUDED.status,
           priority = EXCLUDED.priority, type = EXCLUDED.type, channel = EXCLUDED.channel,
           client_id = EXCLUDED.client_id, requester_contact_id = EXCLUDED.requester_contact_id,
           assigned_user_id = EXCLUDED.assigned_user_id, created_by = EXCLUDED.created_by,
           category = EXCLUDED.category, created_at = EXCLUDED.created_at,
           updated_at = EXCLUDED.updated_at, resolved_at = EXCLUDED.resolved_at,
           closed_at = EXCLUDED.closed_at, sla_info = EXCLUDED.sla_info, site_id = EXCLUDED.site_id,
           is_deleted = FALSE, deleted_at = NULL, equipment_info = EXCLUDED.equipment_info
         RETURNING id, ticket_number`,
        [
          id,
          title,
          `<p>${ask}</p>`,
          status,
          priority,
          type,
          channel,
          c.id,
          requester?.id || null,
          tech.id,
          channel === "phone" ? tech.id : null,
          category,
          createdAt,
          new Date(resolvedAt.getTime() + 2 * MIN),
          resolvedAt,
          closedAt,
          json(sla),
          sites.length ? String(pick(sites).id) : null,
        ],
      )
    ).rows[0];
    out.tickets += 1;

    await client.query(
      `INSERT INTO v_b_ticket_assignees (ticket_id, user_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [row.id, tech.id, new Date(createdAt.getTime() + 3 * MIN)],
    );
    await client.query(
      `INSERT INTO v_b_ticket_activity (ticket_id, action, actor_user_id, created_at) VALUES ($1, 'created', $2, $3)`,
      [row.id, channel === "phone" ? tech.id : null, createdAt],
    );
    await client.query(
      `INSERT INTO v_b_ticket_activity (ticket_id, action, field, new_value, actor_user_id, created_at)
       VALUES ($1, 'assignee_added', 'assignee', $2::text, $2::uuid, $3)`,
      [row.id, tech.id, new Date(createdAt.getTime() + 3 * MIN)],
    );
    const steps = [
      ["open", "in_progress", firstResponseAt, null],
      status === "closed"
        ? ["in_progress", "closed", resolvedAt, "Resolution without client validation"]
        : ["in_progress", "resolved", resolvedAt, null],
    ];
    for (const [from, to, at, note] of steps) {
      await client.query(
        `INSERT INTO v_b_ticket_status_history (ticket_id, old_status, new_status, changed_by, note, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [row.id, from, to, tech.id, note, at],
      );
      await client.query(
        `INSERT INTO v_b_ticket_activity (ticket_id, action, field, old_value, new_value, actor_user_id, created_at)
         VALUES ($1, 'field_changed', 'status', $2, $3, $4, $5)`,
        [row.id, from, to, tech.id, at],
      );
    }
    const comments = [[false, `<p>${reply}</p>`, tech.id, firstResponseAt]];
    if (rand() < 0.35) {
      comments.push([
        true,
        "<p>Point fait avec le client, solution validée avant clôture.</p>",
        tech.id,
        new Date(firstResponseAt.getTime() + (resolvedAt - firstResponseAt) * 0.6),
      ]);
    }
    comments.push([
      false,
      `[Resolution] [${intervention}] [${action}] ${resolution}`,
      tech.id,
      resolvedAt,
    ]);
    if (rand() < 0.3) {
      comments.push([
        false,
        `<p>${pick(CONTACT_REPLIES)}</p>`,
        null,
        new Date(Math.min(resolvedAt.getTime() + 50 * MIN, ago(MIN).getTime())),
      ]);
    }
    for (const [internal, content, author, at] of comments) {
      await client.query(
        `INSERT INTO v_b_ticket_comments (ticket_id, author_user_id, content, is_internal, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $5)`,
        [row.id, author, content, internal, at],
      );
      out.comments += 1;
    }
    // Satisfaction : environ un ticket sur deux, surtout des 4 et 5.
    if (rand() < 0.5) {
      const overall = weighted([
        [5, 62],
        [4, 28],
        [3, 7],
        [2, 3],
      ]);
      const near = () =>
        Math.max(
          1,
          Math.min(
            5,
            overall +
              weighted([
                [0, 70],
                [-1, 20],
                [1, 10],
              ]),
          ),
        );
      const ratings = {
        responsiveness: near(),
        solution_quality: near(),
        communication: near(),
        professionalism: near(),
        overall,
      };
      const at = new Date(
        Math.min(resolvedAt.getTime() + (1 + rand() * 20) * HOUR, ago(30 * MIN).getTime()),
      );
      await client.query(
        `INSERT INTO v_b_ticket_satisfaction (ticket_id, rating, ratings, message, author_user_id, created_at)
         VALUES ($1, $2, $3::jsonb, $4, NULL, $5)`,
        [row.id, overall, json(ratings), rand() < 0.45 ? pick(SATISFACTION_MESSAGES) : null, at],
      );
      out.satisfaction += 1;
    }
  }
  // Un passage précédent avec plus de tickets : on retire le surplus.
  const keep = ages.map((_, i) => uid(`ticket:${i}`));
  const extra = ticketIds().filter((id) => !keep.includes(id));
  await client.query(`DELETE FROM v_b_tickets WHERE id = ANY($1::uuid[])`, [extra]);
  return out;
}

async function seedPendingValidation(client, ctx) {
  const t = (
    await client.query(
      `SELECT t.id, t.status, t.resolved_at, t.assigned_user_id, t.title
         FROM v_b_tickets t JOIN v_b_clients c ON c.id = t.client_id
        WHERE t.ticket_number = 82 AND c.client_number = 'DEMO-08'`,
    )
  ).rows[0];
  if (!t) return { skipped: "ticket 82 (DEMO-08) introuvable" };
  if (t.status !== "resolved")
    return { skipped: `ticket 82 au statut « ${t.status} » (attendu : resolved)` };
  const other = (
    await client.query(
      `SELECT id FROM v_b_ticket_resolution_validations WHERE ticket_id = $1 AND id <> $2`,
      [t.id, T82_VALIDATION_ID],
    )
  ).rows[0];
  if (other)
    return { skipped: "une validation existe déjà sur le ticket 82 (non créée par ce script)" };
  const reason =
    "Service SQL Server de ROU-APP-01 arrêté par la mise à jour Windows de la nuit : service relancé, ERP de nouveau accessible sur tous les postes. Mises à jour automatiques désactivées sur ce serveur, elles seront appliquées en fenêtre de maintenance.";
  const interventionType = "À distance";
  const actionType = "Restauration de service";
  const resolvedAt = t.resolved_at || ago(9 * DAY);
  await client.query(
    `INSERT INTO v_b_ticket_comments (id, ticket_id, author_user_id, content, is_internal, created_at, updated_at)
     VALUES ($1, $2, $3, $4, FALSE, $5, $5)`,
    [
      T82_COMMENT_ID,
      t.id,
      t.assigned_user_id,
      `[Resolution] [${interventionType}] [${actionType}] ${reason}`,
      resolvedAt,
    ],
  );
  await client.query(
    `INSERT INTO v_b_ticket_resolution_validations
       (id, ticket_id, resolution_reason, resolution_comment_id, requested_at, auto_close_at, outcome,
        resolved_by_user_id, intervention_type, action_type, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9, $5, NOW())`,
    [
      T82_VALIDATION_ID,
      t.id,
      reason,
      T82_COMMENT_ID,
      resolvedAt,
      new Date(NOW.getTime() + 7 * DAY),
      t.assigned_user_id,
      interventionType,
      actionType,
    ],
  );
  return { ticketId: t.id, autoCloseAt: new Date(NOW.getTime() + 7 * DAY).toISOString() };
}

// ---------------------------------------------------------------------------
// Programme principal
// ---------------------------------------------------------------------------
async function seedAll(client) {
  const ctx = await loadContext(client);
  const state = await applySettings(client, ctx);
  const own = await seedOwnEquipment(client, ctx);
  const supervision = await seedSupervision(client, ctx, own);
  const impact = await seedImpactMaps(client, ctx, own);
  const reports = await seedReports(client, ctx);
  const m365 = await seedMicrosoft365(client, ctx);
  const history = await seedTicketHistory(client, ctx);
  const validation = await seedPendingValidation(client, ctx);
  if (ctx.missing.length)
    console.warn(`Équipements introuvables (ignorés) : ${ctx.missing.join(", ")}`);

  const bySource = {};
  for (const a of supervision.alerts) {
    const src = a.queueItemId.startsWith("rmm-") ? "rmm" : a.queueItemId.split(":")[0];
    bySource[src] = (bySource[src] || 0) + 1;
  }
  console.log("Vitrine créée :");
  console.log(
    `  alertes de supervision : ${supervision.alerts.length} (${Object.entries(bySource)
      .map(([k, v]) => `${k} ${v}`)
      .join(", ")})`,
  );
  console.log(
    `  interventions : ${supervision.interventions}, relevés Checkmk : ${supervision.monitoring}`,
  );
  for (const [cn, m] of Object.entries(impact)) {
    console.log(
      `  carte d'impact ${cn} (client ${m.clientId}) : ${m.nodes} nœuds, ${m.edges} liens`,
    );
  }
  console.log(
    `  rapports : ${reports.templates} modèles, ${reports.saved} enregistrés, ${reports.schedules} envois KPI programmés`,
  );
  if (m365)
    console.log(`  Microsoft 365 DEMO-08 : ${m365.users} utilisateurs, ${m365.licences} licences`);
  console.log(
    `  historique : ${history.tickets} tickets (${history.met} dans les SLA, ${history.breached} hors SLA), ${history.satisfaction} avis, ${history.comments} commentaires`,
  );
  console.log(
    validation.skipped
      ? `  validation ticket 82 : ignorée (${validation.skipped})`
      : `  validation ticket 82 : en attente jusqu'au ${validation.autoCloseAt}`,
  );
  console.log(
    `  réglages modifiés : ${MANAGED_SETTINGS.map((s) => `${s.key}=${s.value}`).join(", ")} (origine : ${json(Object.fromEntries(Object.entries(state.settings).map(([k, v]) => [k, v ? v.value : null])))})`,
  );
}

async function main() {
  const host = String(
    process.env.DB_HOST ||
      process.env.PGHOST ||
      new URL(process.env.DATABASE_URL || "postgres://localhost").hostname ||
      "localhost",
  ).toLowerCase();
  if (!["localhost", "127.0.0.1", "::1", "db", "postgres"].includes(host)) {
    throw new Error(`Base non locale (${host}) : refus.`);
  }
  const args = new Set(process.argv.slice(2));
  await initDBConnection();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const purgeOnly = args.has("--purge");
    const removed = await purge(client, { full: purgeOnly });
    if (purgeOnly) {
      console.log("Vitrine retirée :");
      for (const [k, v] of Object.entries(removed)) if (v) console.log(`  ${k} : ${v}`);
    } else {
      await seedAll(client);
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

main()
  .catch((err) => {
    console.error(err?.message || err);
    process.exitCode = 1;
  })
  .finally(() => closeDBConnections());
