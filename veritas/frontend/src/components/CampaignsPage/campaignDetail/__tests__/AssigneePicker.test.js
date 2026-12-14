import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import AssigneePicker from "../AssigneePicker";

afterEach(cleanup);

const users = Array.from({ length: 40 }, (_, i) => ({
  id: i + 1,
  username: i === 4 ? "Hélène Dupré" : `Agent ${i + 1}`,
  email: `agent${i + 1}@example.com`,
}));
const copy = {
  assigneesSearch: "Ajouter un intervenant…",
  assigneesNone: "Aucun agent ne correspond.",
  assigneesRemove: "Retirer",
};

function Harness({ initial = [] }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <AssigneePicker
        users={users}
        value={value}
        onChange={setValue}
        copy={copy}
        label="Intervenants"
      />
      <output data-testid="value">{value.join(",")}</output>
    </>
  );
}

const input = () => screen.getByRole("combobox");
const options = () => screen.queryAllByRole("option").map((o) => o.textContent);

describe("AssigneePicker", () => {
  it("shows no list of every agent until the field is used", () => {
    render(<Harness />);
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.focus(input());
    expect(options().length).toBeLessThanOrEqual(8);
  });

  it("finds an agent ignoring accents and adds it as a chip", () => {
    render(<Harness />);
    fireEvent.change(input(), { target: { value: "helene" } });
    expect(options()).toEqual(["Hélène Dupréagent5@example.com"]);
    fireEvent.mouseDown(screen.getByRole("option"));
    expect(screen.getByTestId("value").textContent).toBe("5");
    expect(screen.getByRole("button", { name: "Retirer Hélène Dupré" })).toBeTruthy();
    expect(input().value).toBe("");
  });

  it("adds with the keyboard and removes with the chip button", () => {
    render(<Harness initial={["1"]} />);
    fireEvent.change(input(), { target: { value: "Agent 1" } });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(screen.getByTestId("value").textContent).toBe("1,10");
    fireEvent.click(screen.getByRole("button", { name: "Retirer Agent 1" }));
    expect(screen.getByTestId("value").textContent).toBe("10");
  });

  it("says when nobody matches", () => {
    render(<Harness />);
    fireEvent.change(input(), { target: { value: "zzz" } });
    expect(screen.getByText("Aucun agent ne correspond.")).toBeTruthy();
  });
});
