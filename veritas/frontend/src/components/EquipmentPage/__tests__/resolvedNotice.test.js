import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import SupervisionResolvedNotice from "../supervision/SupervisionResolvedNotice";
import {
  DEFAULT_RESOLVED_NOTICE,
  findResolvedQueueItem,
  normalizeResolvedNotice,
  shouldAnnounceResolved,
} from "../supervision/resolvedNoticeSettings";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const critical = {
  id: "mk:7:eq-1:disk",
  queueItemId: "mk:7:eq-1:disk",
  severity: "critical",
  clientName: "ACME",
  serviceName: "Filesystem C:/",
  equipment: { name: "SRV-01" },
};
const warning = {
  ...critical,
  id: "mk:7:eq-1:cpu",
  queueItemId: "mk:7:eq-1:cpu",
  severity: "warning",
};

describe("« Alerte résolue » settings", () => {
  it("defaults to a notice for every alert, bottom right, 8 s, sliding in", () => {
    expect(normalizeResolvedNotice(null)).toEqual(DEFAULT_RESOLVED_NOTICE);
    expect(DEFAULT_RESOLVED_NOTICE).toMatchObject({
      enabled: true,
      severity: "all",
      position: "bottom-right",
      durationSeconds: 8,
      animation: "slide",
    });
  });

  it("keeps unknown values and durations within what the centre can show", () => {
    expect(
      normalizeResolvedNotice({ position: "middle", durationSeconds: 120, animation: "shake" }),
    ).toMatchObject({ position: "bottom-right", durationSeconds: 30, animation: "slide" });
    expect(normalizeResolvedNotice({ durationSeconds: 0 }).durationSeconds).toBe(3);
  });

  it("announces according to the admin's choice", () => {
    expect(shouldAnnounceResolved(warning, { enabled: true })).toBe(true);
    expect(shouldAnnounceResolved(warning, { enabled: false })).toBe(false);
    expect(shouldAnnounceResolved(warning, { severity: "critical" })).toBe(false);
    expect(shouldAnnounceResolved(critical, { severity: "critical" })).toBe(true);
  });

  it("only announces an alert that was shown in the queue", () => {
    const queue = [warning, critical];
    expect(findResolvedQueueItem({ queueItemId: critical.queueItemId }, queue)).toBe(critical);
    // Entreprise en sourdine, doublon rattaché : l'alerte n'était pas dans la file.
    expect(findResolvedQueueItem({ queueItemId: "mk:9:eq-9:ping" }, queue)).toBeNull();
    expect(findResolvedQueueItem(null, queue)).toBeNull();
  });
});

describe("SupervisionResolvedNotice", () => {
  const copy = { title: "Alerte résolue", close: "Fermer" };

  it("shows the device, the service and the company in the chosen corner", () => {
    render(
      <SupervisionResolvedNotice
        notices={[{ key: "k1", item: critical, at: Date.now() }]}
        settings={{ position: "top-left" }}
        copy={copy}
        onDismiss={() => {}}
      />,
    );
    const card = screen.getByRole("status");
    expect(card.textContent).toContain("Alerte résolue");
    expect(card.textContent).toContain("SRV-01");
    expect(card.textContent).toContain("Filesystem C:/");
    expect(card.textContent).toContain("ACME");
    expect(card.parentElement?.className).toContain("top-left");
  });

  it("closes on the cross, and on its own after the chosen time", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(
      <SupervisionResolvedNotice
        notices={[{ key: "k1", item: critical, at: Date.now() }]}
        settings={{ durationSeconds: 5 }}
        copy={copy}
        onDismiss={onDismiss}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
    expect(onDismiss).toHaveBeenCalledWith("k1");
    onDismiss.mockClear();
    act(() => vi.advanceTimersByTime(4900));
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(200));
    expect(onDismiss).toHaveBeenCalledWith("k1");
  });

  it("shows nothing when no alert has resolved", () => {
    const { container } = render(<SupervisionResolvedNotice notices={[]} copy={copy} />);
    expect(container.innerHTML).toBe("");
    expect(document.body.querySelector("[role=status]")).toBeNull();
  });
});
