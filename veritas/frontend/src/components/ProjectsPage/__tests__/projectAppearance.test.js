import { describe, expect, it } from "vitest";
import {
  collectProjectCategories,
  DEFAULT_PROJECT_ICON,
  filterProjectsByAppearance,
  NO_CATEGORY,
  projectIcon,
} from "../projectAppearance";
import { buildGroupedEntries } from "../ProjectsTable";
import { getProjectsCopy } from "../projectsI18n";

const copy = getProjectsCopy("fr");
const projects = [
  { id: 1, name: "A", color: "teal", category: "Infra", client_name: "PSI", status: "en_cours" },
  { id: 2, name: "B", color: "red", category: "infra ", client_name: "ACME", status: "termine" },
  { id: 3, name: "C", color: "", category: "Microsoft 365", client_name: "PSI" },
  { id: 4, name: "D", color: "unknown", category: null, icon: "mdi:server" },
];

describe("project appearance", () => {
  it("falls back to the default icon", () => {
    expect(projectIcon(projects[0])).toBe(DEFAULT_PROJECT_ICON);
    expect(projectIcon(projects[3])).toBe("mdi:server");
  });

  it("collects categories case-insensitively, most used first", () => {
    expect(collectProjectCategories(projects)).toEqual([
      { name: "Infra", count: 2 },
      { name: "Microsoft 365", count: 1 },
    ]);
  });

  it("filters on colour and category", () => {
    const ids = (list) => list.map((project) => project.id);
    expect(ids(filterProjectsByAppearance(projects, { color: "teal" }))).toEqual([1]);
    expect(ids(filterProjectsByAppearance(projects, { color: "none" }))).toEqual([3, 4]);
    expect(ids(filterProjectsByAppearance(projects, { category: "INFRA" }))).toEqual([1, 2]);
    expect(ids(filterProjectsByAppearance(projects, { category: NO_CATEGORY }))).toEqual([4]);
    expect(ids(filterProjectsByAppearance(projects, { color: "red", category: "Infra" }))).toEqual([
      2,
    ]);
  });

  it("groups by category with the uncategorized group last", () => {
    const entries = buildGroupedEntries(projects, { groupBy: "category", copy });
    const shape = entries.map((entry) =>
      entry.type === "group" ? `[${entry.group.label}:${entry.count}]` : entry.project.name,
    );
    expect(shape).toEqual([
      "[Infra:2]",
      "A",
      "B",
      "[Microsoft 365:1]",
      "C",
      `[${copy.list.groups.noCategory}:1]`,
      "D",
    ]);
  });

  it("groups by colour in palette order and keeps collapsed headers", () => {
    const entries = buildGroupedEntries(projects, {
      groupBy: "color",
      copy,
      collapsed: new Set(["k:"]),
    });
    expect(
      entries.map((entry) => (entry.type === "group" ? entry.group.key : entry.project.id)),
    ).toEqual(["k:teal", 1, "k:red", 2, "k:"]);
  });
});
