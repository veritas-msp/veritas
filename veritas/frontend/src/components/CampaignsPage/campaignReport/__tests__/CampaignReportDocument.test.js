import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

vi.mock("../../../../hooks/useAppGeneralSettings", () => ({
  useAppLocale: () => "fr",
  useAppFormatters: () => ({
    formatDate: (value) => new Date(value).toISOString().slice(0, 10),
    formatDateTime: (value) => new Date(value).toISOString().slice(0, 16),
    formatTime: (value) => new Date(value).toISOString().slice(11, 16),
  }),
}));
vi.mock("../../../../api/reporting/reportBranding", () => ({
  fetchReportBranding: vi.fn(() => Promise.resolve(null)),
}));
const updateCampaign = vi.fn();
const addCampaignEvent = vi.fn(() => Promise.resolve({ events: [] }));
vi.mock("../../../../api/campaigns", () => ({
  updateCampaign: (...args) => updateCampaign(...args),
  addCampaignEvent: (...args) => addCampaignEvent(...args),
}));
vi.mock("../../../../utils/toast", () => ({ showSuccess: vi.fn(), showError: vi.fn() }));

const { default: CampaignReportDocument } = await import("../CampaignReportDocument");
const { default: CampaignReportTab } = await import("../CampaignReportTab");
const { clientTimeline } = await import("../campaignReportModel");

function summary(overrides = {}) {
  return {
    legacy: false,
    capturedAt: "2026-11-02T08:00:00Z",
    total: 60,
    population: 50,
    covered: 20,
    pending: 30,
    admins: 4,
    adminsCovered: 2,
    adminsPhishingResistant: 0,
    phishingResistant: 1,
    passwordless: 1,
    stalePending: 3,
    levels: { phishingResistant: 1, app: 12, phone: 7, other: 0, none: 30 },
    methods: { authenticator: 12, phone: 9, fido2: 1, email: 4 },
    outOfScope: { disabled: 5, excluded: 1, guest: 3, service: 1, unlicensed: 0 },
    excluded: 1,
    rate: 40,
    adminRate: 50,
    phishingResistantRate: 2,
    ...overrides,
  };
}

const startSummary = summary();
const endSummary = summary({
  capturedAt: "2026-12-10T08:00:00Z",
  covered: 46,
  pending: 4,
  adminsCovered: 3,
  phishingResistant: 3,
  levels: { phishingResistant: 3, app: 38, phone: 5, other: 0, none: 4 },
  methods: { authenticator: 40, phone: 8, fido2: 3, email: 4 },
  rate: 92,
  adminRate: 75,
  phishingResistantRate: 6,
});

const postureSummary = {
  license: "P1",
  securityDefaults: false,
  caAvailable: true,
  caEnabled: 3,
  caReportOnly: 0,
  caMfaAllUsers: 1,
  caMfaAdmins: 1,
  caLegacyBlock: 1,
  legacyAuthBlocked: true,
  enforcement: "conditionalAccess",
  registrationCampaign: "enabled",
  smsEnabled: true,
  secureScore: { current: 48, max: 80, rate: 60 },
  legacySignIns: 1,
  mfaSignInRate: 71.5,
};

