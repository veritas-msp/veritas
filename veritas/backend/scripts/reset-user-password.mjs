/**
 * Réinitialise le mot de passe d'un compte Veritas directement en base (accès perdu,
 * envoi d'e-mails non configuré). À lancer sur le serveur, dans un terminal :
 *
 *   node scripts/reset-user-password.mjs              liste les comptes (e-mail, rôle)
 *   node scripts/reset-user-password.mjs <email>      demande le nouveau mot de passe
 *
 * Le mot de passe est saisi sans s'afficher et n'apparaît ni dans l'historique du
 * terminal ni dans les journaux.
 */
import readline from "node:readline";
import bcrypt from "bcrypt";
import { closeDBConnections, initDBConnection, pool } from "../database/db.js";
import { validateStrongPassword } from "../utils/auth/passwordPolicy.js";

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let muted = false;
    rl._writeToOutput = (text) => {
      if (!muted) rl.output.write(text);
    };
    rl.question(question, (answer) => {
      rl.output.write("\n");
      rl.close();
      resolve(answer);
    });
    muted = true;
  });
}

async function main() {
  await initDBConnection();
  const email = String(process.argv[2] || "")
    .trim()
    .toLowerCase();

  if (!email) {
    const { rows } = await pool.query(
      "SELECT email, username, role FROM v_b_users ORDER BY role, email",
    );
    if (!rows.length) {
      console.log("Aucun compte en base.");
      return;
    }
    console.log("Comptes :");
    rows.forEach((row) => {
      console.log(`  ${row.email}  (${row.role || "?"}${row.username ? `, ${row.username}` : ""})`);
    });
    console.log(
      "\nRelancez avec l'e-mail du compte : node scripts/reset-user-password.mjs <email>",
    );
    return;
  }

  const { rows } = await pool.query(
    "SELECT id, email, COALESCE(mfa_enabled, false) AS mfa_enabled FROM v_b_users WHERE LOWER(email) = $1",
    [email],
  );
  if (!rows.length) {
    console.error(`Aucun compte avec l'e-mail ${email}.`);
    process.exitCode = 1;
    return;
  }
  const user = rows[0];

  const password = await askHidden("Nouveau mot de passe : ");
  if (!validateStrongPassword(password)) {
    console.error(
      "Mot de passe trop faible : au moins 12 caractères, avec majuscule, minuscule, chiffre et caractère spécial.",
    );
    process.exitCode = 1;
    return;
  }
  const confirm = await askHidden("Confirmez : ");
  if (confirm !== password) {
    console.error("Les deux saisies ne correspondent pas. Rien n'a été changé.");
    process.exitCode = 1;
    return;
  }

  const hash = await bcrypt.hash(password, 12);
  await pool.query(
    "UPDATE v_b_users SET password_hash = $1, password_pending = false WHERE id = $2",
    [hash, user.id],
  );
  console.log(`Mot de passe de ${user.email} mis à jour.`);
  if (user.mfa_enabled) {
    console.log(
      "Ce compte a la double authentification : le code de votre application reste demandé.",
    );
  }
}

main()
  .catch((error) => {
    console.error("Échec :", error.message);
    process.exitCode = 1;
  })
  .finally(() => closeDBConnections().catch(() => {}));
