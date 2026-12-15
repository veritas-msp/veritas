import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildSiteAddress,
  buildStopEventDescription,
  buildStopEventTitle,
  clockToMinutes,
  decodeEventMeta,
  fillMissingSchedule,
  formatTourDateLabel,
  minutesToClock,
  normalizeCandidateScope,
  normalizeClientSites,
  normalizeStopStatus,
  parseClockTime,
  parseTourDate,
  parseTourPayload,
  redactStop,
  resolveTicketSite,
  stopWallClockRange,
} from "../utils/planning/tourHelpers.js";
import {
  GeocodingError,
  geocodeAddress,
  normalizeGeocodeQuery,
  parseGeocoderResults,
  resetGeocodingStateForTests,
} from "../services/platform/geocodingService.js";

const TECH = "3f1c2b8e-6a0d-4c1e-9f3a-1b2c3d4e5f60";
const TICKET = "8d7e6f5a-4b3c-4d2e-8f1a-0b9c8d7e6f5a";
const STOP = "0b9c8d7e-6f5a-4b3c-9d2e-8f1a3f1c2b8e";

describe("tournées : dates et heures", () => {
  it("n'accepte que de vrais jours du calendrier", () => {
    expect(parseTourDate("2026-12-16")).toBe("2026-12-16");
    expect(parseTourDate(" 2026-12-16 ")).toBe("2026-12-16");
    expect(parseTourDate("2026-02-30")).toBeNull();
    expect(parseTourDate("16/12/2026")).toBeNull();
    expect(parseTourDate("2026-12-16'; DROP TABLE x")).toBeNull();
  });

  it("lit les heures au format 24 h", () => {
    expect(parseClockTime("8:05")).toBe("08:05");
    expect(parseClockTime("08:05:00")).toBe("08:05");
    expect(parseClockTime("24:00")).toBeNull();
    expect(parseClockTime("12h30")).toBeNull();
    expect(clockToMinutes("09:30")).toBe(570);
    expect(minutesToClock(570)).toBe("09:30");
    expect(minutesToClock(2000)).toBe("23:59");
  });

  it("formate la date des notifications à la française", () => {
    expect(formatTourDateLabel("2026-12-16")).toBe("16/12/2026");
  });
});

describe("tournées : validation de l'enregistrement", () => {
  it("exige un technicien et un jour", () => {
    const { errors } = parseTourPayload({ technicianId: "x", date: "demain" });
    expect(errors).toEqual(expect.arrayContaining(["technicianId", "date"]));
  });

  it("normalise une tournée valide et ses arrêts", () => {
    const { values, errors } = parseTourPayload({
      technicianId: TECH.toUpperCase(),
      date: "2026-12-16",
      startTime: "8:00",
      startLabel: "  Agence  ",
      startLatitude: "48.8566",
      startLongitude: 2.3522,
      returnToStart: "false",
      publish: true,
      stops: [
        {
          id: STOP,
          kind: "ticket",
          ticketId: TICKET,
          clientId: "12",
          durationMinutes: 90,
          fixedTime: "14:00",
          travelKm: "12.34",
          latitude: 48.9,
          longitude: 2.4,
        },
        { kind: "break", durationMinutes: 45 },
        { kind: "custom", label: "Fournisseur", address: "1 rue de la Paix, Paris" },
      ],
    });
    expect(errors).toEqual([]);
    expect(values).toMatchObject({
      technicianId: TECH,
      startTime: "08:00",
      dayEndTime: "18:00",
      startLabel: "Agence",
      startLatitude: 48.8566,
      returnToStart: false,
      publish: true,
    });
    expect(values.stops[0]).toMatchObject({
      id: STOP,
      kind: "ticket",
      ticketId: TICKET,
      clientId: 12,
      durationMinutes: 90,
      fixedTime: "14:00",
      travelKm: 12.3,
    });
    expect(values.stops[1]).toMatchObject({ kind: "break", durationMinutes: 45, ticketId: null });
    expect(values.stops[2]).toMatchObject({ kind: "custom", label: "Fournisseur" });
  });

  it("refuse les arrêts incomplets ou incohérents", () => {
    const { errors } = parseTourPayload({
      technicianId: TECH,
      date: "2026-12-16",
      stops: [
        { kind: "ticket" },
        { kind: "event", eventId: "abc" },
        { kind: "custom" },
        { kind: "teleport" },
        { kind: "break", durationMinutes: 5000 },
        { kind: "custom", label: "A", latitude: 120, longitude: 2 },
        { kind: "event", eventId: 4 },
        { kind: "event", eventId: 4 },
      ],
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        "stops[0].ticketId",
        "stops[1].eventId",
        "stops[2].label",
        "stops[3].kind",
        "stops[4].durationMinutes",
        "stops[5].coordinates",
        "stops[7].eventId",
      ]),
    );
  });

  it("limite le nombre d'arrêts", () => {
    const stops = Array.from({ length: 41 }, () => ({ kind: "break" }));
    const { errors, values } = parseTourPayload({ technicianId: TECH, date: "2026-12-16", stops });
    expect(errors).toContain("stops");
    expect(values.stops).toHaveLength(40);
  });

  it("ne garde que les statuts et périmètres connus", () => {
    expect(normalizeStopStatus("DONE")).toBe("done");
    expect(normalizeStopStatus("archived")).toBeNull();
    expect(normalizeCandidateScope("unassigned")).toBe("unassigned");
    expect(normalizeCandidateScope("everything")).toBe("technician");
  });
});

