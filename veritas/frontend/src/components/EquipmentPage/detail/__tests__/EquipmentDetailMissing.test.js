import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Fiche ouverte depuis une ancienne alerte (id + client seulement) d'un matériel qui
 * n'existe plus : la page le dit au lieu d'afficher un formulaire qui échoue.
 */
afterEach(cleanup);

beforeAll(() => {
  globalThis.ResizeObserver =
    globalThis.ResizeObserver ||
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  globalThis.fetch = vi.fn(() =>
    Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => "" }),
  );
});

vi.mock("../../../../contexts/PermissionsContext", () => ({
  usePermissions: () => ({ can: () => true, isAdmin: true, realIsAdmin: true }),
}));
vi.mock("../../../../hooks/useTheme", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../../../contexts/AuthContext", async (importOriginal) => ({
  ...(await importOriginal()),
  useAuthContext: () => ({ user: { id: "u1", username: "Tech" }, userRole: "admin" }),
}));
vi.mock("../../../../hooks/useEntitySubscription", () => ({
  useEntitySubscription: () => ({
    subscribed: false,
    notifyInapp: false,
    notifyEmail: false,
    loading: false,
    saving: false,
    toggleSubscribe: vi.fn(),
    setChannels: vi.fn(),
  }),
}));
vi.mock("../../../../hooks/useCheckMKIntegrationEnabled", () => ({
  useCheckMKIntegrationEnabled: () => ({ enabled: true, loaded: true }),
}));

let hardwareList = [];
vi.mock("../../../../api/equipment/equipment", async (importOriginal) => ({
  ...(await importOriginal()),
  getClientHardwareEquipment: vi.fn(() => Promise.resolve(hardwareList)),
}));

const { default: EquipmentDetailPage } = await import("../EquipmentDetailPage");
const { AppGeneralSettingsProvider } =
  await import("../../../../contexts/AppGeneralSettingsContext");

const STUB = {
  id: "11111111-1111-4111-8111-111111111111",
  dbId: "11111111-1111-4111-8111-111111111111",
  clientId: 22,
  name: "26508-SVP-SRV-IMP",
};

describe("EquipmentDetailPage — matériel disparu", () => {
  it("dit que l'équipement n'existe plus et permet de fermer l'onglet", async () => {
    hardwareList = [];
    const onUpdate = vi.fn();
    render(
      <AppGeneralSettingsProvider>
        <EquipmentDetailPage equipment={STUB} onUpdate={onUpdate} onNavigate={vi.fn()} />
      </AppGeneralSettingsProvider>,
    );
    expect(await screen.findByText("Cet équipement n'existe plus")).toBeTruthy();
    expect(screen.getByText(/26508-SVP-SRV-IMP/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Fermer l'onglet/ }));
    expect(onUpdate).toHaveBeenCalledWith(null);
  });

  it("garde la fiche quand le matériel est toujours dans le parc", async () => {
    const found = { ...STUB, type: "Serveurs", rawData: { id: STUB.id, nom: STUB.name, data: {} } };
    hardwareList = [found];
    const onUpdate = vi.fn();
    render(
      <AppGeneralSettingsProvider>
        <EquipmentDetailPage equipment={STUB} onUpdate={onUpdate} onNavigate={vi.fn()} />
      </AppGeneralSettingsProvider>,
    );
    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledWith(found));
    expect(screen.queryByText("Cet équipement n'existe plus")).toBeNull();
  });
});
