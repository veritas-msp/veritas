import { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SalesPaneResizer, { readStoredTasksPaneWidth, tasksPaneTrack } from "./SalesPaneResizer";

const STORAGE_KEY = "veritas.salesTicket.tasksPaneWidth";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

function rect(left, width) {
  return { left, right: left + width, width, top: 0, bottom: 600, height: 600, x: left, y: 0 };
}

// Discussion de 900 px à x = 300, écart de 11 px, tâches de 700 px : 2 px de plus
// à droite laissent 500 px à la discussion, donc 1100 px au plus pour les tâches.
function renderResizer({ width = null, onChange = vi.fn() } = {}) {
  const layoutRef = createRef();
  const centerRef = { current: { getBoundingClientRect: () => rect(300, 900) } };
  const rightRef = { current: { getBoundingClientRect: () => rect(1211, 700) } };
  render(
    <div ref={layoutRef}>
      <SalesPaneResizer
        layoutRef={layoutRef}
        centerRef={centerRef}
        rightRef={rightRef}
        width={width}
        onChange={onChange}
        copy={{ label: "Séparer la discussion et les tâches", title: "Glisser" }}
      />
    </div>,
  );
  return { onChange, layoutRef, handle: screen.getByRole("separator") };
}

describe("SalesPaneResizer", () => {
  it("ignores missing, invalid or too small stored widths", () => {
    expect(readStoredTasksPaneWidth()).toBeNull();
    localStorage.setItem(STORAGE_KEY, "abc");
    expect(readStoredTasksPaneWidth()).toBeNull();
    localStorage.setItem(STORAGE_KEY, "120");
    expect(readStoredTasksPaneWidth()).toBeNull();
    localStorage.setItem(STORAGE_KEY, "812.4");
    expect(readStoredTasksPaneWidth()).toBe(812);
  });

  it("builds a grid track only for a chosen width", () => {
    expect(tasksPaneTrack(null)).toBeUndefined();
    expect(tasksPaneTrack(720)).toBe("minmax(min(340px, 28%), 720px)");
  });

  it("widens the tasks with the left arrow and keeps the choice", () => {
    const { onChange, handle } = renderResizer();
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith(732);
    expect(localStorage.getItem(STORAGE_KEY)).toBe("732");
  });

  it("never squeezes the discussion under its minimum", () => {
    const { onChange, handle } = renderResizer();
    fireEvent.keyDown(handle, { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith(1100);
    fireEvent.keyDown(handle, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith(340);
  });

  it("drags from the gap and saves the width on release", () => {
    const { onChange, layoutRef, handle } = renderResizer();
    fireEvent.pointerDown(handle, { button: 0, clientX: 1205, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 1105, pointerId: 1 });
    expect(layoutRef.current.style.getPropertyValue("--sales-tasks-track")).toBe(
      "minmax(min(340px, 28%), 800px)",
    );
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(handle, { clientX: 1105, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(800);
    expect(localStorage.getItem(STORAGE_KEY)).toBe("800");
  });

  it("returns to the default split on double-click", () => {
    localStorage.setItem(STORAGE_KEY, "900");
    const { onChange, handle } = renderResizer({ width: 900 });
    fireEvent.doubleClick(handle);
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