function makeDetail(overrides = {}) {
  return {
    campaign: {
      id: 12,
      client_id: "7",
      client_name: "ACME SA",
      name: "MFA ACME 2026",
      status: "inactive",
      start_date: "2026-11-01",
      end_date: "2026-12-10",
      launched_at: "2026-11-02T08:00:00Z",
      finished_at: "2026-12-10T08:00:00Z",
      config: {
        objectives: { usersRate: 90, adminsRate: 100, phishingResistantAdmins: false },
        scope: {
          includeGuests: false,
          includeUnlicensed: false,
          excludeServiceAccounts: true,
          exclusions: {
            bg1: {
              reason: "breakGlass",
              note: "Coffre-fort, clé FIDO2",
              upn: "urgence@acme.fr",
              name: "Compte d'urgence",
            },
          },
        },
        enforcement: {
          mode: "conditionalAccess",
          strength: "mfa",
          blockLegacyAuth: true,
          registrationCampaign: true,
          gracePeriodDays: 14,
          notes: "",
        },
        methods: {
          allowed: ["authenticator", "fido2", "phone"],
          preferred: "authenticator",
          notes: "",
        },
        communication: { contactEmail: "dsi@acme.fr" },
      },
      closing: {
        summary: "",
        decisions: ["Accès conditionnel pour tous les comptes"],
        nextSteps: ["Retirer le SMS au premier trimestre"],
        enforcementApplied: true,
        enforcementDate: "2026-12-01",
      },
    },
    tenant: { id: "t1", name: "ACME", defaultDomain: "acme.fr", domainCount: 2 },
    sources: { registration: "report", signInActivity: true, administrators: true },
    summaries: { start: startSummary, current: endSummary, end: endSummary },
    objectives: {
      users: { target: 90, value: 92, met: true, missing: 0 },
      admins: { target: 100, value: 75, met: false, missing: 1 },
      allMet: false,
    },
    comparison: {
      hasStart: true,
      totals: {
        enrolled: 25,
        upgraded: 2,
        alreadyCovered: 19,
        regressed: 1,
        pending: 3,
        outOfScope: 10,
        left: 0,
        new: 1,
      },
    },
    posture: {
      conditionalAccess: {
        available: true,
        policies: [
          {
            id: "p1",
            name: "MFA pour tous",
            state: "enabled",
            requiresMfa: true,
            strength: null,
            allUsers: true,
            roleCount: 0,
            groupCount: 0,
            userCount: 0,
            excludedCount: 1,
          },
          {
            id: "p2",
            name: "Bloquer l'authentification héritée",
            state: "enabled",
            requiresMfa: false,
            block: true,
            allUsers: true,
            excludedCount: 0,
          },
        ],
      },
      secureScore: {
        available: true,
        current: 48,
        max: 80,
        controls: [
          { id: "MFARegistrationV2", title: "Exiger l'enregistrement MFA", score: 9, max: 10 },
        ],
      },
      signIns: {
        available: true,
        legacyUsers: [{ upn: "scanner@acme.fr", apps: ["Authenticated SMTP"], count: 14 }],
      },
    },
    postureSummary,
    startPostureSummary: {
      ...postureSummary,
      enforcement: "none",
      caEnabled: 0,
      caMfaAllUsers: 0,
      legacyAuthBlocked: false,
      secureScore: { current: 30, max: 80, rate: 37.5 },
    },
    insights: [
      { id: "adminsWithoutMfa", tone: "danger", count: 1 },
      { id: "phoneHeavy", tone: "warn", count: 5 },
    ],
    points: [
      { at: "2026-11-02T08:00:00Z", rate: 40, adminRate: 50, covered: 20, population: 50 },
      { at: "2026-11-20T08:00:00Z", rate: 70, adminRate: 75, covered: 35, population: 50 },
      { at: "2026-12-10T08:00:00Z", rate: 92, adminRate: 75, covered: 46, population: 50 },
    ],
    steps: [
      {
        id: "s1",
        name: "Diagnostic initial",
        kind: "diagnostic",
        completed: true,
        end_at: "2026-11-03T10:00:00Z",
      },
      { id: "s2", name: "Relance des comptes restants", kind: "reminder", completed: false },
    ],
    events: [
      {
        id: 3,
        created_at: "2026-12-10T08:00:00Z",
        type: "finished",
        payload: { rate: 92, covered: 46, population: 50 },
      },
      {
        id: 2,
        created_at: "2026-11-05T08:00:00Z",
        type: "note",
        payload: { text: "Note interne" },
      },
      {
        id: 1,
        created_at: "2026-11-02T08:00:00Z",
        type: "launched",
        payload: { rate: 40, covered: 20, population: 50 },
      },
    ],
    ...overrides,
  };
}

