import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getProjectCommunications: vi.fn(),
  postProjectNote: vi.fn(),
  updateProjectCommunication: vi.fn(),
  deleteProjectCommunication: vi.fn(),
  sendProjectCommunication: vi.fn(),
  logProjectCommunication: vi.fn(),
}));

vi.mock("../../../api/projects", () => api);
vi.mock("../../../api/clients/clients", () => ({
  fetchContacts: vi.fn(() => Promise.resolve([])),
}));
vi.mock("../../../contexts/AuthContext", () => ({
  useAuthContext: () => ({ user: { id: "user-me" } }),
}));
vi.mock("../../../hooks/useAppGeneralSettings", () => ({
  useAppLocale: () => "fr",
  useAppFormatters: () => ({
    formatDate: (value) => new Date(value).toISOString().slice(0, 10),
    formatTime: (value) => new Date(value).toISOString().slice(11, 16),
    formatLongDate: (value) => `Jour ${new Date(value).toISOString().slice(0, 10)}`,
  }),
}));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const {
  default: ProjectFeedPanel,
  filterFeedEntries,
  sortFeedEntries,
} = await import("../ProjectFeedPanel");
const { ticketMatchesQuery } = await import("../ProjectLinkTicketModal");
const { getProjectsCopy } = await import("../projectsI18n");

const STEP_A = "11111111-1111-4111-8111-111111111111";
const STEP_B = "22222222-2222-4222-8222-222222222222";
const steps = [
  { id: STEP_A, name: "Inventaire" },
  { id: STEP_B, name: "Migration" },
];

// Server order: newest first.
const messages = [
  {
    id: "m4",
    kind: "email",
    status: "sent",
    subject: "Point d'avancement",
    to_emails: ["dsi@client.fr"],
    body_html: "Bonjour",
    sent_at: "2026-12-18T15:00:00Z",
    sent_by_name: "Lucas G",
  },
  {
    id: "m3",
    kind: "logged",
    channel: "phone",
    direction: "incoming",
    subject: "Appel de la DSI",
    body_html: "RAS",
    step_id: STEP_B,
    sent_at: "2026-12-17T09:00:00Z",
  },
  {
    id: "m2",
    kind: "note",
    body_html: "Switch livré",
    step_id: STEP_A,
    sent_by: "user-me",
    sent_by_name: "Lucas G",
    sent_at: "2026-12-16T10:00:00Z",
  },
  {
    id: "m1",
    kind: "note",
    channel: "notepad",
    body_html: "Ancienne note",
    sent_at: "2026-12-01T08:00:00Z",
  },
];

describe("project feed helpers", () => {
  it("orders the entries oldest first", () => {
    expect(sortFeedEntries(messages).map((item) => item.id)).toEqual(["m1", "m2", "m3", "m4"]);
  });

  it("filters by type and by task", () => {
    expect(filterFeedEntries(messages, { type: "note" }).map((item) => item.id)).toEqual([
      "m2",
      "m1",
    ]);
    expect(filterFeedEntries(messages, { task: STEP_A }).map((item) => item.id)).toEqual(["m2"]);
    expect(filterFeedEntries(messages, { task: "__none__" }).map((item) => item.id)).toEqual([
      "m4",
      "m1",
    ]);
    expect(filterFeedEntries(messages, { type: "logged", task: STEP_A })).toEqual([]);
  });

  it("matches a ticket on its number or its title", () => {
    const ticket = { ticket_number: 1042, title: "Imprimante HS" };
    expect(ticketMatchesQuery(ticket, "#1042")).toBe(true);
    expect(ticketMatchesQuery(ticket, "imprim")).toBe(true);
    expect(ticketMatchesQuery(ticket, "serveur")).toBe(false);
    expect(ticketMatchesQuery(ticket, "  ")).toBe(true);
  });
});

describe("ProjectFeedPanel", () => {
  const copy = getProjectsCopy("fr");

  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    api.getProjectCommunications.mockResolvedValue(messages);
  });

  afterEach(() => cleanup());

  const renderFeed = (props = {}) =>
    render(
      <ProjectFeedPanel
        project={{ id: "p1", client_id: 7, name: "Review" }}
        steps={steps}
        copy={copy}
        canEdit
        {...props}
      />,
    );

  it("shows notes, exchanges and e-mails in one timeline", async () => {
    const { container } = renderFeed();
    await screen.findByText("Switch livré");
    const kinds = [...container.querySelectorAll("li[data-kind]")].map((li) => li.dataset.kind);
    expect(kinds).toEqual(["note", "note", "logged", "email"]);
    expect(screen.getByText(copy.detail.feed.legacyNotes)).toBeTruthy();
    expect(screen.getByText("Appel de la DSI")).toBeTruthy();
    expect(screen.getByText("Point d'avancement")).toBeTruthy();
  });

  it("filters on a task from the chip of an entry", async () => {
    const { container } = renderFeed();
    await screen.findByText("Switch livré");
    fireEvent.click(screen.getByRole("button", { name: "Inventaire" }));
    const items = container.querySelectorAll("li[data-kind]");
    expect(items).toHaveLength(1);
    expect(within(items[0]).getByText("Switch livré")).toBeTruthy();
  });

  it("posts an information linked to the chosen task", async () => {
    api.postProjectNote.mockResolvedValue({
      id: "m5",
      kind: "note",
      body_html: "Nouveau point",
      step_id: STEP_B,
      sent_by: "user-me",
      sent_by_name: "Lucas G",
      sent_at: "2026-12-19T10:00:00Z",
    });
    renderFeed();
    await screen.findByText("Switch livré");
    fireEvent.change(screen.getByLabelText(copy.detail.feed.composerStep), {
      target: { value: STEP_B },
    });
    const input = screen.getByLabelText(copy.detail.feed.composerAria);
    fireEvent.change(input, { target: { value: "  Nouveau point  " } });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    await waitFor(() =>
      expect(api.postProjectNote).toHaveBeenCalledWith("p1", {
        message: "Nouveau point",
        step_id: STEP_B,
      }),
    );
    expect(await screen.findByText("Nouveau point")).toBeTruthy();
    expect(input.value).toBe("");
  });

  it("hides the composer and the edit actions without the edit right", async () => {
    renderFeed({ canEdit: false });
    await screen.findByText("Switch livré");
    expect(screen.queryByLabelText(copy.detail.feed.composerAria)).toBeNull();
    expect(screen.queryByRole("button", { name: copy.detail.communication.editEntry })).toBeNull();
  });
});