describe("tournées : horaires et événements", () => {
  it("garde les horaires calculés par l'éditeur", () => {
    const stops = [{ plannedStart: "09:00", plannedEnd: "10:00", durationMinutes: 60 }];
    expect(fillMissingSchedule("08:00", stops)[0]).toMatchObject({ plannedStart: "09:00" });
  });

  it("enchaîne les arrêts quand un horaire manque, en respectant les rendez-vous", () => {
    const scheduled = fillMissingSchedule("08:00", [
      { travelMinutes: 20, durationMinutes: 60 },
      { travelMinutes: 10, durationMinutes: 30, fixedTime: "11:00" },
      { travelMinutes: 15, durationMinutes: 45 },
    ]);
    expect(scheduled.map((s) => [s.plannedStart, s.plannedEnd])).toEqual([
      ["08:20", "09:20"],
      ["11:00", "11:30"],
      ["11:45", "12:30"],
    ]);
  });

  it("donne des bornes d'événement valides même sans fin", () => {
    expect(
      stopWallClockRange("2026-12-16", { plannedStart: "09:00", plannedEnd: "10:30" }),
    ).toEqual({ start: "2026-12-16 09:00:00", end: "2026-12-16 10:30:00" });
    expect(
      stopWallClockRange("2026-12-16", {
        plannedStart: "09:00",
        plannedEnd: "09:00",
        durationMinutes: 0,
      }),
    ).toEqual({ start: "2026-12-16 09:00:00", end: "2026-12-16 09:15:00" });
    const late = stopWallClockRange("2026-12-16", { plannedStart: "23:59", durationMinutes: 60 });
    expect(late.end > late.start).toBe(true);
  });

  it("titre l'événement d'après le ticket, sinon le libellé ou l'entreprise", () => {
    expect(
      buildStopEventTitle({ kind: "ticket" }, { ticketNumber: "42", ticketTitle: "Imprimante HS" }),
    ).toBe("#42 · Imprimante HS");
    expect(buildStopEventTitle({ kind: "custom", label: "" }, { clientName: "ACME" })).toBe("ACME");
    expect(buildStopEventTitle({ kind: "custom" }, { fallback: "Intervention" })).toBe(
      "Intervention",
    );
    expect(buildStopEventTitle({ kind: "custom", label: "x".repeat(300) }, {})).toHaveLength(255);
  });

  it("écrit des métadonnées que le planning sait relire", () => {
    const meta = {
      tourStop: true,
      ticketId: TICKET,
      ticketNumber: "42",
      note: "Rénové à Montréal",
    };
    const description = buildStopEventDescription("Code portail 1234", meta);
    expect(description.startsWith("Code portail 1234")).toBe(true);
    expect(decodeEventMeta(description)).toEqual(meta);
    // Décodage du navigateur (planning) : atob + UTF-8.
    const encoded = (description.split("<!--VERITAS_EVENT_META:")[1] ?? "").replace("-->", "");
    expect(JSON.parse(decodeURIComponent(escape(atob(encoded))))).toEqual(meta);
  });

  it("masque le détail d'un arrêt d'un planning privé, lieu compris", () => {
    const redacted = redactStop({
      label: "Client",
      ticketId: TICKET,
      notes: "x",
      kind: "ticket",
      address: "1 rue de la Paix, Paris",
      latitude: 48.8686,
      longitude: 2.3317,
      travelKm: 12.4,
      plannedStart: "09:00",
      plannedEnd: "10:00",
    });
    expect(redacted).toMatchObject({
      label: "",
      address: "",
      ticketId: null,
      notes: "",
      latitude: null,
      longitude: null,
      travelKm: null,
      privacyRedacted: true,
    });
    // Les collègues voient encore quand le technicien est occupé.
    expect(redacted).toMatchObject({ plannedStart: "09:00", plannedEnd: "10:00" });
  });
});

