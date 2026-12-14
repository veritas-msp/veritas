import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const createClientCampaign = vi.fn();
const updateCampaign = vi.fn();
const getClientOffice365Credentials = vi.fn();

vi.mock("../../../api/campaigns", () => ({
  createClientCampaign: (...args) => createClientCampaign(...args),
  updateCampaign: (...args) => updateCampaign(...args),
}));
vi.mock("../../../api/clients/clients", () => ({
  fetchClientsList: vi.fn(() =>
    Promise.resolve([
      { id: 7, name: "ACME" },
      { id: 8, name: "Globex" },
    ]),
  ),
}));
vi.mock("../../../api/integrations/clientOffice365", () => ({
  getClientOffice365Credentials: (...args) => getClientOffice365Credentials(...args),
  unwrapOffice365CredentialsList: (result) => result?.credentialsList || [],
}));
vi.mock("../../../hooks/useAppGeneralSettings", () => ({
  useAppLocale: () => "fr",
  useAppFormatters: () => ({
    formatDate: (value) => String(value).slice(0, 10),
    formatDateTime: (value) => String(value).slice(0, 16),
    formatTime: (value) => String(value).slice(11, 16),
  }),
}));
vi.mock("../../../utils/toast", () => ({ showSuccess: vi.fn(), showError: vi.fn() }));
// Icônes : le chargement asynchrone d'Iconify finit parfois après la fin du test
// (« window is not defined » en CI). Le test n'en a pas besoin.
vi.mock("@iconify/react", () => ({ Icon: () => null }));

const { default: CampaignWizard } = await import("../CampaignWizard");

afterEach(cleanup);
beforeEach(() => {
  createClientCampaign.mockReset();
  updateCampaign.mockReset();
  getClientOffice365Credentials.mockReset();
  getClientOffice365Credentials.mockResolvedValue({
    credentialsList: [
      { id: 5, tenantId: "11111111-2222-3333-4444-555555555555", tenantName: "Contoso" },
    ],
  });
});

const next = () => fireEvent.click(screen.getByRole("button", { name: /Suivant/ }));

describe("CampaignWizard — création", () => {
  it("walks through every step and sends the full scoping", async () => {
    const onCreated = vi.fn();
    createClientCampaign.mockResolvedValue({ id: 42, name: "Déploiement MFA — ACME" });
    render(
      <CampaignWizard
        open
        onClose={vi.fn()}
        lockedClient={{ id: 7, name: "ACME" }}
        onCreated={onCreated}
      />,
    );

    const tenant = await screen.findByRole("radio", { name: /Contoso/ });
    expect(tenant.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByDisplayValue("Déploiement MFA — ACME")).toBeTruthy();

    next();
    expect(screen.getByRole("heading", { name: "Calendrier et objectifs" })).toBeTruthy();
    fireEvent.change(
      screen.getByLabelText("Comptes protégés", { selector: "input[type=number]" }),
      {
        target: { value: "90" },
      },
    );

    next();
    fireEvent.click(screen.getByRole("radio", { name: /Accès conditionnel/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Application TOTP/ }));

    next();
    fireEvent.click(screen.getByRole("switch", { name: /Inclure les invités externes/ }));
    fireEvent.change(screen.getByLabelText("E-mail de contact"), {
      target: { value: "it@acme.fr" },
    });

    next();
    const summary = screen.getByRole("heading", { name: "Récapitulatif" });
    expect(summary).toBeTruthy();
    expect(screen.getByText("Accès conditionnel")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Créer la campagne/ }));
    await waitFor(() =>
      expect(onCreated).toHaveBeenCalledWith({ id: 42, name: expect.any(String) }),
    );

    const [clientId, payload] = createClientCampaign.mock.calls[0];
    expect(clientId).toBe("7");
    expect(payload).toMatchObject({
      name: "Déploiement MFA — ACME",
      tenant_id: "11111111-2222-3333-4444-555555555555",
      azure_credential_id: "5",
      locale: "fr",
      config: {
        objectives: { usersRate: 90, adminsRate: 100, phishingResistantAdmins: false },
        scope: { includeGuests: true, includeUnlicensed: false, excludeServiceAccounts: true },
        enforcement: { mode: "conditionalAccess", strength: "mfa", blockLegacyAuth: true },
        methods: {
          allowed: ["authenticator", "fido2", "windowsHello"],
          preferred: "authenticator",
        },
        communication: { contactEmail: "it@acme.fr" },
      },
    });
    expect(payload.config.scope.exclusions).toBeUndefined();
    expect(payload.start_date < payload.end_date).toBe(true);
  });

  it("blocks the step when the strength and the methods disagree", async () => {
    render(<CampaignWizard open onClose={vi.fn()} lockedClient={{ id: 7, name: "ACME" }} />);
    await screen.findByRole("radio", { name: /Contoso/ });
    next();
    next();
    fireEvent.click(screen.getByRole("radio", { name: "Résistante au phishing" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Clé FIDO2/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Windows Hello/ }));
    expect(screen.getByText(/demande FIDO2 ou Windows Hello/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Suivant/ }).disabled).toBe(true);
  });

  it("explains when the client has no Microsoft 365 tenant", async () => {
    getClientOffice365Credentials.mockResolvedValue({ credentialsList: [] });
    render(<CampaignWizard open onClose={vi.fn()} lockedClient={{ id: 7, name: "ACME" }} />);
    expect(await screen.findByText(/n'a pas de tenant Microsoft 365 configuré/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Suivant/ }).disabled).toBe(true);
  });

  it("lets the user pick a client when none is imposed", async () => {
    render(<CampaignWizard open onClose={vi.fn()} />);
    const combo = screen.getByRole("combobox", { name: "Client" });
    fireEvent.focus(combo);
    fireEvent.change(combo, { target: { value: "glo" } });
    const listbox = await screen.findByRole("listbox");
    await waitFor(() => expect(within(listbox).getByText("Globex")).toBeTruthy());
    fireEvent.click(within(listbox).getByText("Globex"));
    await screen.findByRole("radio", { name: /Contoso/ });
    expect(getClientOffice365Credentials).toHaveBeenCalledWith("8");
    expect(screen.getByDisplayValue("Déploiement MFA — Globex")).toBeTruthy();
  });
});

