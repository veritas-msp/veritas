import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

beforeAll(() => {
  // recharts mesure son conteneur : jsdom n'en fournit pas.
  globalThis.ResizeObserver =
    globalThis.ResizeObserver ||
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
});

let locale = "fr";
vi.mock("../../../../hooks/useAppGeneralSettings", () => ({
  useAppLocale: () => locale,
  useAppGeneralSettings: () => ({ defaultPageSize: 25, loaded: true }),
  useAppFormatters: () => ({
    formatDate: (value) => (value ? new Date(value).toISOString().slice(0, 10) : ""),
    formatDateTime: (value) => (value ? new Date(value).toISOString().slice(0, 16) : ""),
    formatTime: (value) => (value ? new Date(value).toISOString().slice(11, 16) : ""),
  }),
}));
vi.mock("../../../../contexts/PermissionsContext", () => ({
  usePermissions: () => ({ can: () => true }),
}));
vi.mock("../../../../utils/toast", () => ({ showSuccess: vi.fn(), showError: vi.fn() }));
vi.mock("../../../../api/reporting/reportBranding", () => ({
  fetchReportBranding: vi.fn(() => Promise.resolve(null)),
}));
vi.mock("../../../../api/platform/users", () => ({ fetchUsers: vi.fn(() => Promise.resolve([])) }));
vi.mock("../../CampaignWizard", () => ({ default: () => null }));

let currentDetail = null;
let currentUsers = null;
const launchCampaign = vi.fn();
const finishCampaign = vi.fn();
const addExternalCampaignCommunication = vi.fn();
vi.mock("../../../../api/campaigns", () => ({
  getCampaign: vi.fn(() => Promise.resolve(currentDetail)),
  getCampaignUsers: vi.fn(() => Promise.resolve(currentUsers)),
  launchCampaign: (...args) => launchCampaign(...args),
  finishCampaign: (...args) => finishCampaign(...args),
  captureCampaign: vi.fn(),
  pauseCampaign: vi.fn(),
  resumeCampaign: vi.fn(),
  reopenCampaign: vi.fn(),
  resetCampaign: vi.fn(),
  deleteCampaign: vi.fn(),
  addCampaignEvent: vi.fn(() => Promise.resolve({ events: [] })),
  updateCampaign: vi.fn(),
  updateCampaignExclusions: vi.fn(),
  sendCampaignCommunication: vi.fn(),
  addExternalCampaignCommunication: (...args) => addExternalCampaignCommunication(...args),
  updateExternalCampaignCommunication: vi.fn(),
  deleteExternalCampaignCommunication: vi.fn(),
  createCampaignStep: vi.fn(),
  updateCampaignStep: vi.fn(),
  deleteCampaignStep: vi.fn(),
  reorderCampaignSteps: vi.fn(),
}));

const { default: CampaignDetailPage } = await import("../CampaignDetailPage");

const DAY = 86400000;
const now = Date.now();
const iso = (offsetDays) => new Date(now + offsetDays * DAY).toISOString();
const day = (offsetDays) => iso(offsetDays).slice(0, 10);

const config = {
  objectives: { usersRate: 95, adminsRate: 100, phishingResistantAdmins: true },
  scope: {
    includeGuests: false,
    includeUnlicensed: false,
    excludeServiceAccounts: true,
    exclusions: {
      bg: {
        reason: "breakGlass",
        note: "Coffre",
        upn: "breakglass@demo.fr",
        name: "Urgence",
        by: "Test",
        at: iso(-10),
      },
    },
  },
  enforcement: {
    mode: "conditionalAccess",
    strength: "mfa",
    blockLegacyAuth: true,
    registrationCampaign: true,
    gracePeriodDays: 14,
    notes: "Bascule à l'échéance.",
  },
  methods: { allowed: ["authenticator", "fido2"], preferred: "authenticator", notes: "" },
  communication: {
    contactName: "Support",
    contactEmail: "support@demo.fr",
    supportInfo: "Mardi matin",
  },
};