describe("tournées : sites des entreprises", () => {
  const sites = normalizeClientSites([
    "Entrepôt",
    {
      id: "s1",
      name: "Siège",
      addressStreet: "1 rue A",
      addressPostalCode: "75001",
      addressCity: "Paris",
      latitude: "48.86",
      longitude: "2.34",
      isPrimary: true,
    },
    { id: "s2", name: "Agence Genève", addressCity: "Genève", addressCountry: "Suisse" },
    { id: "s3" },
  ]);

  it("lit les sites, anciens formats compris", () => {
    expect(sites.map((site) => site.id)).toEqual(["legacy-0", "s1", "s2"]);
    expect(sites[1]).toMatchObject({ latitude: 48.86, longitude: 2.34 });
    expect(buildSiteAddress(sites[1])).toBe("1 rue A, 75001 Paris");
    expect(buildSiteAddress(sites[2])).toBe("Genève, Suisse");
  });

  it("choisit le site du ticket, puis son nom, puis le site principal", () => {
    expect(resolveTicketSite({ sites, siteId: "s2" })?.id).toBe("s2");
    expect(resolveTicketSite({ sites, siteName: "entrepôt" })?.id).toBe("legacy-0");
    expect(resolveTicketSite({ sites, siteId: "inconnu" })?.id).toBe("s1");
    expect(resolveTicketSite({ sites: [] })).toBeNull();
  });
});

describe("géocodage côté serveur", () => {
  afterEach(() => {
    resetGeocodingStateForTests();
    delete process.env.GEOCODER_DISABLED;
  });

  it("filtre les requêtes et les réponses invalides", () => {
    expect(normalizeGeocodeQuery("  1   rue   A ")).toBe("1 rue A");
    expect(normalizeGeocodeQuery("ab")).toBeNull();
    expect(
      parseGeocoderResults(
        [
          { lat: "48.85", lon: "2.35", display_name: "Paris" },
          { lat: "x", lon: "2" },
        ],
        5,
      ),
    ).toEqual([{ latitude: 48.85, longitude: 2.35, label: "Paris" }]);
    expect(parseGeocoderResults(null)).toEqual([]);
  });

  it("interroge le service une fois puis répond depuis le cache", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => [{ lat: "45.76", lon: "4.83", display_name: "Lyon" }],
    }));
    const first = await geocodeAddress("Place Bellecour, Lyon", { fetchImpl });
    const second = await geocodeAddress("place bellecour,   lyon", { fetchImpl });
    expect(first).toEqual([{ latitude: 45.76, longitude: 4.83, label: "Lyon" }]);
    expect(second).toEqual(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      URL,
      { headers: Record<string, string> },
    ];
    expect(String(url)).toContain("format=jsonv2");
    expect(init.headers["User-Agent"]).toMatch(/Veritas/);
  });

  it("signale un service injoignable ou désactivé", async () => {
    const failing = vi.fn(async () => ({ ok: false, json: async () => [] }));
    await expect(geocodeAddress("Rue inconnue 12", { fetchImpl: failing })).rejects.toBeInstanceOf(
      GeocodingError,
    );
    process.env.GEOCODER_DISABLED = "true";
    await expect(geocodeAddress("Rue de Rivoli, Paris")).rejects.toMatchObject({ status: 503 });
  });
});
