import { describe, expect, it } from "vitest";
import {
  availabilityForDate,
  buildDestinationUrl,
  buildDirectionsUrls,
  cheapestInsertionIndex,
  clockToMinutes,
  computeTourSchedule,
  estimateLeg,
  minutesToClock,
  optimizeStopOrder,
} from "../tours/tourSchedule";
import {
  fitBounds,
  project,
  toViewport,
  unproject,
  visibleTiles,
  zoomAround,
} from "../tours/tourMapMath";

const PARIS = { latitude: 48.8566, longitude: 2.3522 };
const VERSAILLES = { latitude: 48.8049, longitude: 2.1204 };
/** Points on one parallel, about 1.5 km apart. */
const along = (lon: number) => ({ latitude: 48.85, longitude: lon });
const ORIGIN = along(2.3);

type Stop = Record<string, unknown> & { key: string };
const stop = (key: string, extra: Record<string, unknown> = {}): Stop => ({
  key,
  kind: "custom",
  durationMinutes: 60,
  ...extra,
});
const keys = (stops: Array<{ key?: unknown }>) => stops.map((s) => s.key);

describe("heures de la tournée", () => {
  it("convertit les heures et les minutes", () => {
    expect(clockToMinutes("08:30")).toBe(510);
    expect(clockToMinutes("8:05")).toBe(485);
    expect(clockToMinutes("24:00")).toBeNull();
    expect(clockToMinutes("")).toBeNull();
    expect(minutesToClock(510)).toBe("08:30");
    expect(minutesToClock(1500)).toBe("01:00");
  });
});

describe("trajets estimés", () => {
  it("Paris → Versailles : une vingtaine de km et une demi-heure environ", () => {
    const leg = estimateLeg(PARIS, VERSAILLES);
    expect(leg?.km).toBeGreaterThan(18);
    expect(leg?.km).toBeLessThan(28);
    expect(leg?.minutes).toBeGreaterThanOrEqual(20);
    expect(leg?.minutes).toBeLessThanOrEqual(45);
  });

  it("même endroit : pas de trajet ; sans position : trajet inconnu", () => {
    expect(estimateLeg(PARIS, { ...PARIS })).toEqual({ km: 0, minutes: 0 });
    expect(estimateLeg(PARIS, { latitude: null, longitude: null })).toBeNull();
    expect(estimateLeg(PARIS, { latitude: "", longitude: 2 })).toBeNull();
  });
});

describe("disponibilités du demandeur", () => {
  it("garde les créneaux du jour et ceux sans date, signale les autres jours", () => {
    const result = availabilityForDate(
      [
        { date: "2026-12-16", startTime: "14:00", endTime: "17:00" },
        { date: "", startTime: "09:00", endTime: "" },
        { date: "2026-12-18", startTime: "09:00", endTime: "12:00" },
      ],
      "2026-12-16",
    );
    expect(result.windows.map((w) => [w.start, w.end])).toEqual([
      [540, 1440],
      [840, 1020],
    ]);
    expect(result.otherDays).toEqual(["2026-12-18"]);
    expect(result.hasSlots).toBe(true);
  });
});

