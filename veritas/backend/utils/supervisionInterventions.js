/**
 * Interventions et suites du centre de supervision.
 *
 *  - L'alerte appartient à l'outil de supervision : elle s'ouvre et se résout d'elle-même.
 *  - L'intervention appartient au technicien : « Je prends » la crée. On y note ses actions
 *    et le temps passé. Elle se ferme d'elle-même quand toutes ses alertes sont résolues,
 *    sauf si elle est « En attente » (client, fournisseur…). Si l'alerte revient dans les 24 h,
 *    la même intervention se rouvre.
 *  - Les suites (tâche, demande de devis, ticket client, surveillance) vivent après l'alerte
 *    et se clôturent à la main.
 */
import { pool } from "../database/db.js";
import { ensureSupervisionAlertsSchema } from "../services/ensureSupervisionAlertsSchema.js";
import { suggestFollowupsForAlert } from "./supervisionPlaybooks.js";
import {
  broadcastSupervisionAlertUpdate,
  listSupervisionAlertsByInterventionIds,
} from "./supervisionAlerts.js";

export const INTERVENTION_STATUSES = ["open", "waiting", "closed"];
export const FOLLOWUP_KINDS = ["task", "quote", "client_ticket", "watch"];
export const FOLLOWUP_STATUSES = ["open", "done", "cancelled"];
/** Une alerte qui revient dans ce délai rouvre l'intervention qui l'a traitée. */
export const INTERVENTION_REOPEN_WINDOW_MS = 24 * 60 * 60 * 1000;
const ACTIVE_ALERT_STATUSES = ["open", "acked", "linked"];

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(value || "").trim(),
  );
}

function userNameSql(alias) {
  return `COALESCE(NULLIF(TRIM(${alias}.username), ''), NULLIF(TRIM(${alias}.email), ''))`;
}

const INTERVENTION_SELECT = `
  SELECT i.*,
         NULLIF(TRIM(COALESCE(c.name, '')), '') AS client_name,
         ${userNameSql("asg")} AS assignee_name,
         ${userNameSql("crt")} AS created_by_name,
         ${userNameSql("cls")} AS closed_by_name,
         (SELECT COALESCE(SUM(e.minutes), 0) FROM v_b_supervision_intervention_entries e
           WHERE e.intervention_id = i.id) AS minutes_spent,
         (SELECT COUNT(*) FROM v_b_supervision_intervention_entries e
           WHERE e.intervention_id = i.id AND e.kind <> 'system') AS entry_count,
         (SELECT COUNT(*) FROM v_b_supervision_followups f
           WHERE f.intervention_id = i.id) AS followup_count,
         (SELECT COUNT(*) FROM v_b_supervision_followups f
           WHERE f.intervention_id = i.id AND f.status = 'open') AS open_followups,
         (SELECT COUNT(*) FROM v_b_supervision_alerts a
           WHERE a.intervention_id = i.id AND a.deleted_at IS NULL) AS alert_count,
         (SELECT COUNT(*) FROM v_b_supervision_alerts a
           WHERE a.intervention_id = i.id AND a.deleted_at IS NULL
             AND a.status = ANY('{open,acked,linked}'::text[])) AS active_alert_count,
         (SELECT e.body FROM v_b_supervision_intervention_entries e
           WHERE e.intervention_id = i.id AND e.kind <> 'system'
           ORDER BY e.created_at DESC LIMIT 1) AS last_entry
    FROM v_b_supervision_interventions i
    LEFT JOIN v_b_clients c ON c.id = i.client_id
    LEFT JOIN v_b_users asg ON asg.id = i.assignee_user_id
    LEFT JOIN v_b_users crt ON crt.id = i.created_by
    LEFT JOIN v_b_users cls ON cls.id = i.closed_by
`;

