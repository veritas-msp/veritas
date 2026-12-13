import { cleanup, render } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import UiKitSlidingIndicator, {
  SLIDING_INDICATOR_DEFAULT_SELECTOR,
  buildSlidingIndicatorSelector,
  measureSlidingTarget,
} from "../components/UiKitSlidingIndicator";

// jsdom n'a pas de mise en page : chaque élément lit sa boîte dans ses data-attributs.
const LAYOUT_PROPS = {
  offsetParent() {
    if (this.dataset.hidden === "1") return null;
    return this.parentElement;
  },
  offsetTop() {
    return Number(this.dataset.top || 0);
  },
  offsetLeft() {
    return Number(this.dataset.left || 0);
  },
  offsetWidth() {
    return Number(this.dataset.width || 0);
  },
  offsetHeight() {
    return Number(this.dataset.height || 0);
  },
};
const originals = {};

beforeAll(() => {
  Object.entries(LAYOUT_PROPS).forEach(([name, get]) => {
    originals[name] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name);
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get });
  });
});

afterAll(() => {
  Object.entries(originals).forEach(([name, descriptor]) => {
    if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
  });
});

afterEach(cleanup);

function Tabs({ active, hidden = false, selector }) {
  const tabs = [
    { id: "a", left: 0, width: 80 },
    { id: "b", left: 90, width: 120 },
  ];
  return (
    <div data-testid="track">
      <UiKitSlidingIndicator selector={selector} />
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          aria-selected={tab.id === active}
          data-left={tab.left}
          data-top="4"
          data-width={tab.width}
          data-height="32"
          data-hidden={hidden ? "1" : undefined}
        >
          {tab.id}
        </button>
      ))}
    </div>
  );
}

describe("buildSlidingIndicatorSelector", () => {
  it("prefers an explicit selector, then the active classes, then aria defaults", () => {
    expect(buildSlidingIndicatorSelector('[aria-pressed="true"]', "x")).toBe(
      '[aria-pressed="true"]',
    );
    expect(buildSlidingIndicatorSelector(undefined, "Tabs_tabActive__a1B2c extra")).toBe(
      ".Tabs_tabActive__a1B2c.extra",
    );
    expect(buildSlidingIndicatorSelector()).toBe(SLIDING_INDICATOR_DEFAULT_SELECTOR);
  });
});

describe("measureSlidingTarget", () => {
  it("adds the offsets of nested positioned parents up to the track", () => {
    const track = document.createElement("div");
    const group = document.createElement("div");
    const item = document.createElement("a");
    Object.assign(group.dataset, { top: "100", left: "0", width: "200", height: "300" });
    Object.assign(item.dataset, { top: "40", left: "8", width: "181", height: "36" });
    group.appendChild(item);
    track.appendChild(group);
    document.body.appendChild(track);
    expect(measureSlidingTarget(item, track)).toEqual({
      top: 140,
      left: 8,
      width: 181,
      height: 36,
    });
    track.remove();
  });

  it("returns null for a hidden item", () => {
    const track = document.createElement("div");
    const item = document.createElement("a");
    item.dataset.hidden = "1";
    track.appendChild(item);
    document.body.appendChild(track);
    expect(measureSlidingTarget(item, track)).toBeNull();
    track.remove();
  });
});

describe("UiKitSlidingIndicator", () => {
  it("sits under the active item and marks the track and the item", () => {
    const { getByTestId, getByText } = render(<Tabs active="a" />);
    const track = getByTestId("track");
    const indicator = track.querySelector("[data-slide-indicator]");
    expect(track.hasAttribute("data-slide-track")).toBe(true);
    expect(track.getAttribute("data-slide-ready")).toBe("all");
    expect(indicator.getAttribute("aria-hidden")).toBe("true");
    expect(indicator.style.transform).toBe("translate3d(0px, 4px, 0px)");
    expect(indicator.style.width).toBe("80px");
    expect(indicator.style.height).toBe("32px");
    expect(indicator.style.opacity).toBe("1");
    expect(getByText("a").hasAttribute("data-slide-active")).toBe(true);
  });

  it("follows the active item when it changes and moves the marker", () => {
    const { getByTestId, getByText, rerender } = render(<Tabs active="a" />);
    rerender(<Tabs active="b" />);
    const indicator = getByTestId("track").querySelector("[data-slide-indicator]");
    expect(indicator.style.transform).toBe("translate3d(90px, 4px, 0px)");
    expect(indicator.style.width).toBe("120px");
    // Déplacement animé : la transition CSS n'est pas coupée.
    expect(indicator.style.transition).toBe("");
    expect(getByText("a").hasAttribute("data-slide-active")).toBe(false);
    expect(getByText("b").hasAttribute("data-slide-active")).toBe(true);
  });

  it("hides itself and gives the static highlight back when nothing can be measured", () => {
    const { getByTestId, rerender } = render(<Tabs active="a" />);
    rerender(<Tabs active="a" hidden />);
    const track = getByTestId("track");
    const indicator = track.querySelector("[data-slide-indicator]");
    expect(track.hasAttribute("data-slide-ready")).toBe(false);
    expect(indicator.style.opacity).toBe("");
    expect(indicator.style.width).toBe("");
  });

  it("uses the given selector and cleans its attributes on unmount", () => {
    const { getByTestId, getByText, unmount } = render(
      <Tabs active="b" selector='[aria-selected="false"]' />,
    );
    const track = getByTestId("track");
    expect(getByText("a").hasAttribute("data-slide-active")).toBe(true);
    unmount();
    expect(track.hasAttribute("data-slide-track")).toBe(false);
  });
});
