import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getAllCampaigns = vi.fn();

vi.mock("../../../api/campaigns", () => ({
  getAllCampaigns: (...args) => getAllCampaigns(...args),
  createClientCampaign: vi.fn(),
  updateCampaign: vi.fn(),
}));
vi.mock("../../../contexts/PermissionsContext", () => ({ useCan: () => true }));
vi.mock("../../../hooks/useVeritasEdition", () => ({
  useVeritasEdition: () => ({ isCommunity: false, loaded: true }),
}));
vi.mock("../../Misc/ProFeature/ProFeaturePromoModal", () => ({ default: () => null }));
vi.mock("../../../hooks/useAppGeneralSettings", () => ({
  useAppLocale: () => "fr",
  useAppFormatters: () => ({
    formatDate: (value) => String(value).slice(0, 10),
    formatDateTime: (value) => String(value).slice(0, 16),
    formatTime: (value) => String(value).slice(11, 16),
  }),
}));

const {
  default: CampaignsPage,
  decorateCampaign,
  summarizeCampaigns,
} = await import("../CampaignsPage");

const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

const rows = [
  {
    id: 1,
    client_id: "7",
    client_name: "ACME",
    name: "MFA ACME",
    status: "active",
    start_date: inDays(-20),
    end_date: inDays(10),
    launched_at: inDays(-20),
    last_capture_at: new Date().toISOString(),
    objective: 95,
    enforcementMode: "conditionalAccess",
    progress: {
      start: { rate: 40, population: 50, covered: 20, admins: 4, adminRate: 50 },
      current: { rate: 80, population: 50, covered: 40, admins: 4, adminRate: 75 },
    },
  },
  {
    id: 2,
    client_id: "8",
    client_name: "Globex",
    name: "MFA Globex",
    status: "suspendue",
    start_date: inDays(-60),
    end_date: inDays(-3),
    objective: 90,
    enforcementMode: "securityDefaults",
    progress: {
      start: { rate: 10, population: 20, covered: 2, admins: 2, adminRate: 0 },
      current: { rate: 50, population: 20, covered: 10, admins: 2, adminRate: 50 },
    },
  },
  {
    id: 3,
    client_id: "7",
    client_name: "ACME",
    name: "MFA ACME filiale",
    status: "en_preparation",
    end_date: inDays(40),
    objective: 95,
    enforcementMode: "undecided",
    progress: { start: null, current: null },
  },
  {
    id: 4,
    client_id: "9",
    client_name: "Initech",
    name: "MFA Initech",
    status: "inactive",
    end_date: inDays(-90),
    finished_at: inDays(-88),
    objective: 95,
    enforcementMode: "conditionalAccess",
    progress: {
      start: { rate: 30, population: 10, covered: 3 },
      current: { rate: 100, population: 10, covered: 10 },
    },
  },
];

afterEach(cleanup);
beforeEach(() => {
  getAllCampaigns.mockReset();
  getAllCampaigns.mockResolvedValue(rows);
});

describe("campaign list helpers", () => {
  it("derives deadlines, remaining accounts and admins", () => {
    const decorated = rows.map(decorateCampaign);
    expect(decorated[0]).toMatchObject({ currentRate: 80, startRate: 40, pendingAccounts: 10 });
    expect(decorated[0].adminsLeft).toBe(1);
    expect(decorated[1].overdue).toBe(true);
    expect(decorated[3].daysLeft).toBeNull();
    expect(summarizeCampaigns(decorated)).toMatchObject({
      active: 1,
      paused: 1,
      preparing: 1,
      finished: 1,
      averageRate: 65,
      pendingAccounts: 20,
      adminsLeft: 2,
    });
  });
});

describe("CampaignsPage", () => {
  it("lists campaigns with filters and opens a campaign", async () => {
    const onNavigate = vi.fn();
    render(<CampaignsPage onNavigate={onNavigate} pageParams={null} />);
    await screen.findByText("MFA Globex");
    expect(screen.getByText("40 % → 80 %")).toBeTruthy();
    expect(screen.getByText("Échéance dépassée de 3 j")).toBeTruthy();
    expect(screen.getByText("Pas encore relevé")).toBeTruthy();

    const chips = screen.getByRole("group");
    fireEvent.click(within(chips).getByRole("button", { name: /En pause/ }));
    expect(screen.queryByText("MFA ACME")).toBeNull();
    expect(screen.getByText("MFA Globex")).toBeTruthy();

    // Un second clic sur la pastille active revient à toute la liste.
    fireEvent.click(within(chips).getByRole("button", { name: /En pause/ }));
    fireEvent.click(screen.getByText("MFA ACME"));
    expect(onNavigate).toHaveBeenCalledWith("CampaignDetail", {
      id: 1,
      campaignId: 1,
      client_id: "7",
      client_name: "ACME",
      name: "MFA ACME",
    });
  });

  it("narrows the list to one client and lets the user clear it", async () => {
    render(<CampaignsPage onNavigate={vi.fn()} pageParams={{ clientId: 7 }} />);
    await screen.findByText("MFA ACME");
    expect(screen.queryByText("MFA Globex")).toBeNull();
    const chip = screen.getByRole("button", { name: "Retirer le filtre client" });
    expect(chip.textContent).toContain("Client : ACME");
    fireEvent.click(chip);
    await waitFor(() => expect(screen.getByText("MFA Globex")).toBeTruthy());
  });

  it("offers a retry when loading fails", async () => {
    getAllCampaigns.mockRejectedValueOnce(new Error("boom"));
    render(<CampaignsPage onNavigate={vi.fn()} pageParams={null} />);
    const retry = await screen.findByRole("button", { name: "Réessayer" });
    fireEvent.click(retry);
    await screen.findByText("MFA Globex");
    expect(getAllCampaigns).toHaveBeenCalledTimes(2);
  });
});