describe("horaires d'une tournée", () => {
  it("enchaîne trajets, interventions, pause et rendez-vous à heure fixe", () => {
    const schedule = computeTourSchedule({
      date: "2026-12-16",
      startTime: "08:30",
      dayEndTime: "18:00",
      start: ORIGIN,
      returnToStart: true,
      stops: [
        stop("a", along(2.32)),
        stop("pause", { kind: "break", durationMinutes: 45 }),
        stop("b", { ...along(2.34), fixedTime: "14:00", durationMinutes: 90 }),
      ],
    });
    const [a, pause, b] = schedule.rows;
    expect(a?.leg?.minutes).toBeGreaterThan(5);
    expect(a?.start).toBe(510 + (a?.leg?.minutes ?? 0));
    expect(pause?.leg).toBeNull();
    expect(pause?.legUnknown).toBe(false);
    expect(pause?.start).toBe(a?.end);
    expect(b?.start).toBe(14 * 60);
    expect(b?.wait).toBeGreaterThan(0);
    expect(b?.end).toBe(15 * 60 + 30);
    expect(schedule.returnLeg?.minutes).toBeGreaterThan(0);
    expect(schedule.finish).toBe(15 * 60 + 30 + (schedule.returnLeg?.minutes ?? 0));
    expect(schedule.totals.breakMinutes).toBe(45);
    expect(schedule.totals.workMinutes).toBe(150);
    expect(schedule.overtime).toBe(0);
  });

  it("signale retard, position inconnue, conflit, disponibilité et dépassement", () => {
    const schedule = computeTourSchedule({
      date: "2026-12-16",
      startTime: "08:30",
      dayEndTime: "11:00",
      start: PARIS,
      stops: [
        stop("far", { ...VERSAILLES, fixedTime: "08:35" }),
        stop("nowhere", { label: "Fournisseur" }),
        stop("ticket", {
          ...along(2.35),
          kind: "ticket",
          ticket: {
            status: "open",
            contactSlots: [{ date: "2026-12-16", startTime: "14:00", endTime: "16:00" }],
          },
        }),
        stop("other-day", {
          ...along(2.36),
          kind: "ticket",
          ticket: { status: "closed", contactSlots: [{ date: "2026-12-20", startTime: "09:00" }] },
        }),
      ],
      busy: [{ start: 9 * 60 + 30, end: 10 * 60, title: "Réunion" }],
    });
    const codes = schedule.rows.map((row) => row.warnings.map((w) => w.code));
    expect(codes[0]).toContain("late");
    expect(codes[0]).toContain("conflict");
    expect(codes[1]).toContain("noLocation");
    expect(schedule.rows[1]?.legUnknown).toBe(true);
    // Après un arrêt sans position, le trajet suivant est inconnu aussi.
    expect(schedule.rows[2]?.legUnknown).toBe(true);
    expect(codes[2]).toContain("outsideAvailability");
    expect(codes[3]).toEqual(expect.arrayContaining(["ticketClosed", "unavailableDay"]));
    expect(codes[3]).toContain("afterDayEnd");
    expect(schedule.overtime).toBeGreaterThan(0);
  });

  it("un rendez-vous du planning déjà dans la tournée n'est pas en conflit avec lui-même", () => {
    const schedule = computeTourSchedule({
      startTime: "09:00",
      stops: [stop("rdv", { kind: "event", eventId: 12, ...along(2.31) })],
      busy: [{ start: 9 * 60, end: 10 * 60, eventId: 12 }],
    });
    expect(schedule.rows[0]?.warnings.map((w) => w.code)).not.toContain("conflict");
  });
});

describe("optimisation de l'ordre", () => {
  const context = { date: "2026-12-16", startTime: "08:30", start: ORIGIN, returnToStart: false };

  it("visite les arrêts dans l'ordre de la route", () => {
    const stops = [stop("far", along(2.4)), stop("near", along(2.32)), stop("mid", along(2.36))];
    expect(keys(optimizeStopOrder(stops, context))).toEqual(["near", "mid", "far"]);
  });

  it("respecte un rendez-vous à heure fixe même loin", () => {
    const stops = [
      stop("near", along(2.32)),
      stop("mid", along(2.36)),
      stop("appointment", { ...along(2.4), fixedTime: "08:45" }),
    ];
    expect(keys(optimizeStopOrder(stops, context))[0]).toBe("appointment");
  });

  it("laisse en place les arrêts terminés", () => {
    const stops = [
      stop("done", { ...along(2.4), status: "done" }),
      stop("far", along(2.38)),
      stop("pause", { kind: "break" }),
      stop("near", along(2.39)),
      stop("other", along(2.3)),
    ];
    const result = keys(optimizeStopOrder(stops, context));
    expect(result[0]).toBe("done");
    expect(result).toHaveLength(5);
    expect(new Set(result)).toEqual(new Set(keys(stops)));
  });

  it("une pause sans heure suit la tournée et reste vers son heure", () => {
    // Deux longues interventions loin, deux courtes tout près : la pause de 13 h 05
    // ne doit pas tomber à 9 h 47 parce que les courtes passent devant.
    const stops = [
      stop("A", { ...along(2.5), durationMinutes: 120 }),
      stop("B", { ...along(2.52), durationMinutes: 120 }),
      stop("pause", { kind: "break" }),
      stop("C", { ...along(2.31), durationMinutes: 30 }),
      stop("D", { ...along(2.33), durationMinutes: 30 }),
    ];
    const pauseStart = (list: Stop[]) => {
      const rows = computeTourSchedule({ ...context, stops: list }).rows;
      return rows[list.findIndex((s) => s.key === "pause")]?.start ?? NaN;
    };
    const before = pauseStart(stops);
    const result = optimizeStopOrder(stops, context) as Stop[];
    expect(keys(result)).toEqual(["C", "D", "A", "pause", "B"]);
    expect(Math.abs(pauseStart(result) - before)).toBeLessThanOrEqual(60);
  });

  it("préfère tenir un rendez-vous à l'heure", () => {
    // Un arrêt proche avant le rendez-vous de 10 h 30 ferait arriver en retard.
    const stops = [
      stop("west", { ...along(2.2), durationMinutes: 60 }),
      stop("east", { ...along(2.36), durationMinutes: 45 }),
      stop("appointment", { ...along(2.45), fixedTime: "10:30", durationMinutes: 90 }),
    ];
    const result = optimizeStopOrder(stops, { ...context, startTime: "08:45" });
    const schedule = computeTourSchedule({ ...context, startTime: "08:45", stops: result });
    expect(schedule.totals.lateMinutes).toBe(0);
  });

  it("place un nouvel arrêt là où il coûte le moins", () => {
    const stops = [stop("a", along(2.32)), stop("c", along(2.4))];
    expect(cheapestInsertionIndex(stops, stop("b", along(2.36)), context)).toBe(1);
    expect(cheapestInsertionIndex(stops, stop("x", { label: "?" }), context)).toBe(2);
    const withDone = [stop("done", { ...along(2.36), status: "done" }), ...stops];
    expect(cheapestInsertionIndex(withDone, stop("b", along(2.3)), context)).toBeGreaterThan(0);
  });
});

