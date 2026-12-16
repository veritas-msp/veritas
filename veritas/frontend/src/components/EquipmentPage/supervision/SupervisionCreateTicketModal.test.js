import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import SupervisionCreateTicketModal from "./SupervisionCreateTicketModal";

vi.mock("../../../hooks/useAppGeneralSettings", () => ({ useAppLocale: () => "fr" }));

afterEach(cleanup);

describe("SupervisionCreateTicketModal", () => {
  it("offers the three blocks and hands back the chosen one", () => {
    const onChoose = vi.fn();
    render(<SupervisionCreateTicketModal open subtitle="SRV-AD01 — PING" onChoose={onChoose} />);
    expect(screen.getByRole("dialog", { name: "Créer un ticket" })).toBeTruthy();
    expect(screen.getByText("Ticket de support")).toBeTruthy();
    expect(screen.getByText("Ticket de prestation")).toBeTruthy();
    fireEvent.click(screen.getByText("Projet"));
    expect(onChoose).toHaveBeenCalledWith("project");
  });

  it("shows only the blocks the user may create, and closes on Escape", () => {
    const onClose = vi.fn();
    render(
      <SupervisionCreateTicketModal
        open
        alertCount={3}
        targets={["support"]}
        onChoose={() => {}}
        onClose={onClose}
      />,
    );
    expect(screen.queryByText("Ticket de prestation")).toBeNull();
    expect(screen.queryByText("Projet")).toBeNull();
    expect(screen.getByText(/les 3 alertes du suivi/)).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("renders nothing while closed", () => {
    render(<SupervisionCreateTicketModal open={false} onChoose={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
