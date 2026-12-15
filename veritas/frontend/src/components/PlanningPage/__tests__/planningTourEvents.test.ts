import { describe, expect, it } from "vitest";
import { isPlanningEventDraggable } from "../planningEventMove";

describe("événements créés par une tournée", () => {
  it("ne se déplacent pas dans le calendrier (la tournée les replacerait)", () => {
    expect(isPlanningEventDraggable({ id: 12, isTourStop: true })).toBe(false);
    expect(isPlanningEventDraggable({ id: 12 })).toBe(true);
  });
});
