import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { normalizeRulesTree } from "../../../EquipmentPage/supervision/supervisionAlertRulesConfig";

const updateSupervisionAlertRules = vi.fn(async (rules) => ({ rules }));

vi.mock("../../../../hooks/useAppGeneralSettings", () => ({ useAppLocale: () => "fr" }));
vi.mock("../../../../hooks/useSupervisionAlertRules", () => ({
  useSupervisionAlertRules: () => ({
    rules: RULES,
    catalog: null,
    applyRules: vi.fn(),
    loading: false,
  }),
  invalidateSupervisionAlertRulesCache: vi.fn(),
}));
vi.mock("../../../../api/supervision/supervisionAlertRules", () => ({
  fetchSupervisionDisplaySettings: async () => ({ priorityBannerSpeed: 40 }),
  updateSupervisionAlertRules: (rules) => updateSupervisionAlertRules(rules),
  updateSupervisionDisplaySettings: async (value) => value,
}));
vi.mock("../../../../api/tickets/tickets", () => ({ fetchSupportForms: async () => [] }));
vi.mock("../../../../hooks/useSupervisionDisplaySettings", () => ({
  DEFAULT_PRIORITY_BANNER_SPEED: 40,
  publishSupervisionDisplaySettings: vi.fn(),
}));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../AdminPlatformShell", () => ({ default: ({ children }) => children }));

// Règles stables d'un rendu à l'autre (le composant compare son brouillon à cette base).
const RULES = normalizeRulesTree(null);

const { default: AdminSupervisionAlertRules } = await import("../AdminSupervisionAlertRules");

function sourceRow(container, key) {
  const row = container.querySelector(`tr[data-source="${key}"]`);
  if (!row) throw new Error(`row ${key} missing`);
  return row;
}

beforeEach(() => updateSupervisionAlertRules.mockClear());
afterEach(cleanup);

describe("Règles d'alerte › Par provenance", () => {
  it("liste chaque outil intégré avec ses réglages", () => {
    const { container } = render(<AdminSupervisionAlertRules embedded />);
    expect(screen.getByText("Par provenance")).toBeTruthy();
    for (const name of ["Checkmk", "Bitdefender", "UniFi", "HYCU", "Mailinblack", "OVHcloud"]) {
      expect(screen.getByText(name)).toBeTruthy();
    }
    expect(screen.getByText("Virtualisation (Hyper-V, AWS, Azure)")).toBeTruthy();
    expect(screen.getByText("Agent RMM Veritas")).toBeTruthy();
    const row = within(sourceRow(container, "bitdefender"));
    expect(row.getAllByRole("checkbox").map((box) => box.checked)).toEqual([true, true]);
    expect(row.getByRole("combobox").value).toBe("warning");
  });

  it("coupe un outil : niveau et popup se grisent, l'enregistrement l'écrit", async () => {
    const { container } = render(<AdminSupervisionAlertRules embedded />);
    const row = within(sourceRow(container, "bitdefender"));
    fireEvent.click(row.getAllByRole("checkbox")[0]);
    expect(row.getByText("Coupé")).toBeTruthy();
    expect(row.getByRole("combobox").disabled).toBe(true);
    expect(row.getAllByRole("checkbox")[1].disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /Enregistrer/ }));
    await waitFor(() => expect(updateSupervisionAlertRules).toHaveBeenCalledTimes(1));
    const saved = updateSupervisionAlertRules.mock.calls[0][0];
    expect(saved.__sources.bitdefender.enabled).toBe(false);
    expect(saved.__sources.unifi.enabled).toBe(true);
  });

  it("règle « critiques seulement » et « sans popup ni son » par outil", async () => {
    const { container } = render(<AdminSupervisionAlertRules embedded />);
    fireEvent.change(within(sourceRow(container, "unifi")).getByRole("combobox"), {
      target: { value: "critical" },
    });
    fireEvent.click(within(sourceRow(container, "ovh")).getAllByRole("checkbox")[1]);

    fireEvent.click(screen.getByRole("button", { name: /Enregistrer/ }));
    await waitFor(() => expect(updateSupervisionAlertRules).toHaveBeenCalledTimes(1));
    const saved = updateSupervisionAlertRules.mock.calls[0][0];
    expect(saved.__sources.unifi).toEqual({
      enabled: true,
      minSeverity: "critical",
      notify: true,
    });
    expect(saved.__sources.ovh.notify).toBe(false);
    expect(saved.__sources.ovh.enabled).toBe(true);
  });
});