export function mapIntervention(row) {
  if (!row) return null;
  return {
    id: row.id,
    number: row.seq != null ? Number(row.seq) : null,
    clientId: row.client_id,
    clientName: row.client_name || null,
    equipmentId: row.equipment_id,
    title: row.title,
    status: row.status,
    assigneeUserId: row.assignee_user_id,
    assigneeName: row.assignee_name || null,
    createdBy: row.created_by,
    createdByName: row.created_by_name || null,
    waitingReason: row.waiting_reason || null,
    closeReason: row.close_reason || null,
    closedAt: row.closed_at || null,
    closedBy: row.closed_by || null,
    closedByName: row.closed_by_name || null,
    reopenedCount: Number(row.reopened_count) || 0,
    minutesSpent: Number(row.minutes_spent) || 0,
    entryCount: Number(row.entry_count) || 0,
    followupCount: Number(row.followup_count) || 0,
    openFollowups: Number(row.open_followups) || 0,
    alertCount: Number(row.alert_count) || 0,
    activeAlertCount: Number(row.active_alert_count) || 0,
    lastEntry: row.last_entry || null,
    meta: row.meta || {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEntry(row) {
  if (!row) return null;
  return {
    id: row.id,
    interventionId: row.intervention_id,
    kind: row.kind,
    body: row.body,
    minutes: row.minutes != null ? Number(row.minutes) : null,
    authorUserId: row.author_user_id,
    authorName: row.author_name || null,
    meta: row.meta || {},
    createdAt: row.created_at,
  };
}

const FOLLOWUP_SELECT = `
  SELECT f.*,
         NULLIF(TRIM(COALESCE(c.name, '')), '') AS client_name,
         ${userNameSql("asg")} AS assignee_name,
         ${userNameSql("crt")} AS created_by_name,
         ${userNameSql("cls")} AS closed_by_name,
         i.seq AS intervention_number,
         i.status AS intervention_status,
         a.title AS alert_title,
         a.status AS alert_status,
         a.meta->>'equipmentName' AS equipment_name
    FROM v_b_supervision_followups f
    LEFT JOIN v_b_clients c ON c.id = f.client_id
    LEFT JOIN v_b_users asg ON asg.id = f.assignee_user_id
    LEFT JOIN v_b_users crt ON crt.id = f.created_by
    LEFT JOIN v_b_users cls ON cls.id = f.closed_by
    LEFT JOIN v_b_supervision_interventions i ON i.id = f.intervention_id
    LEFT JOIN v_b_supervision_alerts a ON a.id = f.alert_id
`;

export function mapFollowup(row) {
  if (!row) return null;
  const dueAt = row.due_at || null;
  return {
    id: row.id,
    interventionId: row.intervention_id,
    interventionNumber: row.intervention_number != null ? Number(row.intervention_number) : null,
    interventionStatus: row.intervention_status || null,
    alertId: row.alert_id,
    alertTitle: row.alert_title || null,
    alertStatus: row.alert_status || null,
    clientId: row.client_id,
    clientName: row.client_name || null,
    equipmentId: row.equipment_id,
    equipmentName: row.equipment_name || null,
    kind: row.kind,
    title: row.title,
    description: row.description || "",
    status: row.status,
    assigneeUserId: row.assignee_user_id,
    assigneeName: row.assignee_name || null,
    dueAt,
    overdue: Boolean(row.status === "open" && dueAt && new Date(dueAt).getTime() < Date.now()),
    linkedTicketId: row.linked_ticket_id || null,
    linkedTicketNumber: row.linked_ticket_number || null,
    createdBy: row.created_by,
    createdByName: row.created_by_name || null,
    closedAt: row.closed_at || null,
    closedByName: row.closed_by_name || null,
    closeNote: row.close_note || null,
    meta: row.meta || {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function insertEntry(
  db,
  { interventionId, kind = "note", body, minutes, authorUserId, meta },
) {
  const result = await db.query(
    `INSERT INTO v_b_supervision_intervention_entries
       (intervention_id, kind, body, minutes, author_user_id, meta)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     RETURNING *`,
    [
      interventionId,
      kind,
      body || null,
      minutes != null && Number.isFinite(Number(minutes)) ? Math.max(0, Math.round(minutes)) : null,
      authorUserId || null,
      JSON.stringify(meta || {}),
    ],
  );
  return result.rows[0];
}

async function getInterventionRow(db, id) {
  if (!isUuid(id)) return null;
  const result = await db.query(`${INTERVENTION_SELECT} WHERE i.id = $1`, [id]);
  return result.rows[0] || null;
}

export async function getSupervisionIntervention(id) {
  await ensureSupervisionAlertsSchema();
  return mapIntervention(await getInterventionRow(pool, id));
}

function broadcastIntervention(intervention, action, actorUserId = null) {
  if (!intervention) return;
  broadcastSupervisionAlertUpdate({
    type: "intervention",
    action,
    intervention,
    actorUserId,
  });
}

function broadcastFollowup(followup, action, actorUserId = null) {
  if (!followup) return;
  broadcastSupervisionAlertUpdate({ type: "followup", action, followup, actorUserId });
}

async function insertAlertEvent(db, { alertId, action, actorUserId, oldStatus, newStatus, note }) {
  await db.query(
    `INSERT INTO v_b_supervision_alert_events
       (alert_id, action, actor_user_id, old_status, new_status, note, meta)
     VALUES ($1, $2, $3, $4, $5, $6, '{}'::jsonb)`,
    [alertId, action, actorUserId || null, oldStatus || null, newStatus || null, note || null],
  );
}

/** Intervention encore ouverte (ou en attente) sur cet équipement. */
export async function findOpenInterventionForEquipment(db, equipmentId) {
  const id = String(equipmentId || "").trim();
  if (!id) return null;
  const result = await db.query(
    `SELECT id, assignee_user_id, status FROM v_b_supervision_interventions
      WHERE equipment_id = $1 AND status IN ('open', 'waiting')
      ORDER BY created_at DESC LIMIT 1`,
    [id],
  );
  return result.rows[0] || null;
}

function alertDisplayTitle(row) {
  const title = String(row?.title || row?.label || "Alerte").trim();
  const meta = row?.meta && typeof row.meta === "object" ? row.meta : {};
  const host = String(meta.equipmentName || meta.hostName || "").trim();
  return host && !title.toLowerCase().includes(host.toLowerCase()) ? `${title} - ${host}` : title;
}

/**
 * « Je prends » : l'alerte rejoint une intervention (celle déjà ouverte sur l'équipement, sinon
 * une nouvelle) et le technicien en devient l'intervenant s'il n'y en a pas.
 */
export async function takeSupervisionAlert({ queueItemId, alertId, actorUserId, note = null }) {
  await ensureSupervisionAlertsSchema();
  const client = await pool.connect();
  let interventionId = null;
  let created = false;
  let alertRowId = null;
  try {
    await client.query("BEGIN");
    const found = await client.query(
      `SELECT * FROM v_b_supervision_alerts
        WHERE ${alertId ? "id = $1::uuid" : "queue_item_id = $1"}
        FOR UPDATE`,
      [alertId || queueItemId],
    );
    const alert = found.rows[0];
    if (!alert) throw httpError(404, "Alert not found");
    if (!ACTIVE_ALERT_STATUSES.includes(alert.status) || alert.deleted_at) {
      throw httpError(409, "Cannot take a closed alert");
    }
    alertRowId = alert.id;

    if (alert.intervention_id) {
      const current = await client.query(
        `SELECT id, status, assignee_user_id FROM v_b_supervision_interventions WHERE id = $1`,
        [alert.intervention_id],
      );
      const row = current.rows[0];
      if (row && row.status !== "closed") interventionId = row.id;
    }
    if (!interventionId) {
      const open = await findOpenInterventionForEquipment(client, alert.equipment_id);
      if (open) interventionId = open.id;
    }
    if (!interventionId) {
      const insert = await client.query(
        `INSERT INTO v_b_supervision_interventions
           (client_id, equipment_id, title, status, assignee_user_id, created_by)
         VALUES ($1, $2, $3, 'open', $4, $4)
         RETURNING id`,
        [
          alert.client_id,
          alert.equipment_id,
          alertDisplayTitle(alert).slice(0, 255),
          actorUserId || null,
        ],
      );
      interventionId = insert.rows[0].id;
      created = true;
    } else {
      await client.query(
        `UPDATE v_b_supervision_interventions
            SET assignee_user_id = COALESCE(assignee_user_id, $2), updated_at = NOW()
          WHERE id = $1`,
        [interventionId, actorUserId || null],
      );
    }

    const alreadyIn = String(alert.intervention_id || "") === String(interventionId);
    await client.query(
      `UPDATE v_b_supervision_alerts
          SET status = 'acked',
              intervention_id = $2,
              acked_at = COALESCE(acked_at, NOW()),
              acked_by = COALESCE(acked_by, $3),
              updated_at = NOW()
        WHERE id = $1`,
      [alert.id, interventionId, actorUserId || null],
    );
    if (!alreadyIn || alert.status === "open") {
      await insertAlertEvent(client, {
        alertId: alert.id,
        action: "acked",
        actorUserId,
        oldStatus: alert.status,
        newStatus: "acked",
        note,
      });
      await insertEntry(client, {
        interventionId,
        kind: "system",
        body: created
          ? `Prise en charge : ${alertDisplayTitle(alert)}`
          : `Alerte rattachée : ${alertDisplayTitle(alert)}`,
        authorUserId: actorUserId,
        meta: { alertId: alert.id },
      });
    }
    if (note && String(note).trim()) {
      await insertEntry(client, {
        interventionId,
        kind: "note",
        body: String(note).trim(),
        authorUserId: actorUserId,
      });
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  const [alerts, intervention] = await Promise.all([
    listSupervisionAlertsByInterventionIds([interventionId]),
    getSupervisionIntervention(interventionId),
  ]);
  const found = alerts.find((a) => String(a.id) === String(alertRowId)) || null;
  const alert = found ? { ...found, intervention } : null;
  if (alert) {
    broadcastSupervisionAlertUpdate({
      type: "alert",
      action: "acked",
      alert,
      event: null,
      actorUserId: actorUserId || null,
    });
  }
  broadcastIntervention(intervention, created ? "created" : "updated", actorUserId);
  return { alert, intervention, created };
}

export async function listSupervisionInterventions({
  status = "active",
  ids = null,
  assigneeUserId = null,
  query = null,
  limit = 200,
} = {}) {
  await ensureSupervisionAlertsSchema();
  const params = [];
  const where = [];
  if (Array.isArray(ids)) {
    const clean = ids.filter(isUuid);
    if (!clean.length) return [];
    params.push(clean);
    where.push(`i.id = ANY($${params.length}::uuid[])`);
  }
  const st = String(status || "active").toLowerCase();
  if (st === "active") where.push(`i.status IN ('open', 'waiting')`);
  else if (INTERVENTION_STATUSES.includes(st)) {
    params.push(st);
    where.push(`i.status = $${params.length}`);
  }
  if (assigneeUserId && isUuid(assigneeUserId)) {
    params.push(assigneeUserId);
    where.push(`i.assignee_user_id = $${params.length}`);
  }
  for (const token of String(query || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)) {
    params.push(`%${token}%`);
    const p = `$${params.length}`;
    where.push(
      `(LOWER(COALESCE(i.title, '')) LIKE ${p} OR LOWER(COALESCE(c.name, '')) LIKE ${p}
        OR i.seq::text LIKE ${p})`,
    );
  }
  params.push(Math.min(Math.max(Number(limit) || 200, 1), 500));
  const result = await pool.query(
    `${INTERVENTION_SELECT}
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY COALESCE(i.closed_at, i.updated_at) DESC
      LIMIT $${params.length}`,
    params,
  );
  return result.rows.map(mapIntervention);
}

/** Interventions par id, pour habiller les alertes de la file. */
export async function mapInterventionsById(ids = []) {
  const unique = [...new Set((ids || []).map((id) => String(id || "")).filter(isUuid))];
  if (!unique.length) return new Map();
  const list = await listSupervisionInterventions({ ids: unique, status: "all", limit: 500 });
  return new Map(list.map((item) => [String(item.id), item]));
}

export async function listInterventionEntries(interventionId) {
  if (!isUuid(interventionId)) return [];
  const result = await pool.query(
    `SELECT e.*, ${userNameSql("u")} AS author_name
       FROM v_b_supervision_intervention_entries e
       LEFT JOIN v_b_users u ON u.id = e.author_user_id
      WHERE e.intervention_id = $1
      ORDER BY e.created_at ASC`,
    [interventionId],
  );
  return result.rows.map(mapEntry);
}

/** Intervention complète : alertes, journal, suites, suggestions de playbook. */
export async function getSupervisionInterventionDetail(id) {
  await ensureSupervisionAlertsSchema();
  const intervention = await getSupervisionIntervention(id);
  if (!intervention) return null;
  const [alerts, entries, followups] = await Promise.all([
    listSupervisionAlertsByInterventionIds([id]),
    listInterventionEntries(id),
    listSupervisionFollowups({ interventionId: id, status: "all" }),
  ]);
  const usedKeys = new Set(followups.map((f) => String(f.meta?.playbookKey || "")).filter(Boolean));
  const suggestions = [];
  for (const alert of alerts) {
    for (const suggestion of suggestFollowupsForAlert(alert)) {
      if (usedKeys.has(suggestion.key)) continue;
      if (suggestions.some((s) => s.key === suggestion.key)) continue;
      suggestions.push({ ...suggestion, alertId: alert.id });
    }
  }
  // « Informer le client » reste disponible, mais après les suggestions propres aux alertes.
  suggestions.sort((a, b) => (a.kind === "client_ticket") - (b.kind === "client_ticket"));
  return { intervention, alerts, entries, followups, suggestions };
}

export async function addInterventionEntry({
  interventionId,
  body,
  minutes = null,
  kind = "note",
  actorUserId,
}) {
  await ensureSupervisionAlertsSchema();
  const text = String(body || "").trim();
  const mins = minutes != null && minutes !== "" ? Number(minutes) : null;
  if (!text && !(mins > 0)) throw httpError(400, "body required");
  const current = await getInterventionRow(pool, interventionId);
  if (!current) throw httpError(404, "Intervention not found");
  const entryKind = kind === "action" ? "action" : "note";
  const row = await insertEntry(pool, {
    interventionId,
    kind: entryKind,
    body: text || null,
    minutes: mins,
    authorUserId: actorUserId,
  });
  await pool.query(`UPDATE v_b_supervision_interventions SET updated_at = NOW() WHERE id = $1`, [
    interventionId,
  ]);
  const intervention = await getSupervisionIntervention(interventionId);
  broadcastIntervention(intervention, "entry", actorUserId);
  const entries = await listInterventionEntries(interventionId);
  return {
    entry: entries.find((e) => String(e.id) === String(row.id)) || mapEntry(row),
    intervention,
  };
}

async function countActiveAlerts(db, interventionId) {
  const result = await db.query(
    `SELECT COUNT(*)::int AS n FROM v_b_supervision_alerts
      WHERE intervention_id = $1 AND deleted_at IS NULL
        AND status = ANY($2::text[])`,
    [interventionId, ACTIVE_ALERT_STATUSES],
  );
  return result.rows[0]?.n || 0;
}

async function closeInterventionRow(db, id, { reason, actorUserId = null, body }) {
  await db.query(
    `UPDATE v_b_supervision_interventions
        SET status = 'closed', close_reason = $2, closed_at = NOW(), closed_by = $3,
            waiting_reason = NULL, updated_at = NOW()
      WHERE id = $1`,
    [id, reason, actorUserId || null],
  );
  await insertEntry(db, { interventionId: id, kind: "system", body, authorUserId: actorUserId });
}

/**
 * Changer l'état d'une intervention (en attente / reprise / close / rouverte) ou son intervenant.
 */
export async function updateSupervisionIntervention({
  id,
  status = null,
  waitingReason = null,
  assigneeUserId,
  title = null,
  actorUserId,
}) {
  await ensureSupervisionAlertsSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query(
      `SELECT * FROM v_b_supervision_interventions WHERE id = $1 FOR UPDATE`,
      [isUuid(id) ? id : null],
    );
    const current = found.rows[0];
    if (!current) throw httpError(404, "Intervention not found");

    if (title != null && String(title).trim()) {
      await client.query(
        `UPDATE v_b_supervision_interventions SET title = $2, updated_at = NOW() WHERE id = $1`,
        [id, String(title).trim().slice(0, 255)],
      );
    }

    if (assigneeUserId !== undefined) {
      const next = assigneeUserId && isUuid(assigneeUserId) ? assigneeUserId : null;
      if (String(next || "") !== String(current.assignee_user_id || "")) {
        await client.query(
          `UPDATE v_b_supervision_interventions SET assignee_user_id = $2, updated_at = NOW() WHERE id = $1`,
          [id, next],
        );
        const named = next
          ? await client.query(
              `SELECT ${userNameSql("u")} AS name FROM v_b_users u WHERE u.id = $1`,
              [next],
            )
          : null;
        await insertEntry(client, {
          interventionId: id,
          kind: "system",
          body: next
            ? `Intervenant : ${named?.rows[0]?.name || "un technicien"}`
            : "Intervention libérée",
          authorUserId: actorUserId,
        });
      }
    }

    const nextStatus = status ? String(status).toLowerCase() : null;
    if (nextStatus && nextStatus !== current.status) {
      if (!INTERVENTION_STATUSES.includes(nextStatus)) throw httpError(400, "Unknown status");
      const active = await countActiveAlerts(client, id);
      if (nextStatus === "waiting") {
        const reason = String(waitingReason || "").trim() || null;
        await client.query(
          `UPDATE v_b_supervision_interventions
              SET status = 'waiting', waiting_reason = $2, closed_at = NULL, closed_by = NULL,
                  close_reason = NULL, updated_at = NOW()
            WHERE id = $1`,
          [id, reason],
        );
        await insertEntry(client, {
          interventionId: id,
          kind: "system",
          body: reason ? `En attente : ${reason}` : "En attente",
          authorUserId: actorUserId,
        });
      } else if (nextStatus === "open") {
        await client.query(
          `UPDATE v_b_supervision_interventions
              SET status = 'open', waiting_reason = NULL, closed_at = NULL, closed_by = NULL,
                  close_reason = NULL,
                  reopened_count = reopened_count + CASE WHEN status = 'closed' THEN 1 ELSE 0 END,
                  updated_at = NOW()
            WHERE id = $1`,
          [id],
        );
        await insertEntry(client, {
          interventionId: id,
          kind: "system",
          body: current.status === "closed" ? "Intervention rouverte" : "Reprise de l'intervention",
          authorUserId: actorUserId,
        });
        // Plus rien n'attend et les alertes sont déjà revenues à la normale : on clôt.
        if (current.status === "waiting" && active === 0) {
          await closeInterventionRow(client, id, {
            reason: "alerts_resolved",
            actorUserId,
            body: "Alertes revenues à la normale : intervention close.",
          });
        }
      } else if (nextStatus === "closed") {
        if (active > 0) {
          throw httpError(
            409,
            "Des alertes de cette intervention sont encore actives. Elles se résolvent quand l'outil de supervision ne les signale plus ; mettez-les en pause si besoin.",
          );
        }
        await closeInterventionRow(client, id, {
          reason: "manual",
          actorUserId,
          body: "Intervention close",
        });
      }
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  const intervention = await getSupervisionIntervention(id);
  broadcastIntervention(intervention, "updated", actorUserId);
  return { intervention };
}

/**
 * Après résolution automatique d'alertes : une intervention dont plus aucune alerte n'est
 * active se ferme seule, sauf si elle est en attente.
 */
export async function onSupervisionAlertsClosed(rows = []) {
  const ids = [
    ...new Set(
      (Array.isArray(rows) ? rows : [])
        .map((row) => String(row?.intervention_id || row?.interventionId || ""))
        .filter(isUuid),
    ),
  ];
  for (const id of ids) {
    try {
      const client = await pool.connect();
      let changed = false;
      try {
        await client.query("BEGIN");
        const found = await client.query(
          `SELECT * FROM v_b_supervision_interventions WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const current = found.rows[0];
        if (current && current.status !== "closed") {
          const active = await countActiveAlerts(client, id);
          if (active === 0) {
            if (current.status === "open") {
              await closeInterventionRow(client, id, {
                reason: "alerts_resolved",
                body: "Toutes les alertes sont revenues à la normale : intervention close automatiquement.",
              });
            } else {
              await insertEntry(client, {
                interventionId: id,
                kind: "system",
                body: "Toutes les alertes sont revenues à la normale. L'intervention reste en attente.",
              });
              await client.query(
                `UPDATE v_b_supervision_interventions SET updated_at = NOW() WHERE id = $1`,
                [id],
              );
            }
            changed = true;
          }
        }
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
      if (changed) broadcastIntervention(await getSupervisionIntervention(id), "updated");
    } catch (err) {
      console.warn("[supervision-interventions] auto-close:", err?.message || err);
    }
  }
}

/**
 * Une alerte revient. Renvoie l'intervention à laquelle elle reste rattachée (rouverte si
 * elle a été close il y a moins de 24 h), ou null si elle repart « à prendre ».
 * Appelée dans la transaction de réouverture de l'alerte.
 */
export async function interventionForRecurringAlert(db, alertRow) {
  const id = alertRow?.intervention_id ? String(alertRow.intervention_id) : null;
  if (id && isUuid(id)) {
    const found = await db.query(
      `SELECT id, status, closed_at, assignee_user_id FROM v_b_supervision_interventions WHERE id = $1`,
      [id],
    );
    const current = found.rows[0];
    if (current) {
      if (current.status !== "closed") {
        await insertEntry(db, {
          interventionId: id,
          kind: "system",
          body: `L'alerte est revenue : ${alertDisplayTitle(alertRow)}`,
        });
        await db.query(
          `UPDATE v_b_supervision_interventions SET updated_at = NOW() WHERE id = $1`,
          [id],
        );
        return { id, assigneeUserId: current.assignee_user_id, reopened: false };
      }
      const closedMs = current.closed_at ? new Date(current.closed_at).getTime() : 0;
      if (closedMs && Date.now() - closedMs < INTERVENTION_REOPEN_WINDOW_MS) {
        await db.query(
          `UPDATE v_b_supervision_interventions
              SET status = 'open', closed_at = NULL, closed_by = NULL, close_reason = NULL,
                  reopened_count = reopened_count + 1, updated_at = NOW()
            WHERE id = $1`,
          [id],
        );
        await insertEntry(db, {
          interventionId: id,
          kind: "system",
          body: `L'alerte est revenue, intervention rouverte : ${alertDisplayTitle(alertRow)}`,
        });
        return { id, assigneeUserId: current.assignee_user_id, reopened: true };
      }
    }
  }
  const open = await findOpenInterventionForEquipment(db, alertRow?.equipment_id);
  if (open) {
    await insertEntry(db, {
      interventionId: open.id,
      kind: "system",
      body: `Alerte rattachée : ${alertDisplayTitle(alertRow)}`,
    });
    return { id: open.id, assigneeUserId: open.assignee_user_id, reopened: false };
  }
  return null;
}

/** Nouvelle alerte sur un équipement déjà en intervention : elle la rejoint. */
export async function interventionForNewAlert(db, alertRow) {
  const open = await findOpenInterventionForEquipment(db, alertRow?.equipment_id);
  if (!open) return null;
  await insertEntry(db, {
    interventionId: open.id,
    kind: "system",
    body: `Nouvelle alerte rattachée : ${alertDisplayTitle(alertRow)}`,
  });
  await db.query(`UPDATE v_b_supervision_interventions SET updated_at = NOW() WHERE id = $1`, [
    open.id,
  ]);
  return { id: open.id, assigneeUserId: open.assignee_user_id };
}

/* ------------------------------------------------------------------ suites */

function parseDue(value) {
  if (value == null || value === "") return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Les suites « ticket client » se terminent quand leur ticket est fermé. */
async function syncClientTicketFollowups() {
  try {
    const result = await pool.query(
      `UPDATE v_b_supervision_followups f
          SET status = 'done', closed_at = NOW(), close_note = 'Ticket fermé', updated_at = NOW()
         FROM v_b_tickets t
        WHERE f.status = 'open'
          AND f.kind = 'client_ticket'
          AND f.linked_ticket_id IS NOT NULL
          AND f.linked_ticket_id ~* '^[0-9a-f-]{36}$'
          AND t.id = f.linked_ticket_id::uuid
          AND LOWER(COALESCE(t.status, '')) IN ('resolved', 'closed')
        RETURNING f.id`,
    );
    return result.rowCount || 0;
  } catch (err) {
    console.warn("[supervision-followups] ticket sync:", err?.message || err);
    return 0;
  }
}

export async function listSupervisionFollowups({
  status = "open",
  interventionId = null,
  assigneeUserId = null,
  clientId = null,
  equipmentId = null,
  query = null,
  limit = 300,
} = {}) {
  await ensureSupervisionAlertsSchema();
  await syncClientTicketFollowups();
  const params = [];
  const where = [];
  const st = String(status || "open").toLowerCase();
  if (st === "open") where.push(`f.status = 'open'`);
  else if (st === "closed") where.push(`f.status IN ('done', 'cancelled')`);
  else if (FOLLOWUP_STATUSES.includes(st)) {
    params.push(st);
    where.push(`f.status = $${params.length}`);
  }
  if (interventionId) {
    if (!isUuid(interventionId)) return [];
    params.push(interventionId);
    where.push(`f.intervention_id = $${params.length}`);
  }
  if (assigneeUserId && isUuid(assigneeUserId)) {
    params.push(assigneeUserId);
    where.push(`f.assignee_user_id = $${params.length}`);
  }
  if (clientId != null && clientId !== "") {
    params.push(Number(clientId));
    where.push(`f.client_id = $${params.length}`);
  }
  if (equipmentId) {
    params.push(String(equipmentId));
    where.push(`f.equipment_id = $${params.length}`);
  }
  for (const token of String(query || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)) {
    params.push(`%${token}%`);
    const p = `$${params.length}`;
    where.push(
      `(LOWER(COALESCE(f.title, '')) LIKE ${p} OR LOWER(COALESCE(f.description, '')) LIKE ${p}
        OR LOWER(COALESCE(c.name, '')) LIKE ${p} OR LOWER(COALESCE(a.title, '')) LIKE ${p}
        OR LOWER(COALESCE(a.meta->>'equipmentName', '')) LIKE ${p})`,
    );
  }
  params.push(Math.min(Math.max(Number(limit) || 300, 1), 500));
  const order =
    st === "open"
      ? "ORDER BY f.due_at ASC NULLS LAST, f.created_at ASC"
      : "ORDER BY COALESCE(f.closed_at, f.updated_at) DESC";
  const result = await pool.query(
    `${FOLLOWUP_SELECT}
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ${order}
      LIMIT $${params.length}`,
    params,
  );
  return result.rows.map(mapFollowup);
}

async function getFollowup(id) {
  if (!isUuid(id)) return null;
  const result = await pool.query(`${FOLLOWUP_SELECT} WHERE f.id = $1`, [id]);
  return mapFollowup(result.rows[0]);
}

const FOLLOWUP_KIND_LABELS = {
  task: "Tâche",
  quote: "Demande de devis",
  client_ticket: "Ticket client",
  watch: "À surveiller",
};

export async function createSupervisionFollowup({
  interventionId = null,
  alertId = null,
  kind,
  title,
  description = null,
  dueAt = null,
  assigneeUserId = null,
  linkedTicketId = null,
  linkedTicketNumber = null,
  playbookKey = null,
  actorUserId,
}) {
  await ensureSupervisionAlertsSchema();
  if (!FOLLOWUP_KINDS.includes(kind)) throw httpError(400, "Unknown follow-up kind");
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) throw httpError(400, "title required");

  let resolvedInterventionId = isUuid(interventionId) ? interventionId : null;
  let alertRow = null;
  if (alertId && isUuid(alertId)) {
    const found = await pool.query(`SELECT * FROM v_b_supervision_alerts WHERE id = $1`, [alertId]);
    alertRow = found.rows[0] || null;
  }
  // Une suite lancée depuis une alerte non prise vaut prise en charge.
  if (!resolvedInterventionId && alertRow) {
    if (alertRow.intervention_id) resolvedInterventionId = alertRow.intervention_id;
    else if (ACTIVE_ALERT_STATUSES.includes(alertRow.status)) {
      const taken = await takeSupervisionAlert({ alertId: alertRow.id, actorUserId });
      resolvedInterventionId = taken.intervention?.id || null;
    }
  }
  let intervention = null;
  if (resolvedInterventionId) {
    intervention = await getInterventionRow(pool, resolvedInterventionId);
    if (!intervention) throw httpError(404, "Intervention not found");
  }

  const result = await pool.query(
    `INSERT INTO v_b_supervision_followups
       (intervention_id, alert_id, client_id, equipment_id, kind, title, description, status,
        assignee_user_id, due_at, linked_ticket_id, linked_ticket_number, created_by, meta)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8, $9, $10, $11, $12, $13::jsonb)
     RETURNING id`,
    [
      resolvedInterventionId,
      alertRow?.id || null,
      intervention?.client_id ?? alertRow?.client_id ?? null,
      intervention?.equipment_id ?? alertRow?.equipment_id ?? null,
      kind,
      cleanTitle.slice(0, 255),
      description ? String(description) : null,
      isUuid(assigneeUserId) ? assigneeUserId : actorUserId || null,
      parseDue(dueAt),
      linkedTicketId ? String(linkedTicketId) : null,
      linkedTicketNumber != null && linkedTicketNumber !== "" ? String(linkedTicketNumber) : null,
      actorUserId || null,
      JSON.stringify(playbookKey ? { playbookKey: String(playbookKey) } : {}),
    ],
  );
  const id = result.rows[0].id;
  if (resolvedInterventionId) {
    await insertEntry(pool, {
      interventionId: resolvedInterventionId,
      kind: "system",
      body: `Suite créée (${FOLLOWUP_KIND_LABELS[kind]}) : ${cleanTitle}`,
      authorUserId: actorUserId,
      meta: { followupId: id },
    });
    await pool.query(`UPDATE v_b_supervision_interventions SET updated_at = NOW() WHERE id = $1`, [
      resolvedInterventionId,
    ]);
  }
  const followup = await getFollowup(id);
  broadcastFollowup(followup, "created", actorUserId);
  if (resolvedInterventionId) {
    broadcastIntervention(await getSupervisionIntervention(resolvedInterventionId), "updated");
  }
  return { followup };
}

export async function updateSupervisionFollowup({
  id,
  status,
  title,
  description,
  dueAt,
  assigneeUserId,
  closeNote,
  linkedTicketId,
  linkedTicketNumber,
  actorUserId,
}) {
  await ensureSupervisionAlertsSchema();
  const current = await getFollowup(id);
  if (!current) throw httpError(404, "Follow-up not found");
  const sets = [];
  const values = [id];
  const set = (col, val) => {
    values.push(val);
    sets.push(`${col} = $${values.length}`);
  };
  if (title !== undefined && String(title || "").trim())
    set("title", String(title).trim().slice(0, 255));
  if (description !== undefined) set("description", description ? String(description) : null);
  if (dueAt !== undefined) set("due_at", parseDue(dueAt));
  if (assigneeUserId !== undefined)
    set("assignee_user_id", isUuid(assigneeUserId) ? assigneeUserId : null);
  if (linkedTicketId !== undefined)
    set("linked_ticket_id", linkedTicketId ? String(linkedTicketId) : null);
  if (linkedTicketNumber !== undefined)
    set("linked_ticket_number", linkedTicketNumber != null ? String(linkedTicketNumber) : null);
  let closing = false;
  if (status !== undefined && status !== current.status) {
    if (!FOLLOWUP_STATUSES.includes(status)) throw httpError(400, "Unknown status");
    set("status", status);
    if (status === "open") {
      sets.push("closed_at = NULL", "closed_by = NULL", "close_note = NULL");
    } else {
      closing = true;
      sets.push("closed_at = NOW()");
      set("closed_by", actorUserId || null);
      set("close_note", closeNote ? String(closeNote).trim() : null);
    }
  }
  if (!sets.length) return { followup: current };
  sets.push("updated_at = NOW()");
  await pool.query(`UPDATE v_b_supervision_followups SET ${sets.join(", ")} WHERE id = $1`, values);
  if (closing && current.interventionId) {
    await insertEntry(pool, {
      interventionId: current.interventionId,
      kind: "system",
      body: `Suite ${status === "done" ? "terminée" : "annulée"} : ${current.title}${
        closeNote ? ` - ${String(closeNote).trim()}` : ""
      }`,
      authorUserId: actorUserId,
      meta: { followupId: id },
    });
  }
  const followup = await getFollowup(id);
  broadcastFollowup(followup, "updated", actorUserId);
  return { followup };
}

/** Compteurs pour les onglets : suites ouvertes, et celles qui me concernent ou sont échues. */
export async function countOpenFollowups(userId = null) {
  await ensureSupervisionAlertsSchema();
  const result = await pool.query(
    `SELECT COUNT(*)::int AS open,
            COUNT(*) FILTER (WHERE due_at IS NOT NULL AND due_at < NOW())::int AS overdue,
            COUNT(*) FILTER (WHERE assignee_user_id = $1)::int AS mine
       FROM v_b_supervision_followups WHERE status = 'open'`,
    [isUuid(userId) ? userId : null],
  );
  return result.rows[0] || { open: 0, overdue: 0, mine: 0 };
}
