import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

vi.mock("../../../hooks/useAppGeneralSettings", () => ({
  useAppLocale: () => "fr",
  useAppGeneralSettings: () => ({ defaultPageSize: 10, loaded: true }),
}));

const { DataView } = await import("../IntegrationDataView");

const rows = Array.from({ length: 23 }, (_, i) => ({
  id: `u${i + 1}`,
  name: `Compte ${String(i + 1).padStart(2, "0")}`,
  admin: i < 3,
}));
const columns = [{ key: "name", label: "Compte", render: (row) => row.name }];
const filters = [{ id: "admins", label: "Admins", predicate: (row) => row.admin }];

function names() {
  return screen
    .getAllByRole("row")
    .map((tr) => tr.textContent)
    .filter((text) => text.startsWith("Compte "));
}

describe("DataView pagination", () => {
  it("shows every row when not paginated", () => {
    render(
      <DataView columns={columns} rows={rows} initialSort={{ key: "name", direction: "asc" }} />,
    );
    expect(names()).toHaveLength(23);
    expect(screen.queryByLabelText("Suivant")).toBeNull();
  });

  it("pages the sorted rows and moves between pages", () => {
    render(
      <DataView
        columns={columns}
        rows={rows}
        paginate
        initialSort={{ key: "name", direction: "asc" }}
      />,
    );
    expect(names()).toHaveLength(10);
    expect(names()[0]).toBe("Compte 01");
    fireEvent.click(screen.getByLabelText("Suivant"));
    expect(names()[0]).toBe("Compte 11");
    fireEvent.click(screen.getByLabelText("Suivant"));
    expect(names()).toHaveLength(3);
    expect(screen.getByLabelText("Suivant").disabled).toBe(true);
  });

  it("goes back to page 1 and hides the pager when a filter leaves few rows", () => {
    render(<DataView columns={columns} rows={rows} filters={filters} paginate />);
    fireEvent.click(screen.getByLabelText("Suivant"));
    fireEvent.click(screen.getByRole("button", { name: /Admins/ }));
    expect(names()).toHaveLength(3);
    expect(screen.queryByLabelText("Suivant")).toBeNull();
  });

  it("changes the page size", () => {
    render(<DataView columns={columns} rows={rows} paginate />);
    fireEvent.change(screen.getByLabelText("Par page"), { target: { value: "25" } });
    expect(names()).toHaveLength(23);
  });
});
