import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../database/db.js", () => ({ pool: { query } }));
vi.mock("../services/auth/permissionService.ts", () => ({
  userHasAnyPermission: vi.fn(async (_user, perms: string[]) => perms.includes("tickets.view")),
}));
vi.mock("../utils/platform/edition.js", () => ({ isCommunity: () => true }));
vi.mock("../services/knowledge/knowledgeArticlesService.js", () => ({
  listKnowledgeArticles: vi.fn(async () => []),
}));

const { parseTicketNumberQuery, runGlobalSearch } =
  await import("../services/globalSearchService.js");

const agent = { id: 1, role: "technicien" };

describe("parseTicketNumberQuery", () => {
  it.each([
    ["16", "16"],
    ["#16", "16"],
    ["# 16", "16"],
    ["n°16", "16"],
    ["N° 16", "16"],
    ["no. 16", "16"],
    ["Numéro 16", "16"],
    ["ticket 16", "16"],
    ["Ticket #16", "16"],
    ["prestation #9", "9"],
    ["  9  ", "9"],
    ["007", "7"],
  ])("reads %j as ticket %s", (input, expected) => {
    expect(parseTicketNumberQuery(input)).toBe(expected);
  });

  it.each(["", "#", "0", "#000", "NAS", "16 NAS", "Windows 11", "1234567890123456", "-16"])(
    "ignores %j",
    (input) => {
      expect(parseTicketNumberQuery(input)).toBeNull();
    },
  );
});

describe("runGlobalSearch by ticket number", () => {
  beforeEach(() => {
    query.mockReset();
  });

  it("matches the exact number for « #16 », lists it first and flags it", async () => {
    query.mockResolvedValueOnce({
      rows: [
        { id: "a", ticket_number: "16", title: "Partage du NAS lent", status: "open" },
        { id: "b", ticket_number: "116", title: "Imprimante", status: "open" },
      ],
    });
    const { results } = await runGlobalSearch(agent, "#16");
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).toContain("OR t.ticket_number = $3::bigint");
    expect(sql).toMatch(/ORDER BY \(t\.ticket_number = \$3::bigint\) DESC NULLS LAST/);
    expect(params).toEqual(["%#16%", 8, "16"]);
    expect(results.map((r) => [r.id, Boolean((r as { exactMatch?: boolean }).exactMatch)])).toEqual(
      [
        ["ticket:a", true],
        ["ticket:b", false],
      ],
    );
  });

  it("looks up only that ticket for a one-digit query", async () => {
    query.mockResolvedValueOnce({
      rows: [{ id: "c", ticket_number: "9", title: "Nouveau poste", status: "open" }],
    });
    const { results } = await runGlobalSearch(agent, "9");
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).toContain("t.ticket_number = $1::bigint");
    expect(sql).not.toContain("LIKE $1");
    expect(params).toEqual(["9", 8]);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ id: "ticket:c", exactMatch: true });
  });

  it("keeps the plain text search for other queries", async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await runGlobalSearch(agent, "NAS");
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).not.toContain("$3");
    expect(params).toEqual(["%nas%", 8]);
  });

  it("still refuses a one-letter query", async () => {
    expect(await runGlobalSearch(agent, "a")).toEqual({ query: "a", results: [] });
    expect(query).not.toHaveBeenCalled();
  });
});
