// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import moment from "moment";
import "moment/dist/locale/fr";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ComponentType } from "react";
import PlanningWeekResourceView from "../PlanningWeekResourceView";

// Composant JS : les props du test ne couvrent pas tous ses rappels.
const WeekView = PlanningWeekResourceView as unknown as ComponentType<Record<string, unknown>>;

/** Élément i d'une liste, qui doit exister. */
function at<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`élément ${index} absent`);
  return item;
}

const weekCopy = {
  weekView: {
    agents: "Agents",
    weekShort: "Sem. {week}",
    emptyAgents: "Aucun agent",
    openDay: "Afficher cette journée",
  },
};

beforeAll(() => {
  moment.locale("fr");
});
afterEach(cleanup);

/** Semaine du lundi 14 décembre 2026, un agent, grille de 70 cases (7 jours × 8 h–18 h). */
function renderWeek(props: Record<string, unknown> = {}) {
  const utils = render(
    <WeekView
      currentDate={new Date(2026, 11, 16)}
      events={[]}
      agents={[{ id: "7", name: "Alice" }]}
      weekCopy={weekCopy}
      {...props}
    />,
  );
  const cells = Array.from(utils.container.querySelectorAll<HTMLElement>('[title*=" · "]'));
  const grid = cells[0]?.parentElement;
  if (grid) {
    // 700 px de large : une case = 10 px.
    grid.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 700, bottom: 50, width: 700, height: 50 }) as DOMRect;
  }
  return { ...utils, cells };
}

describe("vue semaine : création par clic ou glisser", () => {
  it("glisser de 10 h à 13 h le mercredi crée de 10:00 à 14:00 pour cet agent", () => {
    const onSelectSlot = vi.fn();
    const { cells } = renderWeek({ onSelectSlot });
    expect(cells).toHaveLength(70);
    // Case 22 = mercredi (jour 2), 10 h (heure 2).
    fireEvent.pointerDown(at(cells, 22), { button: 0, clientX: 225 });
    fireEvent.pointerMove(window, { clientX: 255 });
    fireEvent.pointerUp(window, { clientX: 255 });
    expect(onSelectSlot).toHaveBeenCalledTimes(1);
    const slot = at(onSelectSlot.mock.calls, 0)[0];
    expect(slot).toMatchObject({ action: "select", agentId: "7" });
    expect(moment(slot.start).format("YYYY-MM-DD HH:mm")).toBe("2026-12-16 10:00");
    expect(moment(slot.end).format("YYYY-MM-DD HH:mm")).toBe("2026-12-16 14:00");
  });

  it("glisser vers la gauche donne la même plage dans l'ordre", () => {
    const onSelectSlot = vi.fn();
    const { cells } = renderWeek({ onSelectSlot });
    fireEvent.pointerDown(at(cells, 25), { button: 0, clientX: 255 });
    fireEvent.pointerMove(window, { clientX: 225 });
    fireEvent.pointerUp(window);
    const slot = at(onSelectSlot.mock.calls, 0)[0];
    expect(moment(slot.start).format("HH:mm")).toBe("10:00");
    expect(moment(slot.end).format("HH:mm")).toBe("14:00");
  });

  it("un simple clic crée une heure", () => {
    const onSelectSlot = vi.fn();
    const { cells } = renderWeek({ onSelectSlot });
    fireEvent.pointerDown(at(cells, 0), { button: 0, clientX: 5 });
    fireEvent.pointerUp(window);
    const slot = at(onSelectSlot.mock.calls, 0)[0];
    expect(slot.action).toBe("click");
    expect(moment(slot.start).format("YYYY-MM-DD HH:mm")).toBe("2026-12-14 08:00");
    expect(moment(slot.end).format("HH:mm")).toBe("09:00");
  });

  it("un geste annulé (défilement tactile) ne crée rien", () => {
    const onSelectSlot = vi.fn();
    const { cells } = renderWeek({ onSelectSlot });
    fireEvent.pointerDown(at(cells, 3), { button: 0, clientX: 35 });
    fireEvent.pointerCancel(window);
    fireEvent.pointerUp(window);
    expect(onSelectSlot).not.toHaveBeenCalled();
  });

  it("un clic sur l'en-tête d'un jour ouvre ce jour", () => {
    const onDayClick = vi.fn();
    const { getAllByTitle } = renderWeek({ onDayClick });
    fireEvent.click(at(getAllByTitle("Afficher cette journée"), 4));
    expect(moment(at(onDayClick.mock.calls, 0)[0]).format("YYYY-MM-DD")).toBe("2026-12-18");
  });
});
