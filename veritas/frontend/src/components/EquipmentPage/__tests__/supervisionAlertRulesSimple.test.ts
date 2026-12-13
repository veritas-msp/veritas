import { describe, expect, it } from "vitest";
import { buildDefaultMonitoringAlertRules } from "../supervision/supervisionAlertRulesConfig";
import {
  BLOCK_CRITERIA,
  isAnyEnabled,
  readForm,
  readParam,
  setEnabled,
  setForm,
  setParam,
} from "../supervision/supervisionAlertRulesSimple";

describe("simplified alert rules", () => {
  const base = buildDefaultMonitoringAlertRules();

  it("switches one Checkmk family without touching the others", () => {
    const next = setEnabled(base, ["monitor_warning"], false, ["switch"]);
    expect(isAnyEnabled(next, ["monitor_warning"], ["switch"])).toBe(false);
    expect(isAnyEnabled(next, ["monitor_warning"], ["servers"])).toBe(true);
  });

  it("writes a deadline delay on every family that has it", () => {
    const next = setParam(base, "warranty_soon", "days", 45);
    expect(next.servers.warranty_soon.parameters.days).toBe(45);
    expect(next.firewall.warranty_soon.parameters.days).toBe(45);
    expect(readParam(next, "warranty_soon", "days")).toBe(45);
  });

  it("keeps parameters inside the catalogue bounds", () => {
    expect(
      readParam(setParam(base, "disk_critical", "percent", 250), "disk_critical", "percent"),
    ).toBe(100);
  });

  it("turns a whole deadline type on or off (expired + soon)", () => {
    const off = setEnabled(base, ["battery_expired", "battery_soon"], false);
    expect(isAnyEnabled(off, ["battery_expired", "battery_soon"])).toBe(false);
  });

  it("reports a shared ticket form, or null when alerts disagree", () => {
    const one = setForm(base, BLOCK_CRITERIA.rmm, "form-1");
    expect(readForm(one, BLOCK_CRITERIA.rmm)).toBe("form-1");
    expect(readForm(base, BLOCK_CRITERIA.rmm)).toBe("");
    const mixed = setForm(one, ["disk_warn"], "form-2");
    expect(readForm(mixed, BLOCK_CRITERIA.rmm)).toBeNull();
  });
});
