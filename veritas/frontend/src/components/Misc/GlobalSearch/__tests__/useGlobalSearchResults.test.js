import { describe, expect, it } from "vitest";
import { groupSearchResults, isGlobalSearchQueryReady } from "../useGlobalSearchResults";

describe("isGlobalSearchQueryReady", () => {
  it("accepts two characters or a one-digit ticket number", () => {
    expect(isGlobalSearchQueryReady("ab")).toBe(true);
    expect(isGlobalSearchQueryReady("#9")).toBe(true);
    expect(isGlobalSearchQueryReady(" 9 ")).toBe(true);
    expect(isGlobalSearchQueryReady("a")).toBe(false);
    expect(isGlobalSearchQueryReady("0")).toBe(false);
    expect(isGlobalSearchQueryReady("")).toBe(false);
  });
});

describe("groupSearchResults", () => {
  const client = { id: "client:1", type: "client" };
  const contact = { id: "contact:1", type: "contact" };
  const other = { id: "ticket:b", type: "ticket" };
  const exact = { id: "ticket:a", type: "ticket", exactMatch: true };
  const sales = { id: "ticket_sales:c", type: "ticket_sales" };

  it("keeps the usual type order without an exact match", () => {
    const groups = groupSearchResults([sales, other, contact, client]);
    expect(groups.map((g) => g.type)).toEqual(["client", "contact", "ticket", "ticket_sales"]);
  });

  it("puts the group of the ticket whose number was typed first, that ticket on top", () => {
    const groups = groupSearchResults([client, contact, other, exact, sales]);
    expect(groups.map((g) => g.type)).toEqual(["ticket", "client", "contact", "ticket_sales"]);
    expect(groups[0].items.map((item) => item.id)).toEqual(["ticket:a", "ticket:b"]);
  });
});