const usersData = {
  available: true,
  hasStart: true,
  rows: [
    {
      id: "a1",
      upn: "admin@acme.fr",
      name: "Alice Admin",
      admin: true,
      roles: ["Global Administrator"],
      level: "app",
      startLevel: "none",
      methods: ["authenticator"],
      outcome: "enrolled",
      scopeReason: null,
      lastSignIn: "2026-12-09T08:00:00Z",
    },
    {
      id: "a2",
      upn: "it@acme.fr",
      name: "Igor IT",
      admin: true,
      roles: ["Exchange Administrator"],
      level: "none",
      startLevel: "none",
      methods: [],
      outcome: "pending",
      scopeReason: null,
      lastSignIn: "2026-12-01T08:00:00Z",
    },
    {
      id: "u3",
      upn: "paul@acme.fr",
      name: "Paul Durand",
      admin: false,
      roles: [],
      level: "none",
      startLevel: "app",
      methods: [],
      outcome: "regressed",
      scopeReason: null,
      lastSignIn: "2026-03-01T08:00:00Z",
    },
    {
      id: "bg1",
      upn: "urgence@acme.fr",
      name: "Compte d'urgence",
      admin: true,
      roles: ["Global Administrator"],
      level: "phishingResistant",
      methods: ["fido2"],
      outcome: "outOfScope",
      scopeReason: "excluded",
      exclusion: { reason: "breakGlass" },
    },
  ],
};

