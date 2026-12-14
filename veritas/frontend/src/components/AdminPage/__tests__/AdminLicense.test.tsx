// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ status: null as unknown }));

vi.mock("../../../api/platform/license", () => ({
  getLicenseStatus: vi.fn(async () => api.status),
  refreshLicenseStatus: vi.fn(async () => api.status),
  activateLicense: vi.fn(),
  activateOfflineLicense: vi.fn(),
}));
vi.mock("../../../hooks/useAppGeneralSettings", () => ({ useAppLocale: () => "fr" }));
vi.mock("../AdminPlatformShell", () => ({
  default: ({ children }: { children: unknown }) => children,
}));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn() } }));

const { default: AdminLicense } = await import("../platform/AdminLicense");

afterEach(cleanup);

describe("AdminLicense", () => {
  it("shows a compact summary of an active Pro licence", async () => {
    api.status = {
      hasLicenseKey: true,
      keyHint: "••••-7B0B-BEBB",
      license: {
        valid: true,
        status: "active",
        companyName: "Veritas",
        agentCount: 99,
        checkedAt: "2026-12-11T20:16:00Z",
        billingUrl: "https://billing.veritas-msp.com",
      },
    };
    render(<AdminLicense />);
    expect(await screen.findByText("Veritas Pro")).toBeTruthy();
    expect(screen.getByText("99")).toBeTruthy();
    expect(screen.getByText("••••-7B0B-BEBB")).toBeTruthy();
    expect(screen.queryByText(/billing.veritas-msp.com/)).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();

    fireEvent.click(screen.getByText("Changer de clé"));
    expect(screen.getByRole("textbox")).toBeTruthy();
    fireEvent.click(screen.getByText("Annuler"));
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
  });

  it("asks for a key when there is no licence", async () => {
    api.status = { hasLicenseKey: false, license: { valid: false, status: "missing" } };
    render(<AdminLicense />);
    expect(await screen.findByText("Veritas Community")).toBeTruthy();
    expect(screen.getByRole("textbox")).toBeTruthy();
    expect(screen.queryByText("Revérifier")).toBeNull();
  });
});
