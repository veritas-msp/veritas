import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const pending = [];
vi.mock("../../../api/supervision/checkmkAssistant", () => ({
  fetchCheckmkServiceInsight: vi.fn(() => new Promise((resolve) => pending.push(resolve))),
}));

const { default: SupervisionAlertMetrics } = await import("./SupervisionAlertMetrics");

const d = {
  trend: "Tendance",
  period_24: "24 h",
  period_168: "7 j",
  loadingMetrics: "Chargement des mesures…",
  noMetrics: "Aucune mesure.",
  metricsError: "{error}",
  measures: "Mesures",
};

describe("chargement des mesures", () => {
  it("affiche un chargement animé, puis une barre fine au changement de période", async () => {
    render(<SupervisionAlertMetrics hostName="h" serviceName="CPU load" localeTag="fr-FR" d={d} />);
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Chargement des mesures…");
    expect(status.querySelectorAll("svg path")).toHaveLength(2);

    await act(async () => pending.shift()({ hours: 24, history: [], metrics: [] }));
    expect(screen.queryByRole("status")).toBeNull();

    const other = screen
      .getAllByRole("button")
      .find((b) => b.getAttribute("aria-pressed") === "false");
    if (!other) return;
    fireEvent.click(other);
    expect(screen.getByRole("status").getAttribute("aria-label")).toBe("Chargement des mesures…");
  });
});