describe("CampaignReportDocument", () => {
  // Rapport complet (graphiques compris) : environ 1 s seul, plus de 5 s quand toute la suite
  // tourne en parallèle sur un poste chargé.
  it("renders the full client report of a closed campaign", async () => {
    render(<CampaignReportDocument detail={makeDetail()} usersData={usersData} />);
    await waitFor(() => expect(screen.getByText("MFA ACME 2026")).toBeTruthy());

    for (const title of [
      "Synthèse",
      "Contexte et objectifs",
      "Solutions retenues",
      "Résultats",
      "Comptes administrateurs",
      "Configuration du tenant",
      "Comptes restants et exclusions",
      "Déroulement",
      "Recommandations",
      "Annexe : méthode et sources",
    ]) {
      expect(screen.getByRole("heading", { level: 2, name: new RegExp(title) })).toBeTruthy();
    }

    // Synthèse rédigée à partir des chiffres quand le bilan n'a pas de texte.
    expect(
      screen.getByText(/a porté la part des comptes protégés .* de 40 % à 92 % \(\+52 points\)/),
    ).toBeTruthy();
    // Solutions retenues.
    expect(screen.getAllByText("Accès conditionnel").length).toBeGreaterThan(0);
    expect(
      screen.getByText(/1 compte\(s\) d'urgence restent hors de l'obligation.*urgence@acme\.fr/),
    ).toBeTruthy();
    expect(screen.getByText("Accès conditionnel pour tous les comptes")).toBeTruthy();
    // Résultats, administrateurs, comptes restants.
    expect(screen.getByText("+52 pts")).toBeTruthy();
    expect(screen.getByText("Alice Admin")).toBeTruthy();
    expect(screen.getByText("Exchange Administrator")).toBeTruthy();
    expect(screen.getByText("Paul Durand")).toBeTruthy();
    expect(screen.getByText("Régression")).toBeTruthy();
    expect(screen.getByText("Inactif depuis plus de 90 jours")).toBeTruthy();
    expect(screen.getByText("Coffre-fort, clé FIDO2")).toBeTruthy();
    // Posture et Secure Score.
    expect(screen.getByText("MFA pour tous")).toBeTruthy();
    expect(screen.getByText("Exiger l'enregistrement MFA")).toBeTruthy();
    expect(screen.getByText("scanner@acme.fr")).toBeTruthy();
    // Recommandations traduites, notes internes absentes du déroulement.
    expect(screen.getByText("1 administrateur(s) sans second facteur")).toBeTruthy();
    expect(screen.queryByText("Note interne")).toBeNull();
    expect(screen.getByText("Retirer le SMS au premier trimestre")).toBeTruthy();
    expect(screen.getByText(/rapport d'enregistrement Microsoft/)).toBeTruthy();
    expect(screen.queryByText(/Document provisoire/)).toBeNull();
  }, 20000);

  it("describes the current state when the campaign has not started", async () => {
    const detail = makeDetail({
      campaign: {
        ...makeDetail().campaign,
        status: "en_preparation",
        launched_at: null,
        finished_at: null,
      },
      summaries: { start: null, current: endSummary, end: null },
      comparison: { hasStart: false, totals: null },
      startPostureSummary: null,
      points: [],
    });
    render(<CampaignReportDocument detail={detail} usersData={usersData} />);
    await waitFor(() => expect(screen.getByText(/Diagnostic — campagne non lancée/)).toBeTruthy());
    expect(screen.queryByRole("columnheader", { name: "Départ" })).toBeNull();
    expect(screen.getByText(/Le diagnostic du 2026-12-10 montre 92 %/)).toBeTruthy();
    expect(screen.getByText("La courbe apparaît après au moins deux relevés.")).toBeTruthy();
  });
});

describe("CampaignReportTab", () => {
  it("drafts, previews and saves the review", async () => {
    const detail = makeDetail({
      campaign: { ...makeDetail().campaign, status: "active", finished_at: null },
      summaries: { start: startSummary, current: endSummary, end: null },
    });
    updateCampaign.mockResolvedValue({
      ...detail,
      campaign: { ...detail.campaign, closing: { ...detail.campaign.closing, summary: "Saved" } },
    });
    const onDetailChange = vi.fn();
    render(
      <CampaignReportTab
        detail={detail}
        usersData={usersData}
        canManage
        onDetailChange={onDetailChange}
        onEventsChange={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText(/Rapport provisoire/)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Proposer une synthèse/ }));
    const textarea = screen.getByLabelText("Synthèse");
    expect(textarea.value).toMatch(/de 40 % à 92 %/);
    expect(screen.getByText("Modifications non enregistrées")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Enregistrer le bilan/ }));
    await waitFor(() => expect(onDetailChange).toHaveBeenCalled());
    const [campaignId, patch] = updateCampaign.mock.calls[0];
    expect(campaignId).toBe(12);
    expect(patch.closing.summary).toMatch(/de 40 % à 92 %/);
    expect(patch.closing.decisions).toEqual(["Accès conditionnel pour tous les comptes"]);
    expect(patch.closing.enforcementDate).toBe("2026-12-01");
  });

  it("shows an empty state without a usable reading", () => {
    render(
      <CampaignReportTab
        detail={makeDetail({ summaries: { start: null, current: null, end: null } })}
        usersData={null}
      />,
    );
    expect(screen.getByText("Pas encore de relevé exploitable")).toBeTruthy();
  });
});

describe("clientTimeline", () => {
  it("places a communication made outside Veritas at its own date", () => {
    const timeline = clientTimeline([
      { id: 5, created_at: "2026-12-12T09:00:00Z", type: "note", payload: { text: "Interne" } },
      {
        // Consignée le 12/12, faite le 04/11.
        id: 4,
        created_at: "2026-12-12T08:00:00Z",
        type: "communication",
        payload: { external: true, occurredAt: "2026-11-04", channel: "teams", subject: "Teams" },
      },
      { id: 3, created_at: "2026-12-10T08:00:00Z", type: "finished", payload: {} },
      { id: 2, created_at: "2026-11-03T08:00:00Z", type: "communication", payload: {} },
      { id: 1, created_at: "2026-11-02T08:00:00Z", type: "launched", payload: {} },
    ]);
    expect(timeline.map((event) => event.id)).toEqual([1, 2, 4, 3]);
  });
});
