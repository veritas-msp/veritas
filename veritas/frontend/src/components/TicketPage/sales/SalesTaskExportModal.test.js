import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SalesTaskExportModal from "./SalesTaskExportModal";
import { getSalesTaskExportCopy } from "./salesTaskExportI18n";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const copy = getSalesTaskExportCopy("fr");

const tasks = [
  {
    id: "a",
    label: "Mise à jour serveur",
    done: true,
    startAt: "2026-12-02T08:00:00.000Z",
    endAt: "2026-12-02T10:00:00.000Z",
    assignees: [{ id: "u1", label: "William Dugue" }],
  },
  {
    id: "b",
    label: "Audit sauvegardes",
    done: false,
    startAt: "2026-12-05T08:00:00.000Z",
    endAt: "2026-12-05T12:00:00.000Z",
    assignees: [{ id: "u2", label: "Gabriel Renouard" }],
  },
  { id: "c", label: "Rapport mensuel", done: false, startAt: null, endAt: null },
];

function renderModal(props = {}) {
  const onExport = vi.fn();
  render(
    <SalesTaskExportModal
      open
      tasks={tasks}
      copy={copy}
      formatDate={(value) => {
        const date = new Date(value);
        const pad = (n) => String(n).padStart(2, "0");
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
      }}
      onClose={vi.fn()}
      onExport={onExport}
      {...props}
    />,
  );
  return { onExport };
}

describe("fenêtre « Exporter les tâches »", () => {
  it("exporte par défaut toutes les tâches en PDF, contenu complet", () => {
    const { onExport } = renderModal();
    expect(screen.getByText("3 sur 3 cochée(s)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Exporter 3 tâches/ }));
    const call = onExport.mock.calls[0][0];
    expect(call.format).toBe("pdf");
    expect(call.selection.map((entry) => entry.task.id)).toEqual(["a", "b", "c"]);
    expect(call.period).toBeNull();
    expect(call.pdfOptions).toEqual({ stats: true, details: true, internal: true });
  });

  it("filtre par statut et par assigné, et respecte les tâches décochées", () => {
    const { onExport } = renderModal();
    fireEvent.click(screen.getByRole("radio", { name: "À faire" }));
    expect(screen.getByText("2 sur 2 cochée(s)")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /Rapport mensuel/ }));
    fireEvent.click(screen.getByRole("radio", { name: /CSV/ }));
    fireEvent.click(screen.getByRole("button", { name: "Exporter 1 tâche" }));
    const call = onExport.mock.calls[0][0];
    expect(call.format).toBe("csv");
    expect(call.selection.map((entry) => entry.task.id)).toEqual(["b"]);

    fireEvent.click(screen.getByRole("radio", { name: "Toutes" }));
    fireEvent.click(screen.getByRole("button", { name: "William Dugue" }));
    expect(screen.getByText("1 sur 1 cochée(s)")).toBeTruthy();
  });

  it("borne une période personnalisée et propose les tâches sans plage", () => {
    const { onExport } = renderModal();
    fireEvent.click(screen.getByRole("radio", { name: "Personnalisée" }));
    fireEvent.change(screen.getByLabelText("Du"), { target: { value: "2026-12-04" } });
    fireEvent.change(screen.getByLabelText("Au"), { target: { value: "2026-12-31" } });
    expect(screen.getByText("1 sur 1 cochée(s)")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /sans plage \(1\)/ }));
    fireEvent.click(screen.getByRole("button", { name: /Exporter 2 tâches/ }));
    const call = onExport.mock.calls[0][0];
    expect(call.selection.map((entry) => entry.task.id)).toEqual(["b", "c"]);
    expect(call.periodText).toBe("du 2026-12-04 au 2026-12-31");
  });

  it("bloque un PDF sans statistiques ni détail, et des dates inversées", () => {
    renderModal();
    fireEvent.click(screen.getByRole("checkbox", { name: /Statistiques/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Détail de chaque tâche/ }));
    expect(screen.getByText(copy.contentRequired)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Exporter 3 tâches/ }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Statistiques/ }));

    fireEvent.click(screen.getByRole("radio", { name: "Personnalisée" }));
    fireEvent.change(screen.getByLabelText("Du"), { target: { value: "2026-12-20" } });
    fireEvent.change(screen.getByLabelText("Au"), { target: { value: "2026-12-01" } });
    expect(screen.getByText(copy.invalidPeriod)).toBeTruthy();
  });
});
