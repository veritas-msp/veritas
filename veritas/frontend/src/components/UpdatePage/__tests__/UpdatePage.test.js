import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAdminNavSections } from "../../AdminPage/adminPanelI18n";

vi.mock("../../../api/platform/updater", () => ({
  getUpdaterStatus: vi.fn(() =>
    Promise.resolve({
      available: true,
      busy: false,
      repoUrl: "https://github.com/veritas-msp/veritas",
      info: {
        branch: "main",
        behind: 9,
        current: { version: "2.1.32", commit: "8f6d427f" },
        remote: { version: "2.1.38", commit: "c795a10e" },
      },
      status: { state: "idle" },
      releases: { upcoming: [] },
    }),
  ),
  checkForUpdates: vi.fn(),
  startUpdate: vi.fn(),
}));
vi.mock("../../../hooks/useAppGeneralSettings", () => ({ useAppLocale: () => "fr" }));
vi.mock("../../../hooks/useUpdateAvailable", () => ({ publishUpdaterState: vi.fn() }));
// Icônes : le chargement asynchrone d'Iconify peut finir après le test. Inutiles ici.
vi.mock("@iconify/react", () => ({ Icon: () => null }));

const { default: UpdatePage } = await import("../UpdatePage");

afterEach(cleanup);

const maintenanceButton = () => screen.findByRole("button", { name: /Message de maintenance/ });

describe("UpdatePage — message de maintenance", () => {
  it("opens the maintenance page of the administration it is shown in", async () => {
    const onNavigate = vi.fn();
    const onOpenPage = vi.fn();
    render(<UpdatePage onNavigate={onNavigate} onOpenPage={onOpenPage} />);
    fireEvent.click(await maintenanceButton());
    expect(onNavigate).toHaveBeenCalledWith("maintenance");
    expect(onOpenPage).not.toHaveBeenCalled();
  });

  it("opens the administration on the maintenance page from the account menu", async () => {
    const onOpenPage = vi.fn();
    render(<UpdatePage onOpenPage={onOpenPage} />);
    fireEvent.click(await maintenanceButton());
    expect(onOpenPage).toHaveBeenCalledWith("Admin", { tab: "maintenance" });
  });

  it("lists the maintenance message in the Platform section, after Update", () => {
    const sections = buildAdminNavSections("fr");
    const platform = sections.find((s) => s.id === "platform");
    const keys = platform.items.map((i) => i.key);
    expect(keys.indexOf("maintenance")).toBe(keys.indexOf("updates") + 1);
    const elsewhere = sections.filter(
      (s) => s.id !== "platform" && s.items.some((i) => i.key === "maintenance"),
    );
    expect(elsewhere).toEqual([]);
  });
});
