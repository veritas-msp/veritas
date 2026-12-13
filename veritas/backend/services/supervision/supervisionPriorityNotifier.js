/**
 * Prévient l'équipe de supervision quand un client en période de priorité lève une alerte :
 * une notification dans l'appli (cloche) pour chaque utilisateur qui voit la supervision,
 * avec le motif et la consigne. L'info ne dépend plus de qui était au bureau le matin.
 */
import { pool } from "../../database/db.js";
import { loadActivePrioritiesByClientIds } from "../../utils/clients/clientPriority.js";
import { userHasAnyPermission } from "../auth/permissionService.ts";
import { loadUserInAppPreferences } from "../notifications/userNotificationService.js";

const PRIORITY_ALERT_NOTIFICATION_TYPE = "supervision_priority_alert";
const SUPERVISION_KEYS = ["supervision.view", "supervision.manage"];

/** Utilisateurs internes actifs qui ont accès au centre de supervision. */
async function listSupervisionRecipientIds() {
  const result = await pool.query(
    `SELECT id, role, profile
       FROM v_b_users
      WHERE COALESCE(is_active, true) = true
        AND client_id IS NULL
        AND contact_id IS NULL`,
  );
  const ids = [];
  for (const row of result.rows) {
    const allowed = await userHasAnyPermission(
      { id: row.id, role: row.role, profile: row.profile },
      SUPERVISION_KEYS,
    ).catch(() => false);
    if (allowed) ids.push(String(row.id));
  }
  return ids;
}

/** L'utilisateur peut couper cette notification dans ses préférences ; sinon elle passe. */
async function wantsPriorityNotification(userId) {
  const prefs = await loadUserInAppPreferences(userId).catch(() => null);
  if (!prefs) return true;
  if (prefs.events?.[PRIORITY_ALERT_NOTIFICATION_TYPE]?.enabled === false) return false;
  return true;
}

export function buildPriorityAlertNotification(alert, priority) {
  const clientName = alert?.clientName || priority?.clientName || "Client";
  const what = [alert?.meta?.equipmentName, alert?.title || alert?.label]
    .filter(Boolean)
    .join(" · ");
  const title = `Client prioritaire (${priority?.reason || "priorité"}) : ${clientName}`;
  const body = [what, priority?.instructions ? `Consigne : ${priority.instructions}` : null]
    .filter(Boolean)
    .join("\n");
  return {
    type: PRIORITY_ALERT_NOTIFICATION_TYPE,
    title: title.slice(0, 250),
    body: body || null,
    payload: {
      alertId: alert?.id || null,
      queueItemId: alert?.queueItemId || null,
      clientId: alert?.clientId != null ? String(alert.clientId) : null,
      clientName,
      severity: alert?.severity || null,
      reason: priority?.reason || null,
      href: "/supervision",
    },
  };
}

/**
 * Pour chaque nouvelle alerte d'un client prioritaire, notifie l'équipe. Les alertes
 * d'information (fin de garantie…) ne dérangent personne.
 */
export async function notifyPriorityAlertsArrived(alerts = []) {
  const list = (Array.isArray(alerts) ? alerts : []).filter(
    (alert) => alert && alert.clientId != null && !alert.parentAlertId && alert.severity !== "info",
  );
  if (!list.length) return 0;
  const priorities = await loadActivePrioritiesByClientIds(list.map((a) => a.clientId));
  const concerned = list.filter((alert) => priorities.has(String(alert.clientId)));
  if (!concerned.length) return 0;

  const recipients = [];
  for (const userId of await listSupervisionRecipientIds()) {
    if (await wantsPriorityNotification(userId)) recipients.push(userId);
  }
  if (!recipients.length) return 0;

  let sent = 0;
  for (const alert of concerned) {
    const notification = buildPriorityAlertNotification(
      alert,
      priorities.get(String(alert.clientId)),
    );
    for (const userId of recipients) {
      await pool.query(
        `INSERT INTO v_b_user_notifications
           (user_id, type, title, body, ticket_id, comment_id, payload, created_at)
         VALUES ($1, $2, $3, $4, NULL, NULL, $5::jsonb, NOW())`,
        [
          userId,
          notification.type,
          notification.title,
          notification.body,
          JSON.stringify(notification.payload),
        ],
      );
      sent += 1;
    }
  }
  return sent;
}

/** Sans jamais bloquer ni faire échouer l'arrivée de l'alerte. */
export function notifyPriorityAlertsArrivedInBackground(alerts) {
  notifyPriorityAlertsArrived(alerts).catch((err) =>
    console.warn("[supervision-priority] notification:", err?.message || err),
  );
}