describe("itinéraires", () => {
  it("un lien Google Maps avec départ, étapes et arrivée", () => {
    const [url] = buildDirectionsUrls([
      ORIGIN,
      along(2.32),
      { address: "1 rue de la Paix, Paris" },
      ORIGIN,
    ]);
    const params = new URL(url ?? "").searchParams;
    expect(params.get("origin")).toBe("48.850000,2.300000");
    expect(params.get("destination")).toBe("48.850000,2.300000");
    expect(params.get("waypoints")).toBe("48.850000,2.320000|1 rue de la Paix, Paris");
  });

  it("au-delà de 9 étapes, plusieurs liens qui s'enchaînent", () => {
    const points = Array.from({ length: 14 }, (_, i) => along(2.3 + i / 100));
    const urls = buildDirectionsUrls(points);
    expect(urls).toHaveLength(2);
    const first = new URL(urls[0] ?? "").searchParams;
    const second = new URL(urls[1] ?? "").searchParams;
    expect(first.get("waypoints")?.split("|")).toHaveLength(9);
    expect(second.get("origin")).toBe(first.get("destination"));
    expect(buildDestinationUrl({ latitude: null, longitude: null })).toBeNull();
  });
});

describe("carte", () => {
  it("projette et revient au même point", () => {
    const p = project(PARIS.latitude, PARIS.longitude, 12);
    const back = unproject(p.x, p.y, 12);
    expect(back.latitude).toBeCloseTo(PARIS.latitude, 6);
    expect(back.longitude).toBeCloseTo(PARIS.longitude, 6);
  });

  it("cadre tous les points dans la vue", () => {
    const points = [PARIS, VERSAILLES, along(2.4)];
    const { center, zoom } = fitBounds(points, 600, 400);
    for (const point of points) {
      const { x, y } = toViewport(point, center, zoom, 600, 400);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(600);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(400);
    }
    const tiles = visibleTiles(center, zoom, 600, 400);
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.every((tile) => tile.y >= 0 && tile.x >= 0)).toBe(true);
  });

  it("zoome autour du curseur sans déplacer le point visé", () => {
    const center = PARIS;
    const before = unproject(
      project(center.latitude, center.longitude, 12).x + 100,
      project(center.latitude, center.longitude, 12).y - 50,
      12,
    );
    const next = zoomAround(center, 12, 13, 400, 150, 600, 400);
    const after = toViewport(before, next.center, next.zoom, 600, 400);
    expect(after.x).toBeCloseTo(400, 3);
    expect(after.y).toBeCloseTo(150, 3);
  });
});
