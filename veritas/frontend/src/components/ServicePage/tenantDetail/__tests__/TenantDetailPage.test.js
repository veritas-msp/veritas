import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();

const mfaDetails = [
  {
    id: "u1",
    userPrincipalName: "alice@contoso.fr",
    has_mfa: false,
    mfa_methods: [],
    is_admin: true,
    admin_role: "Global Administrator",
  },
  {
    id: "u2",
    userPrincipalName: "dan@contoso.fr",
    has_mfa: true,
    mfa_methods: ["phoneauthenticationmethod"],
  },
];

const snapshotRecord = {
  item_key: "t-1",
  updated_at: inDays(-1),
  data: {
    tenantId: "t-1",
    lastUpdate: inDays(-1),
    licences: [{ nom: "SPB", total: 5, utilisees: 2, disponibles: 3, skuId: "sku-spb" }],
    users: [
      {
        id: "u1",
        name: "Alice Admin",
        userPrincipalName: "alice@contoso.fr",
        licenses: "SPB",
        accountEnabled: true,
        lastLoginDate: inDays(-2),
      },
      {
        id: "u2",
        name: "Dan SMS",
        userPrincipalName: "dan@contoso.fr",
        licenses: "SPB",
        accountEnabled: true,
        lastLoginDate: inDays(-3),
      },
    ],
    exchangeData: {
      emailActivity: {
        sent: 12,
        received: 30,
        read: 20,
        dailyActivity: [
          { date: "2026-12-01", sent: 5, received: 10, read: 8 },
          { date: "2026-12-02", sent: 7, received: 20, read: 12 },
        ],
      },
      mailboxes: {
        total: 2,
        totalSize: "3 GB",
        quotas: [{ displayName: "Alice Admin", email: "alice@contoso.fr", storageUsed: 2048 }],
      },
      topUsers: [],
    },
    sharepointData: {
      sites: [{ id: "s1", name: "Intranet", webUrl: "https://contoso.sharepoint.com/sites/i" }],
    },
    securityData: {
      secureScore: { currentScore: 30, maxScore: 100 },
      administrators: [
        { id: "u1", name: "Alice Admin", email: "alice@contoso.fr", role: "Global Administrator" },
      ],
    },
  },
};

let snapshots = [snapshotRecord];

vi.mock("../../../../api/integrations/clientOffice365", () => ({
  listClientOffice365Credentials: vi.fn(() =>
    Promise.resolve([{ id: 3, tenantId: "t-1", clientIdAzure: "app-1", createdAt: "2026-01-01" }]),
  ),
  getClientMfaDetails: vi.fn(() => Promise.resolve({ userMfaDetails: mfaDetails })),
  getClientSecretExpiration: vi.fn(() => Promise.resolve({ expirationDate: inDays(12) })),
  deleteClientOffice365Credentials: vi.fn(() => Promise.resolve({ success: true })),
}));
vi.mock("../../../../api/clients/clients", () => ({
  fetchClientGeneral: vi.fn(() => Promise.resolve({ name: "ACME SA" })),
  fetchClientModules: vi.fn(() => Promise.resolve({ modules_monitoring: {} })),
  updateClient: vi.fn(() => Promise.resolve({})),
}));
vi.mock("../../../Misc/PromptDialog/askText", () => ({
  askConfirm: vi.fn(() => Promise.resolve(true)),
}));
vi.mock("../../../../utils/toast", () => ({ showError: vi.fn(), showSuccess: vi.fn() }));
vi.mock("../../../../hooks/useAppGeneralSettings", () => ({
  useAppLocale: () => "fr",
  useAppFormatters: () => ({
    formatDate: (value) => String(value).slice(0, 10),
    formatDateTime: (value) => String(value).slice(0, 16),
    formatTime: (value) => String(value).slice(11, 16),
  }),
}));

const { deleteClientOffice365Credentials } =
  await import("../../../../api/integrations/clientOffice365");
const { default: TenantDetailPage } = await import("../TenantDetailPage");

const jsonResponse = (body) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });

beforeEach(() => {
  snapshots = [snapshotRecord];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.fetch = vi.fn((url) => {
    if (String(url).includes("/o365")) return jsonResponse({ success: true, data: snapshots });
    if (String(url).includes("secure-score-recommendations")) {
      return jsonResponse({
        success: true,
        recommendations: [
          {
            id: "r1",
            title: "Require MFA",
            titleFr: "Activer le MFA",
            maxScore: 10,
            currentScore: 0,
            priorityLevel: 3,
            state: "Default",
          },
        ],
      });
    }
    return jsonResponse({ success: true });
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const tenantData = { clientId: 7, clientName: "ACME SA", azureCredentialId: 3, tenantId: "t-1" };
const openTab = (name) => fireEvent.click(screen.getByRole("tab", { name: new RegExp(name) }));

describe("TenantDetailPage", () => {
  it("renders every tab from the stored snapshot", async () => {
    render(<TenantDetailPage onNavigate={vi.fn()} tenantData={tenantData} />);
    expect(await screen.findByRole("heading", { name: "contoso.fr" })).toBeTruthy();
    expect(screen.getByText("1 administrateur(s) sans MFA")).toBeTruthy();
    expect(await screen.findByText(/Secret de l'application Azure : expiration/)).toBeTruthy();

    openTab("Licences");
    expect(screen.getAllByText("Microsoft 365 Business Premium").length).toBeGreaterThan(0);

    openTab("Sécurité");
    expect(await screen.findByText("Activer le MFA")).toBeTruthy();

    openTab("Messagerie");
    expect(screen.getByText("Mails envoyés")).toBeTruthy();

    openTab("Collaboration");
    expect(screen.getByText("Intranet")).toBeTruthy();
  });

  it("deep-links an insight to the filtered user list", async () => {
    render(<TenantDetailPage onNavigate={vi.fn()} tenantData={tenantData} />);
    const insight = await screen.findByText("1 administrateur(s) sans MFA");
    fireEvent.click(within(insight.closest("li")).getByRole("button"));
    expect(screen.getByRole("tab", { name: /Utilisateurs/ }).getAttribute("aria-selected")).toBe(
      "true",
    );
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("Alice Admin")).toBeTruthy();
    expect(within(panel).queryByText("Dan SMS")).toBeNull();
  });

  it("removes the tenant's own credential after confirmation", async () => {
    const onNavigate = vi.fn();
    render(<TenantDetailPage onNavigate={onNavigate} tenantData={tenantData} />);
    await screen.findByRole("heading", { name: "contoso.fr" });
    fireEvent.click(screen.getByRole("button", { name: /Supprimer/ }));
    await waitFor(() => expect(onNavigate).toHaveBeenCalled());
    expect(deleteClientOffice365Credentials).toHaveBeenCalledWith(7, 3);
    expect(onNavigate.mock.calls[0][0]).toBe("Service");
  });

  it("offers a first sync when nothing was stored yet", async () => {
    snapshots = [];
    render(<TenantDetailPage onNavigate={vi.fn()} tenantData={tenantData} />);
    expect(await screen.findByText("Aucune donnée synchronisée")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Synchroniser maintenant/ })).toBeTruthy();
  });
});
