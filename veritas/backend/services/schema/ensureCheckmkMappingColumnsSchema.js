import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "../../database/db.js";
import { canRunAutoSchemaMigrations } from "../../utils/platform/setupState.js";
import { adaptMigrationSql } from "../../utils/schema/migrationSql.js";
import { CHECKMK_COLUMNS_PATCH_TABLES } from "../../utils/supervision/checkmkMappableFamilies.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..", "..");
const MIGRATION_FILE = "schema/patches/20261213_checkmk_mapping_all_families.sql";
let ensured = false;
let ensurePromise = null;

/** Tables existantes du patch auxquelles il manque encore la colonne checkmk_host_name. */
async function tablesMissingColumns(client) {
  const result = await client.query(
    `SELECT t.table_name
       FROM information_schema.tables t
      WHERE t.table_schema = 'public'
        AND t.table_name = ANY($1::text[])
        AND NOT EXISTS (
          SELECT 1 FROM information_schema.columns c
           WHERE c.table_schema = 'public'
             AND c.table_name = t.table_name
             AND c.column_name = 'checkmk_host_name'
        )`,
    [CHECKMK_COLUMNS_PATCH_TABLES],
  );
  return result.rows.map((row) => row.table_name);
}

/** Ajoute les colonnes checkmk_* aux ordinateurs, accès internet et familles personnalisées. */
export async function ensureCheckmkMappingColumnsSchema() {
  if (ensured) return true;
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    let client;
    try {
      client = await pool.connect();
      if ((await tablesMissingColumns(client)).length === 0) {
        ensured = true;
        return true;
      }
      if (!(await canRunAutoSchemaMigrations())) return false;
      const filePath = path.join(root, MIGRATION_FILE);
      if (!fs.existsSync(filePath)) {
        console.warn("[checkmk-mapping-columns] Migration file not found:", MIGRATION_FILE);
        return false;
      }
      const userResult = await client.query("SELECT current_user");
      const dbUser = userResult.rows[0]?.current_user || "postgres";
      await client.query(adaptMigrationSql(fs.readFileSync(filePath, "utf8"), dbUser));
      ensured = (await tablesMissingColumns(client)).length === 0;
      return ensured;
    } catch (err) {
      console.error("[checkmk-mapping-columns] Migration failed:", err.message);
      return false;
    } finally {
      client?.release();
    }
  })();
  try {
    return await ensurePromise;
  } finally {
    if (!ensured) ensurePromise = null;
  }
}
