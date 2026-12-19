import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  fetchPatchOverview: vi.fn(async () => ({
    catalog: { ready: true },
    devices: [],
    kpis: {},
  })),
  fetchPatchDeployments: vi.fn(async () => ({ deployments: [] })),
  fetchPatchCves: vi.fn(async () => ({ cves: [] })),
  createPatchDeployment: vi.fn(),
  syncPatchCatalog: vi.fn(),
}));
const edition = vi.hoisted(() => ({ isCommunity: true }));
const notifyProFeature = vi.hoisted(() => vi.fn());

vi.mock("../../../../api/cyber/patches", () => api);
vi.mock("../../../../contexts/PermissionsContext", () => ({ useCan: () => true }));
vi.mock("../../../../hooks/useVeritasEdition", () => ({
  useVeritasEdition: () => ({ isCommunity: edition.isCommunity, loaded: true }),
}));
vi.mock("../../../Misc/ProFeature/proFeatureUtils", () => ({ notifyProFeature }));
vi.mock("../../../../hooks/useAppGeneralSettings", () => ({
  useAppLocale: () => "fr",
  useAppFormatters: () => ({
    formatDate: (value) => String(value).slice(0, 10),
    formatDateTime: (value) => String(value).slice(0, 16),
    timezone: "Europe/Paris",
  }),
}));

// The fitted tables measure their container.
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
};

const { default: PatchManagementDashboard } = await import("../PatchManagementDashboard");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  edition.isCommunity = true;
});

describe("PatchManagementDashboard by edition", () => {
  it("shows the Deployments tab as Pro in Community and opens the Pro presentation", async () => {
    render(<PatchManagementDashboard />);
    await waitFor(() => expect(api.fetchPatchOverview).toHaveBeenCalled());
    const tab = screen.getByRole("tab", { name: /Déploiements/ });
    expect(tab.textContent).toContain("Pro");
    fireEvent.click(tab);
    expect(notifyProFeature).toHaveBeenCalledWith("Déploiements", "patchDeployments");
    expect(tab.getAttribute("aria-selected")).toBe("false");
    expect(api.fetchPatchDeployments).not.toHaveBeenCalled();
  });

  it("opens the deployments in Pro", async () => {
    edition.isCommunity = false;
    render(<PatchManagementDashboard />);
    await waitFor(() => expect(api.fetchPatchOverview).toHaveBeenCalled());
    const tab = screen.getByRole("tab", { name: "Déploiements" });
    fireEvent.click(tab);
    await waitFor(() => expect(api.fetchPatchDeployments).toHaveBeenCalled());
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(notifyProFeature).not.toHaveBeenCalled();
  });
});