function summary(overrides = {}) {
  return {
    legacy: false,
    capturedAt: iso(-20),
    total: 44,
    population: 38,
    covered: 13,
    pending: 25,
    admins: 4,
    adminsCovered: 2,
    adminsPhishingResistant: 0,
    phishingResistant: 0,
    passwordless: 0,
    stalePending: 2,
    levels: { phishingResistant: 0, app: 9, phone: 4, other: 0, none: 25 },
    methods: { authenticator: 9, phone: 6, fido2: 0 },
    outOfScope: { disabled: 1, excluded: 1, guest: 1, service: 2, unlicensed: 1 },
    excluded: 1,
    rate: 34.2,
    adminRate: 50,
    phishingResistantRate: 0,
    ...overrides,
  };
}

const startSummary = summary();
const currentSummary = summary({
  capturedAt: iso(0),
  covered: 31,
  pending: 7,
  adminsCovered: 3,
  adminsPhishingResistant: 2,
  phishingResistant: 2,
  levels: { phishingResistant: 2, app: 26, phone: 3, other: 0, none: 7 },
  methods: { authenticator: 28, phone: 5, fido2: 1, windowsHello: 1 },
  rate: 81.6,
  adminRate: 75,
  phishingResistantRate: 5.3,
});

const posture = {
  license: { available: true, tier: "P1", skus: ["AAD_PREMIUM"] },
  securityDefaults: { available: true, enabled: false },
  conditionalAccess: {
    available: true,
    policies: [
      {
        id: "ca1",
        name: "CA001 - MFA admins",
        state: "enabled",
        requiresMfa: true,
        block: false,
        allUsers: false,
        roleCount: 14,
        groupCount: 0,
        userCount: 0,
        excludedCount: 1,
        allApps: true,
        blocksLegacyAuth: false,
      },
      {
        id: "ca2",
        name: "CA002 - MFA tous",
        state: "enabledForReportingButNotEnforced",
        requiresMfa: true,
        block: false,
        allUsers: true,
        roleCount: 0,
        groupCount: 0,
        userCount: 0,
        excludedCount: 2,
        allApps: true,
        blocksLegacyAuth: false,
      },
    ],
  },
  methodsPolicy: {
    available: true,
    migrationState: "migrationComplete",
    methods: [
      { id: "microsoftauthenticator", state: "enabled" },
      { id: "sms", state: "enabled" },
    ],
    registrationCampaign: { state: "disabled", snoozeDays: 1 },
  },
  secureScore: {
    available: true,
    current: 41,
    max: 78,
    controls: [{ id: "AdminMFAV2", title: "MFA for admins", score: 7, max: 10 }],
  },
  signIns: {
    available: true,
    windowDays: 7,
    sampled: 800,
    successes: 760,
    mfaCount: 350,
    mfaRate: 46,
    legacyUsers: [{ upn: "scan@demo.fr", apps: ["Authenticated SMTP"], count: 64, last: iso(-1) }],
  },
};

const postureSummary = {
  license: "P1",
  securityDefaults: false,
  caAvailable: true,
  caEnabled: 1,
  caReportOnly: 1,
  caMfaAllUsers: false,
  caMfaAdmins: true,
  caLegacyBlock: false,
  legacyAuthBlocked: false,
  enforcement: "partial",
  registrationCampaign: false,
  smsEnabled: true,
  secureScore: { current: 41, max: 78, rate: 52.6 },
  legacySignIns: 1,
  mfaSignInRate: 46,
};

const steps = [
  {
    id: 1,
    name: "Diagnostic",
    kind: "diagnostic",
    order_index: 1,
    completed: true,
    duration_hours: 1.5,
    notes: "",
  },
  {
    id: 2,
    name: "Annonce",
    kind: "communication",
    order_index: 2,
    completed: false,
    duration_hours: null,
    notes: "",
  },
];

