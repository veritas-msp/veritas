import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();

const dashboard = {
  fetchedAt: new Date().toISOString(),
  customerId: "42",
  sections: {
    customer: {
      status: "ok",
      data: {
        id: "42",
        name: "ACME Mail",
        domain: "acme.fr",
        status: "Active",
        expiration: inDays(90),
      },
    },
    users: {
      status: "ok",
      items: [
        {
          id: "u1",
          email: "a@acme.fr",
          name: "Alice",
          status: "Protected",
          protected: true,
          role: "Admin",
        },
        { id: "u2", email: "b@acme.fr", name: "Bob Martin", status: "Unprotected", role: "User" },
      ],
    },
    emails: {
      status: "ok",
      items: [{ id: "e1", email: "alias@acme.fr", type: "alias", userId: "u1" }],
    },
    domains: {
      status: "ok",
      items: [
        { id: "d1", name: "acme.fr", status: "Validated", mx: "OK", autoRenew: "Yes" },
        { id: "d2", name: "acme.com", status: "Validated", mx: "Invalid", autoRenew: "No" },
      ],
    },
    spools: {
      status: "ok",
      items: [
        { id: "s1", subject: "Facture urgente", status: "Quarantined", category: "Phishing" },
      ],
    },
    senders: {
      status: "permission_denied",
      items: [{ id: "x1", email: "bad@spam.io", status: "Banned", authorized: false }],
    },
    servers: {
      status: "ok",
      items: [{ id: "srv", name: "smtp.acme.fr", ip: "10.0.0.1", type: "SMTP" }],
    },
    licenses: {
      status: "ok",
      summary: { total: 10, used: 2 },
      contract: { expiration: inDays(90), status: "Active" },
      items: [],
    },
  },
};

vi.mock("../../../../api/integrations/clientMailinblack", async (importOriginal) => ({
  ...(await importOriginal()),
  fetchMailinblackDashboard: vi.fn(() => Promise.resolve(dashboard)),
}));
vi.mock("../../../../hooks/useAppGeneralSettings", () => ({
  useAppLocale: () => "fr",
  useAppFormatters: () => ({
    formatDate: (value) => String(value).slice(0, 10),
    formatDateTime: (value) => String(value).slice(0, 16),
    formatTime: (value) => String(value).slice(11, 16),
  }),
}));

const { default: AntispamDetailPage } = await import("../AntispamDetailPage");

const antispamData = {
  id: 1,
  clientId: 7,
  clientName: "ACME SA",
  customerId: "42",
  providerId: "mailinblack",
  mappingMode: "reseller",
  syncData: {
    dashboard,
    lastSync: inDays(-1),
    eventLog: [
      {
        id: "ev1",
        at: inDays(-1),
        type: "user_added",
        severity: "info",
        subjectId: "u2",
        subjectName: "b@acme.fr",
        message: "Utilisateur ajouté : b@acme.fr",
      },
    ],
  },
};

const openTab = (name) => fireEvent.click(screen.getByRole("tab", { name: new RegExp(name) }));

describe("AntispamDetailPage", () => {
  it("renders every tab from the synced dashboard", async () => {
    render(<AntispamDetailPage onNavigate={vi.fn()} antispamData={antispamData} />);
    await waitFor(() => expect(screen.getAllByText("ACME Mail").length).toBeGreaterThan(0));
    expect(screen.getByText("1 utilisateur(s) actif(s) non protégé(s)")).toBeTruthy();
    expect(screen.getByText("1 domaine(s) avec un MX invalide")).toBeTruthy();

    openTab("Utilisateurs");
    fireEvent.click(screen.getByText("Bob Martin"));
    const drawer = screen.getByRole("dialog");
    expect(within(drawer).getAllByText("Non protégé").length).toBeGreaterThan(0);

    openTab("Domaines");
    expect(screen.getAllByText("MX invalide").length).toBeGreaterThan(0);

    openTab("Flux");
    expect(screen.getByText("Facture urgente")).toBeTruthy();
    expect(screen.getAllByText("Hameçonnage").length).toBeGreaterThan(0);

    openTab("Expéditeurs");
    expect(screen.getByText("bad@spam.io")).toBeTruthy();
    expect(screen.getByText(/droits insuffisants/)).toBeTruthy();

    openTab("Configuration");
    expect(screen.getByText("alias@acme.fr")).toBeTruthy();
    expect(screen.getByText("smtp.acme.fr")).toBeTruthy();

    openTab("Journal");
    expect(screen.getByText("Utilisateur ajouté")).toBeTruthy();
    expect(screen.queryByText(/Protected|Unprotected|Quarantined|Validated/)).toBeNull();
  });

  it("deep-links an insight to the filtered tab", async () => {
    render(<AntispamDetailPage onNavigate={vi.fn()} antispamData={antispamData} />);
    const insight = await screen.findByText("1 domaine(s) avec un MX invalide");
    const row = insight.closest("li");
    fireEvent.click(within(row).getByRole("button"));
    expect(screen.getByRole("tab", { name: /Domaines/ }).getAttribute("aria-selected")).toBe(
      "true",
    );
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("acme.com")).toBeTruthy();
    expect(within(panel).queryByText("acme.fr")).toBeNull();
  });

  it("shows the manual view for a solution without API", () => {
    render(
      <AntispamDetailPage
        onNavigate={vi.fn()}
        antispamData={{
          id: 3,
          clientId: 7,
          clientName: "ACME SA",
          providerId: "manual",
          mappingMode: "manual",
          isManual: true,
          nom: "Vade Secure",
          utilisateursProteges: "25",
          domainesSurveilles: "2",
          expiration: inDays(10),
          syncData: {},
        }}
      />,
    );
    expect(screen.getByText("Solution saisie manuellement")).toBeTruthy();
    expect(screen.getByText("25")).toBeTruthy();
  });
});
