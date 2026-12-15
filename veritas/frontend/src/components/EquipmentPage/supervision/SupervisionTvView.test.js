import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

vi.mock("../../../api/supervision/supervisionAlerts", () => ({
  fetchSupervisionAlertsHistoryPage: () => Promise.resolve({ alerts: [] }),
}));

const { default: SupervisionTvView } = await import("./SupervisionTvView");

const pressEscape = () => fireEvent.keyDown(document, { key: "Escape" });

function renderTv(props = {}) {
  const handlers = { onExit: vi.fn(), onCloseDetail: vi.fn(), onRootNode: vi.fn() };
  const view = render(
    <SupervisionTvView title="Centre" {...handlers} {...props}>
      <p>file</p>
    </SupervisionTvView>,
  );
  return { ...handlers, ...view };
}

describe("mode TV — volet d'une alerte (écran tactile)", () => {
  it("ouvre le volet dans le calque plein écran et le lui confie", () => {
    const { onRootNode } = renderTv({ detail: <aside>Volet CPU</aside> });
    const panel = screen.getByText("Volet CPU");
    const root = screen.getByRole("dialog", { name: "Centre" });
    expect(root.contains(panel)).toBe(true);
    expect(onRootNode).toHaveBeenCalledWith(root);
  });

  it("Échap referme d'abord le volet, puis le mode TV", () => {
    const { onExit, onCloseDetail, rerender } = renderTv({ detail: <aside>Volet</aside> });
    pressEscape();
    expect(onCloseDetail).toHaveBeenCalledTimes(1);
    expect(onExit).not.toHaveBeenCalled();
    rerender(
      <SupervisionTvView title="Centre" onExit={onExit} onCloseDetail={onCloseDetail}>
        <p>file</p>
      </SupervisionTvView>,
    );
    pressEscape();
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("laisse Échap à la fenêtre ouverte par-dessus (suivi, pause)", () => {
    const { onExit, onCloseDetail } = renderTv({ detail: <aside>Volet</aside>, holdDetail: true });
    pressEscape();
    expect(onCloseDetail).not.toHaveBeenCalled();
    expect(onExit).not.toHaveBeenCalled();
  });

  it("toucher à côté du volet le referme", () => {
    const { onCloseDetail } = renderTv({ detail: <aside>Volet</aside> });
    const panel = screen.getByText("Volet");
    // Le voile est le frère du tiroir qui porte le volet.
    const scrim = panel.parentElement.previousElementSibling;
    fireEvent.click(panel);
    expect(onCloseDetail).not.toHaveBeenCalled();
    fireEvent.click(scrim);
    expect(onCloseDetail).toHaveBeenCalledTimes(1);
  });

  it("se referme seul après 2 minutes sans toucher, pas pendant une fenêtre ouverte", () => {
    vi.useFakeTimers();
    try {
      const held = renderTv({ detail: <aside>Volet</aside>, holdDetail: true });
      act(() => vi.advanceTimersByTime(3 * 60 * 1000));
      expect(held.onCloseDetail).not.toHaveBeenCalled();
      held.unmount();

      const idle = renderTv({ detail: <aside>Volet</aside> });
      act(() => vi.advanceTimersByTime(60 * 1000));
      expect(idle.onCloseDetail).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(65 * 1000));
      expect(idle.onCloseDetail).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