const events = [
  {
    id: 3,
    type: "synced",
    created_at: iso(0),
    actor_name: "Test",
    payload: { rate: 81.6, covered: 31, population: 38 },
  },
  {
    id: 2,
    type: "communication",
    created_at: iso(-19),
    actor_name: "Test",
    payload: {
      subject: "Annonce",
      body: "Bonjour à tous,\nla campagne commence.",
      sent: 38,
      failed: 1,
      template: "announcement",
      audience: "allInScope",
    },
  },
  {
    // Consignée aujourd'hui, faite avant l'annonce : rangée à sa date.
    id: 4,
    type: "communication",
    created_at: iso(0),
    actor_name: "Test",
    payload: {
      external: true,
      occurredAt: day(-25),
      channel: "meeting",
      recipientsText: "Direction",
      subject: "Réunion de lancement",
      body: "",
    },
  },
  {
    id: 1,
    type: "launched",
    created_at: iso(-20),
    actor_name: "Test",
    payload: { rate: 34.2, covered: 13, population: 38 },
  },
];

function users() {
  const row = (id, overrides) => ({
    id,
    upn: `${id}@demo.fr`,
    name: `Compte ${id}`,
    mail: `${id}@demo.fr`,
    type: "member",
    enabled: true,
    licensed: true,
    admin: false,
    roles: [],
    service: false,
    synced: false,
    department: "Fiscal",
    level: "app",
    startLevel: "none",
    methods: ["authenticator"],
    startMethods: [],
    defaultMethod: "authenticator",
    passwordless: false,
    lastSignIn: iso(-2),
    created: iso(-400),
    isNew: false,
    outcome: "enrolled",
    scopeReason: null,
    exclusion: null,
    ...overrides,
  });
  return {
    available: true,
    capturedAt: iso(0),
    startCapturedAt: iso(-20),
    hasStart: true,
    totals: {
      enrolled: 16,
      upgraded: 2,
      alreadyCovered: 13,
      pending: 7,
      regressed: 1,
      outOfScope: 6,
      left: 0,
    },
    rows: [
      row("alice", {}),
      row("bob", {
        admin: true,
        roles: ["Exchange Administrator"],
        level: "none",
        methods: [],
        outcome: "pending",
      }),
      row("carol", { level: "phone", startLevel: "app", methods: ["phone"], outcome: "regressed" }),
      row("scan", {
        service: true,
        level: "none",
        methods: [],
        outcome: "outOfScope",
        scopeReason: "service",
      }),
      row("breakglass", {
        admin: true,
        level: "none",
        methods: [],
        outcome: "outOfScope",
        scopeReason: "excluded",
        exclusion: config.scope.exclusions.bg,
      }),
    ],
  };
}

function detailFor(status) {
  const launched = status !== "en_preparation";
  const finished = status === "inactive";
  return {
    campaign: {
      id: 42,
      name: "Déploiement MFA",
      client_id: "7",
      client_name: "Cabinet Démo",
      status,
      description: "",
      start_date: iso(-20).slice(0, 10),
      end_date: iso(22).slice(0, 10),
      launched_at: launched ? iso(-20) : null,
      finished_at: finished ? iso(0) : null,
      last_capture_at: launched ? iso(0) : null,
      objectif_adoption: 95,
      config,
      closing: finished
        ? {
            summary: "Bilan",
            decisions: ["Accès conditionnel"],
            nextSteps: ["Relancer"],
            enforcementApplied: true,
            enforcementDate: iso(-2).slice(0, 10),
          }
        : {
            summary: "",
            decisions: [],
            nextSteps: [],
            enforcementApplied: false,
            enforcementDate: null,
          },
    },
    tenant: launched ? { id: "tenant-1", name: "Cabinet Démo", defaultDomain: "demo.fr" } : null,
    sources: launched
      ? { registration: "report", signInActivity: true, administrators: true }
      : null,
    summaries: {
      start: launched ? startSummary : null,
      current: launched ? currentSummary : null,
      end: finished ? currentSummary : null,
    },
    objectives: launched
      ? {
          users: { target: 95, value: 81.6, met: false, missing: 6 },
          admins: { target: 100, value: 75, met: false, missing: 1 },
          phishingResistantAdmins: { target: 100, value: 50, met: false, missing: 2 },
          allMet: false,
        }
      : null,
    comparison: launched
      ? {
          hasStart: true,
          totals: users().totals,
          transitions: { none: { app: 16, none: 7 }, phone: { app: 2 }, app: { phone: 1 } },
        }
      : null,
    posture: launched ? posture : null,
    postureSummary: launched ? postureSummary : null,
    startPostureSummary: launched ? postureSummary : null,
    insights: launched
      ? [
          { id: "adminsWithoutMfa", tone: "danger", count: 1, target: "users:adminsPending" },
          { id: "caReportOnly", tone: "warn", target: "posture" },
          { id: "regressed", tone: "warn", count: 1, target: "users:regressed" },
        ]
      : [],
    points: launched
      ? Array.from({ length: 6 }, (_, i) => ({
          captured_at: iso(-20 + i * 4),
          population: 38,
          covered: 13 + i * 3,
          admins: 4,
          admins_covered: 2 + (i > 3 ? 1 : 0),
          phishing_resistant: i > 2 ? 2 : 0,
        }))
      : [],
    steps,
    events,
  };
}