describe("CampaignWizard — cadrage d'une campagne lancée", () => {
  const campaign = {
    id: 12,
    client_id: "7",
    client_name: "ACME",
    name: "MFA ACME",
    description: "Exigence de l'assureur",
    start_date: "2026-12-01",
    end_date: "2027-01-15",
    launched_at: "2026-12-02T09:00:00Z",
    tenant_id: "11111111-2222-3333-4444-555555555555",
    azure_credential_id: 5,
    config: {
      objectives: { usersRate: 95, adminsRate: 100, phishingResistantAdmins: true },
      scope: {
        includeGuests: false,
        includeUnlicensed: false,
        excludeServiceAccounts: true,
        exclusions: { u1: { reason: "breakGlass" } },
      },
      enforcement: {
        mode: "securityDefaults",
        strength: "mfa",
        blockLegacyAuth: true,
        registrationCampaign: false,
        gracePeriodDays: 7,
        notes: "",
      },
      methods: { allowed: ["authenticator"], preferred: "authenticator", notes: "" },
      communication: { contactName: "Léa", contactEmail: "", supportInfo: "" },
    },
  };

  it("saves without touching the tenant or the exclusions", async () => {
    const onSaved = vi.fn();
    updateCampaign.mockResolvedValue({ campaign: { ...campaign } });
    render(
      <CampaignWizard
        open
        onClose={vi.fn()}
        campaign={campaign}
        onSaved={onSaved}
        initialStep="scope"
      />,
    );
    expect(screen.getByRole("heading", { name: "Périmètre" })).toBeTruthy();
    expect(screen.getByText("1 compte(s) exclu(s) actuellement")).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: /Inclure les comptes sans licence/ }));

    fireEvent.click(screen.getByRole("button", { name: /Solution retenue/ }));
    expect(
      screen
        .getByRole("radio", { name: /Paramètres de sécurité par défaut/ })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(screen.getByText(/ne permettent aucune exclusion/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Client et tenant/ }));
    await screen.findByText(/Le tenant ne peut plus changer/);

    fireEvent.click(screen.getByRole("button", { name: /Enregistrer/ }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [id, patch] = updateCampaign.mock.calls[0];
    expect(id).toBe(12);
    expect(patch.azure_credential_id).toBeUndefined();
    expect(patch.config.scope).toEqual({
      includeGuests: false,
      includeUnlicensed: true,
      excludeServiceAccounts: true,
    });
    expect(patch).toMatchObject({
      name: "MFA ACME",
      start_date: "2026-12-01",
      end_date: "2027-01-15",
      config: {
        objectives: { phishingResistantAdmins: true },
        enforcement: { gracePeriodDays: 7 },
      },
    });
  });
});
