// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import moment from "moment";
import "moment/dist/locale/fr";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentType } from "react";
import { toast } from "react-toastify";
import * as toursApi from "../../../api/planning/tours";
import PlanningTourViewJs from "../tours/PlanningTourView";

vi.mock("../../../api/planning/tours", () => ({
  fetchTourDay: vi.fn(),
  fetchTourCandidates: vi.fn(),
  saveTourDay: vi.fn(),
  unpublishTour: vi.fn(),
  deleteTour: vi.fn(),
  updateTourStopStatus: vi.fn(),
  fetchTourClientSites: vi.fn(),
  locateTourSite: vi.fn(),
}));
vi.mock("../../../api/platform/users", () => ({
  fetchActiveUsers: vi.fn(async () => [
    { id: "11111111-1111-4111-8111-111111111111", username: "alice" },
    { id: "22222222-2222-4222-8222-222222222222", username: "bob" },
  ]),
}));
vi.mock("../../../api/platform/geocode", () => ({ searchAddress: vi.fn(async () => []) }));
vi.mock("../../Misc/PromptDialog/askText", () => ({ askConfirm: vi.fn(async () => true) }));
vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

// Composant JS : les props du test ne couvrent pas tous ses rappels.
const PlanningTourView = PlanningTourViewJs as unknown as ComponentType<Record<string, unknown>>;

const TECH = "11111111-1111-4111-8111-111111111111";
const DATE = "2026-12-16";
const along = (lon: number) => ({ latitude: 48.85, longitude: lon });

function candidate(id: string, number: string, title: string, lon: number) {
  return {
    ticketId: id,
    ticketNumber: number,
    title,
    status: "open",
    priority: "normal",
    type: "incident",
    category: "",
    isSales: false,
    clientId: 7,
    clientName: "ACME",
    site: { id: "s1", name: "Siège", address: "1 rue A", ...along(lon) },
    address: "1 rue A",
    ...along(lon),
    assignedToTechnician: true,
    assigneeName: "alice",
    requesterName: "Jean Client",
    requesterPhone: "0102030405",
    contactSlots: [],
    createdAt: null,
    plannedVisits: [],
  };
}

const FAR = candidate("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "101", "Imprimante en panne", 2.4);
const NEAR = candidate("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "102", "Poste à installer", 2.32);

function emptyDay(overrides: Record<string, unknown> = {}) {
  return {
    technician: { id: TECH, name: "alice", email: "", active: true },
    tour: null,
    stops: [],
    defaults: {
      source: "organization",
      startLabel: "Agence",
      startAddress: "1 place de l'Agence",
      ...{ startLatitude: 48.85, startLongitude: 2.3 },
      startTime: "08:30",
      dayEndTime: "18:00",
      returnToStart: true,
    },
    redacted: false,
    canEdit: true,
    canPublish: true,
    isTechnician: false,
    ...overrides,
  };
}

function renderView(props: Record<string, unknown> = {}) {
  return render(
    <PlanningTourView
      date={DATE}
      technicianId={TECH}
      onTechnicianChange={vi.fn()}
      currentUser={{ id: "33333333-3333-4333-8333-333333333333" }}
      canEdit
      canOpenTicket
      events={[]}
      clients={[]}
      locale="fr"
      onPlanningChanged={vi.fn()}
      registerLeaveGuard={vi.fn()}
      {...props}
    />,
  );
}

beforeAll(() => {
  moment.locale("fr");
  // La carte a besoin d'une taille (jsdom n'en calcule pas).
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 600,
    bottom: 400,
    width: 600,
    height: 400,
    toJSON: () => ({}),
  } as DOMRect);
});
beforeEach(() => {
  vi.mocked(toursApi.fetchTourDay).mockReset();
  vi.mocked(toursApi.fetchTourCandidates).mockReset();
  vi.mocked(toursApi.saveTourDay).mockReset();
  vi.mocked(toursApi.updateTourStopStatus).mockReset();
  vi.mocked(toast.info).mockClear();
  window.localStorage.clear();
});
afterEach(cleanup);

