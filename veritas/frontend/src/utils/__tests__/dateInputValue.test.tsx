import { describe, expect, it } from "vitest";
import { toDateInputValue } from "../dateInputValue";

describe("toDateInputValue", () => {
  it("keeps a plain SQL date as is", () => {
    expect(toDateInputValue("2026-11-01")).toBe("2026-11-01");
  });

  it("reads an API timestamp in the user's time zone, not in UTC", () => {
    // Local midnight on 1 November, whatever the test machine's zone.
    const localMidnight = new Date(2026, 10, 1).toISOString();
    expect(toDateInputValue(localMidnight)).toBe("2026-11-01");
  });

  it("returns an empty string for missing or invalid values", () => {
    expect(toDateInputValue(null)).toBe("");
    expect(toDateInputValue("")).toBe("");
    expect(toDateInputValue(new Date("nope"))).toBe("");
  });
});
