import { pool } from "../../database/db.js";

/**
 * Date de dernière connexion (Administration › Utilisateurs, profil, portail client) : posée à
 * chaque connexion réussie, agents comme contacts du portail. Ni le rafraîchissement d'une session
 * ni une prise de contrôle (« se connecter en tant que ») ne comptent comme une connexion.
 */
export async function touchLastLogin(userId) {
  if (!userId) return;
  try {
    await pool.query("UPDATE v_b_users SET last_login_at = NOW() WHERE id = $1", [userId]);
  } catch (err) {
    console.warn("[auth] last_login_at update failed:", err?.message || err);
  }
}
