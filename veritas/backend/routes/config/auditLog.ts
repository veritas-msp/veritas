import express from "express";
import type { Request, Response } from "express";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import {
  AUDIT_RETENTION_CHOICES,
  auditEntriesToCsv,
  exportAuditEntries,
  getAuditEntry,
  getAuditFacets,
  getAuditLogStats,
  getAuditRetentionDays,
  listAuditEntries,
  normalizeRetentionDays,
  parseAuditFilters,
  setAuditRetentionDays,
} from "../../services/platform/auditLog.ts";

/** Administration › Journal des modifications. */
const router = express.Router();
const guard = [verifyJWT, requirePermission("admin_panel.audit_log")];

function fail(res: Response, err: unknown, what: string) {
  console.error(`[audit-log] ${what}:`, (err as Error)?.message || err);
  res.status(500).json({ error: "Unable to read the audit log." });
}

router.get("/", ...guard, async (req: Request, res: Response) => {
  try {
    const query = req.query as Record<string, unknown>;
    const result = await listAuditEntries(parseAuditFilters(query), {
      page: Number(query.page),
      pageSize: Number(query.pageSize),
    });
    res.json(result);
  } catch (err) {
    fail(res, err, "list");
  }
});

router.get("/facets", ...guard, async (_req: Request, res: Response) => {
  try {
    res.json(await getAuditFacets());
  } catch (err) {
    fail(res, err, "facets");
  }
});

router.get("/settings", ...guard, async (_req: Request, res: Response) => {
  try {
    const [retentionDays, stats] = await Promise.all([getAuditRetentionDays(), getAuditLogStats()]);
    res.json({ retentionDays, retentionChoices: AUDIT_RETENTION_CHOICES, ...stats });
  } catch (err) {
    fail(res, err, "settings");
  }
});

router.put("/settings", ...guard, async (req: Request, res: Response) => {
  const days = normalizeRetentionDays((req.body as Record<string, unknown>)?.retentionDays);
  if (days === null) {
    res.status(400).json({ error: "Invalid retention." });
    return;
  }
  try {
    await setAuditRetentionDays(days);
    res.json({ retentionDays: days });
  } catch (err) {
    fail(res, err, "save settings");
  }
});

router.get("/export.csv", ...guard, async (req: Request, res: Response) => {
  try {
    const entries = await exportAuditEntries(
      parseAuditFilters(req.query as Record<string, unknown>),
    );
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="veritas-audit-${stamp}.csv"`);
    res.send(auditEntriesToCsv(entries));
  } catch (err) {
    fail(res, err, "export");
  }
});

router.get("/:id", ...guard, async (req: Request, res: Response) => {
  try {
    const result = await getAuditEntry(String(req.params.id));
    if (!result) {
      res.status(404).json({ error: "Entry not found." });
      return;
    }
    res.json(result);
  } catch (err) {
    fail(res, err, "entry");
  }
});

export default router;