const BAD_TEXT = /undefined|NaN|\[object Object\]|null\b/;

function assertClean(label) {
  const text = document.body.textContent || "";
  const match = text.match(BAD_TEXT);
  expect(
    match ? `${label}: …${text.slice(Math.max(0, match.index - 60), match.index + 20)}…` : null,
  ).toBe(null);
}

async function renderFor(status) {
  currentDetail = detailFor(status);
  currentUsers = status === "en_preparation" ? null : users();
  render(<CampaignDetailPage campaignData={{ campaignId: 42 }} onNavigate={vi.fn()} />);
  await screen.findByRole("heading", { name: "Déploiement MFA", level: 1 });
}

describe("CampaignDetailPage", () => {
  for (const lang of ["fr", "en"]) {
    for (const status of ["en_preparation", "active", "suspendue", "inactive"]) {
      it(`renders every tab without holes (${lang}, ${status})`, async () => {
        locale = lang;
        await renderFor(status);
        assertClean(`${status} overview`);
        const tabs = screen.getAllByRole("tab");
        expect(tabs.length).toBe(7);
        for (const tab of tabs) {
          await act(async () => {
            fireEvent.click(tab);
          });
          assertClean(`${status} ${tab.textContent}`);
        }
      });
    }
  }

  it("launches a campaign in preparation after confirmation", async () => {
    locale = "fr";
    launchCampaign.mockResolvedValueOnce(detailFor("active"));
    await renderFor("en_preparation");
    fireEvent.click(screen.getAllByRole("button", { name: /Lancer la campagne/ })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toMatch(/instantané de départ/i);
    fireEvent.click(
      Array.from(dialog.querySelectorAll("button")).find((button) =>
        /Lancer/.test(button.textContent),
      ),
    );
    await waitFor(() => expect(launchCampaign).toHaveBeenCalledWith(42));
    await screen.findByText(/Suivi de l'adoption|Suivre l'adoption|Taux de protection/);
  });

  it("writes a free message without a template", async () => {
    locale = "fr";
    await renderFor("active");
    await act(async () => {
      fireEvent.click(screen.getByRole("tab", { name: /Communication/ }));
    });
    const subject = () => screen.getByLabelText("Objet");
    expect(subject().value).not.toBe("");
    fireEvent.change(screen.getByLabelText(/^Destinataires/), { target: { value: "pending" } });
    fireEvent.click(screen.getByRole("button", { name: /Message libre/ }));
    expect(subject().value).toBe("");
    expect(screen.getByLabelText("Message").value).toBe("");
    expect(screen.getByLabelText(/^Destinataires/).value).toBe("pending");
    const send = screen.getByRole("button", { name: /Envoyer/ });
    expect(send.disabled).toBe(true);
    fireEvent.change(subject(), { target: { value: "Point MFA" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Bonjour" } });
    expect(send.disabled).toBe(false);
  });

  it("lists messages oldest first as cards that open the whole message", async () => {
    locale = "fr";
    await renderFor("active");
    await act(async () => {
      fireEvent.click(screen.getByRole("tab", { name: /Communication/ }));
    });
    const cards = screen
      .getAllByRole("listitem")
      .map((item) => item.querySelector("button"))
      .filter((button) => button && /Veritas/.test(button.textContent));
    expect(cards.map((card) => card.querySelector("strong").textContent)).toEqual([
      "Réunion de lancement",
      "Annonce",
    ]);
    expect(cards[0].textContent).toMatch(/Réunion · hors Veritas/);
    expect(cards[0].textContent).toContain(day(-25));
    expect(cards[1].textContent).toMatch(/38 destinataire\(s\)/);

    fireEvent.click(cards[1]);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Bonjour à tous,\nla campagne commence.");
    expect(dialog.textContent).toMatch(/Tous les comptes du périmètre/);
    // Un envoi fait depuis Veritas ne se modifie pas.
    expect(screen.queryByRole("button", { name: /Modifier/ })).toBe(null);
    fireEvent.click(screen.getAllByRole("button", { name: "Fermer" }).at(-1));
    expect(screen.queryByRole("dialog")).toBe(null);

    fireEvent.click(cards[0]);
    expect((await screen.findByRole("dialog")).textContent).toMatch(/Aucun texte n'a été saisi/);
    expect(screen.getByRole("button", { name: /Modifier/ })).toBeTruthy();
    assertClean("message viewer");
  });

  it("adds a communication made outside Veritas, with its date", async () => {
    locale = "fr";
    addExternalCampaignCommunication.mockImplementationOnce((id, entry) =>
      Promise.resolve({
        events: [
          ...events,
          {
            id: 9,
            type: "communication",
            created_at: iso(0),
            actor_name: "Test",
            payload: { external: true, ...entry },
          },
        ],
      }),
    );
    await renderFor("active");
    await act(async () => {
      fireEvent.click(screen.getByRole("tab", { name: /Communication/ }));
    });
    // Le message en cours de rédaction peut être repris tel quel.
    fireEvent.click(screen.getByRole("button", { name: /Message libre/ }));
    fireEvent.change(screen.getByLabelText("Objet"), { target: { value: "Point MFA" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Texte complet" } });
    fireEvent.click(screen.getByRole("button", { name: /hors de Veritas/ }));
    const dialog = await screen.findByRole("dialog");
    const save = () => screen.getByRole("button", { name: "Enregistrer" });
    expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Reprendre le message/ }));
    expect(save().disabled).toBe(false);
    fireEvent.change(dialog.querySelector("input[type=date]"), { target: { value: day(-3) } });
    fireEvent.change(dialog.querySelector("select"), { target: { value: "teams" } });
    await act(async () => {
      fireEvent.click(save());
    });
    expect(addExternalCampaignCommunication).toHaveBeenCalledWith(42, {
      occurredAt: day(-3),
      channel: "teams",
      recipientsText: "",
      subject: "Point MFA",
      body: "Texte complet",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBe(null));
    const subjects = screen
      .getAllByRole("listitem")
      .map((item) => item.querySelector("button strong")?.textContent)
      .filter(Boolean);
    expect(subjects).toEqual(["Réunion de lancement", "Annonce", "Point MFA"]);
  });

  it("offers to close on the latest reading when the tenant does not answer", async () => {
    locale = "fr";
    const failure = Object.assign(new Error("timeout"), { code: "capture_timeout", status: 502 });
    finishCampaign.mockRejectedValueOnce(failure).mockResolvedValueOnce(detailFor("inactive"));
    await renderFor("active");
    fireEvent.click(screen.getAllByRole("button", { name: /Clôturer/ })[0]);
    let dialog = await screen.findByRole("dialog");
    fireEvent.click(
      Array.from(dialog.querySelectorAll("button")).find((b) => /Clôturer/.test(b.textContent)),
    );
    await waitFor(() => expect(screen.getByRole("dialog").textContent).toMatch(/dernier relevé/));
    dialog = screen.getByRole("dialog");
    fireEvent.click(
      Array.from(dialog.querySelectorAll("button")).find((b) => /Clôturer/.test(b.textContent)),
    );
    await waitFor(() => expect(finishCampaign).toHaveBeenLastCalledWith(42, { useLatest: true }));
  });
});