describe("tournée d'un technicien", () => {
  it("ajoute des tickets au meilleur endroit puis publie la tournée avec ses horaires", async () => {
    // Sans retour au départ : sur un aller-retour en ligne droite, les deux ordres se valent.
    const day = emptyDay();
    vi.mocked(toursApi.fetchTourDay).mockResolvedValue({
      ...day,
      defaults: { ...day.defaults, returnToStart: false },
    });
    vi.mocked(toursApi.fetchTourCandidates).mockResolvedValue([FAR, NEAR]);
    const onPlanningChanged = vi.fn();
    renderView({ onPlanningChanged });

    await screen.findByText("Imprimante en panne");
    const backlog = screen.getByRole("region", { name: "À planifier" });
    const addButtons = within(backlog).getAllByRole("button", { name: /Ajouter/ });
    fireEvent.click(addButtons[0] as HTMLElement); // loin d'abord
    fireEvent.click(within(backlog).getAllByRole("button", { name: /Ajouter/ })[0] as HTMLElement);

    const timeline = screen.getByRole("region", { name: "Tournée" });
    const items = within(timeline).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    // Le ticket proche passe avant le lointain (moins de route).
    expect(items[0]?.textContent).toContain("Poste à installer");
    expect(items[1]?.textContent).toContain("Imprimante en panne");

    // Les deux arrêts sont numérotés sur la carte.
    const map = screen.getByRole("region", { name: "Carte de la tournée" });
    expect(within(map).getByRole("button", { name: /^1\. / })).toBeTruthy();
    expect(within(map).getByRole("button", { name: /^2\. / })).toBeTruthy();

    vi.mocked(toursApi.saveTourDay).mockResolvedValue(
      emptyDay({
        tour: {
          id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          technicianId: TECH,
          date: DATE,
          status: "published",
          startTime: "08:30",
          dayEndTime: "18:00",
          startLabel: "Agence",
          startAddress: "1 place de l'Agence",
          startLatitude: 48.85,
          startLongitude: 2.3,
          returnToStart: true,
          notes: "",
          publishedAt: "2026-12-15T10:00:00.000Z",
          updatedAt: "2026-12-15T10:00:00.000Z",
        },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Publier/ }));
    await waitFor(() => expect(toursApi.saveTourDay).toHaveBeenCalledTimes(1));
    const payload = vi.mocked(toursApi.saveTourDay).mock.calls[0]?.[0];
    expect(payload).toMatchObject({ technicianId: TECH, date: DATE, publish: true });
    expect(payload.stops.map((stop: { ticketId: string }) => stop.ticketId)).toEqual([
      NEAR.ticketId,
      FAR.ticketId,
    ]);
    expect(payload.stops[0].plannedStart).toMatch(/^08:\d\d$/);
    expect(payload.stops[0].travelKm).toBeGreaterThan(0);
    await screen.findByText("Publiée");
    expect(onPlanningChanged).toHaveBeenCalled();
  });

  it("revient sur sa propre journée si le technicien mémorisé n'existe plus", async () => {
    vi.mocked(toursApi.fetchTourDay).mockRejectedValue(
      Object.assign(new Error("Technician not found."), { code: "TECHNICIAN_NOT_FOUND" }),
    );
    vi.mocked(toursApi.fetchTourCandidates).mockResolvedValue([]);
    const onTechnicianChange = vi.fn();
    renderView({ onTechnicianChange });
    await waitFor(() =>
      expect(onTechnicianChange).toHaveBeenCalledWith("33333333-3333-4333-8333-333333333333"),
    );
  });

  it("le technicien suit sa tournée publiée et coche ses arrêts", async () => {
    const tourId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const stopId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    vi.mocked(toursApi.fetchTourDay).mockResolvedValue(
      emptyDay({
        canEdit: false,
        isTechnician: true,
        tour: {
          id: tourId,
          technicianId: TECH,
          date: DATE,
          status: "published",
          startTime: "08:30",
          dayEndTime: "18:00",
          startLabel: "Agence",
          startAddress: "",
          startLatitude: 48.85,
          startLongitude: 2.3,
          returnToStart: true,
          notes: "",
          publishedAt: null,
          updatedAt: "2026-12-15T10:00:00.000Z",
        },
        stops: [
          {
            id: stopId,
            position: 0,
            kind: "ticket",
            ticketId: NEAR.ticketId,
            eventId: 4,
            eventOwned: true,
            clientId: 7,
            clientName: "ACME",
            siteId: "s1",
            label: NEAR.title,
            address: "1 rue A",
            ...along(2.32),
            durationMinutes: 60,
            fixedTime: null,
            plannedStart: "08:42",
            plannedEnd: "09:42",
            travelMinutes: 12,
            travelKm: 1.9,
            status: "planned",
            notes: "Badge à l'accueil",
            ticket: { id: NEAR.ticketId, number: "102", title: NEAR.title, status: "open" },
            event: null,
          },
        ],
      }),
    );
    vi.mocked(toursApi.updateTourStopStatus).mockResolvedValue({
      id: stopId,
      status: "done",
      completedAt: "2026-12-16T09:40:00.000Z",
    });
    renderView({ canEdit: false });

    await screen.findByText("Badge à l'accueil");
    expect(screen.queryByRole("region", { name: "À planifier" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Fait$/ }));
    await waitFor(() =>
      expect(toursApi.updateTourStopStatus).toHaveBeenCalledWith(tourId, stopId, "done"),
    );
    await screen.findByRole("button", { name: /Remettre à faire/ });
  });
  it("sans droit de créer d'événements, la tournée ne se publie pas", async () => {
    vi.mocked(toursApi.fetchTourDay).mockResolvedValue(emptyDay({ canPublish: false }));
    vi.mocked(toursApi.fetchTourCandidates).mockResolvedValue([NEAR]);
    renderView();
    await screen.findByText("Poste à installer");
    const backlog = screen.getByRole("region", { name: "À planifier" });
    fireEvent.click(within(backlog).getAllByRole("button", { name: /Ajouter/ })[0] as HTMLElement);
    const publish = screen.getByRole("button", { name: /Publier/ }) as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    expect(publish.title).toContain("droit de créer");
    expect(
      (screen.getByRole("button", { name: /Enregistrer/ }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("tournée publiée d'un technicien en planning privé : ses interventions ne se chevauchent pas", async () => {
    const tourId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    vi.mocked(toursApi.fetchTourDay).mockResolvedValue(
      emptyDay({
        tour: {
          id: tourId,
          technicianId: TECH,
          date: DATE,
          status: "published",
          startTime: "08:30",
          dayEndTime: "18:00",
          startLabel: "Agence",
          startAddress: "",
          startLatitude: 48.85,
          startLongitude: 2.3,
          returnToStart: true,
          notes: "",
          publishedAt: null,
          updatedAt: "2026-12-15T10:00:00.000Z",
        },
        stops: [
          {
            id: "abababab-abab-4bab-8bab-abababababab",
            position: 0,
            kind: "ticket",
            ticketId: NEAR.ticketId,
            eventId: 9,
            eventOwned: true,
            clientId: 7,
            clientName: "ACME",
            siteId: null,
            label: "",
            address: "1 rue A",
            ...along(2.32),
            durationMinutes: 60,
            fixedTime: null,
            plannedStart: "08:42",
            plannedEnd: "09:42",
            travelMinutes: 12,
            travelKm: 1.9,
            status: "planned",
            notes: "",
            // Ticket hors des listes du planificateur : numéro seulement.
            ticket: {
              id: NEAR.ticketId,
              number: "102",
              title: "",
              status: "open",
              restricted: true,
            },
            event: null,
          },
        ],
      }),
    );
    vi.mocked(toursApi.fetchTourCandidates).mockResolvedValue([]);
    // Le planning renvoie l'intervention de la tournée en « Occupé », sans ses métadonnées.
    const busy = {
      id: 9,
      title: "Busy",
      privacy_redacted: true,
      start: new Date(2026, 11, 16, 8, 42),
      end: new Date(2026, 11, 16, 9, 42),
      assignedUserIds: [TECH],
    };
    const onNavigate = vi.fn();
    renderView({ events: [busy], canOpenPlanningTicket: true, onNavigate });
    const timeline = await screen.findByRole("region", { name: "Tournée" });
    await within(timeline).findByText(/#102/);
    expect(screen.queryByText(/Chevauche/)).toBeNull();
    expect(screen.queryByText("Rendez-vous privé")).toBeNull();
    // Publiée, elle ouvre le ticket comme le planning le permet.
    // … dans un onglet Veritas, au premier plan : rien n'est en cours de modification.
    fireEvent.click(within(timeline).getByRole("link", { name: /Ouvrir le ticket/ }));
    expect(onNavigate).toHaveBeenCalledWith(
      "TicketDetail",
      expect.objectContaining({ ticketId: NEAR.ticketId, ticketNumber: "102" }),
      { background: false },
    );
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("guide les trois étapes, replie « À planifier » et ouvre un ticket derrière la tournée modifiée", async () => {
    vi.mocked(toursApi.fetchTourDay).mockResolvedValue(emptyDay());
    vi.mocked(toursApi.fetchTourCandidates).mockResolvedValue([NEAR]);
    const onNavigate = vi.fn();
    renderView({ onNavigate });
    await screen.findByText("Poste à installer");

    // Tournée vide : étape 1 en cours, et la colonne dit comment ajouter un arrêt.
    const guideSteps = () =>
      within(screen.getByRole("list", { name: "Étapes de la tournée" })).getAllByRole("listitem");
    expect(guideSteps()[0]?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("La tournée est vide")).toBeTruthy();

    // « À planifier » se replie pour laisser la place à la carte ; le choix est retenu.
    fireEvent.click(screen.getByRole("button", { name: "Replier « À planifier »" }));
    expect(screen.queryByRole("region", { name: "À planifier" })).toBeNull();
    expect(window.localStorage.getItem("veritas_tour_backlog_collapsed")).toBe("1");
    fireEvent.click(
      screen.getAllByRole("button", { name: "Afficher les tickets à planifier" })[0] as HTMLElement,
    );
    const backlog = screen.getByRole("region", { name: "À planifier" });
    fireEvent.click(within(backlog).getAllByRole("button", { name: /Ajouter/ })[0] as HTMLElement);
    expect(guideSteps()[1]?.getAttribute("aria-current")).toBe("step");

    // Tournée non enregistrée : le ticket s'ouvre dans un onglet Veritas en arrière-plan.
    const timeline = screen.getByRole("region", { name: "Tournée" });
    fireEvent.click(within(timeline).getByRole("link", { name: /Ouvrir le ticket/ }));
    expect(onNavigate).toHaveBeenCalledWith(
      "TicketDetail",
      expect.objectContaining({ ticketId: NEAR.ticketId, ticketNumber: "102" }),
      { background: true },
    );
    expect(toast.info).toHaveBeenCalledTimes(1);

    // L'aide se masque et revient par « Comment ça marche ? ».
    fireEvent.click(screen.getByRole("button", { name: "Masquer l'aide" }));
    expect(screen.queryByRole("list", { name: "Étapes de la tournée" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Comment ça marche/ }));
    expect(screen.getByRole("list", { name: "Étapes de la tournée" })).toBeTruthy();
  });
});
