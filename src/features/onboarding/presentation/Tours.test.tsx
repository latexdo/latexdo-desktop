import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  forgetEnvironment,
  setEnvironment,
  useEnvironment,
} from "../../environments/environment";
import { getTourProgress } from "../core/DiscoveryStore";
import { detailTours } from "../tours/details";
import { environmentTours } from "../tours/environments";
import { showAround, Tours } from "./Tours";

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  forgetEnvironment();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const needsPaper = vi.fn();
function App({ hasPaper = true, launchNonce = 1 }) {
  return (
    <Tours
      environment={useEnvironment()}
      hasPaper={hasPaper}
      launchNonce={launchNonce}
      onPrepare={vi.fn()}
      onRestore={vi.fn()}
      onRevealStep={vi.fn()}
      onNeedsPaper={needsPaper}
    />
  );
}
const wait = () => act(() => vi.advanceTimersByTime(800));
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const title = () => screen.queryByRole("heading")?.textContent;
const go = (to: Parameters<typeof setEnvironment>[0]) => {
  act(() => setEnvironment(to));
  wait();
};

it("goes on in the environment someone tries, and comes back to where it was", () => {
  render(<App />);
  wait();
  press("Continue");
  wait();
  expect(title()).toBe("Make the PDF");
  press("Next");
  expect(title()).toBe("There is more");

  go("statistics");
  expect(title()).toBe("Your day");
  press("Next");
  press("Next");
  press("Done");
  expect(screen.queryByRole("dialog")).toBeNull();

  go("write");
  expect(title()).toBe("This is you");
  press("Done");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("shows each environment once, without asking first", () => {
  render(<App launchNonce={0} />);
  wait();
  expect(screen.queryByRole("dialog")).toBeNull();
  go("tools");
  expect(title()).toBe("Pick a tool");
  press("Close tour");
  go("ai");
  expect(title()).toBe("Ask a question");
  go("tools");
  expect(screen.queryByRole("dialog")).toBeNull();
  const { id, version } = environmentTours.tools;
  expect(getTourProgress(id, version).state).toBe("dismissed");
  // Left halfway: it is still there to see.
  go("ai");
  expect(title()).toBe("Ask a question");
});

it("shows around again when asked", () => {
  const { rerender } = render(<App launchNonce={0} />);
  go("review");
  press("Close tour");
  act(showAround);
  wait();
  expect(title()).toBe("Add a paper");
  press("Close tour");

  go("write");
  rerender(<App launchNonce={0} hasPaper={false} />);
  act(showAround);
  wait();
  expect(needsPaper).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
  rerender(<App launchNonce={0} />);
  wait();
  expect(title()).toBe("Make the PDF");
});

/** A paper to review, as the page shows it. */
function Paper({ onTab }: { onTab?: (tab: string) => void }) {
  return (
    <>
      <main data-tour-id="review-pages" data-detail-tour="review-paper" />
      <div data-tour-id="review-side" />
      {["notes", "ask", "extra", "review"].map((tab) => (
        <button
          key={tab}
          data-tour-id={`review-tab-${tab}`}
          aria-selected={tab === "ask"}
          onClick={() => onTab?.(tab)}
        />
      ))}
      <App launchNonce={0} />
    </>
  );
}
const later = () => {
  act(() => vi.advanceTimersByTime(4000));
  wait();
};
const onScreen = () =>
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    ...{ x: 0, y: 0, top: 0, left: 0, right: 200, bottom: 200 },
    ...{ width: 200, height: 200, toJSON: () => ({}) },
  });

it("offers a closer look at a paper, after the quick tour, and opens each tab", () => {
  onScreen();
  const onTab = vi.fn();
  render(<Paper onTab={onTab} />);
  later();
  expect(screen.queryByRole("dialog")).toBeNull();
  go("review");
  later();
  expect(title()).toBe("Add a paper");
  press("Close tour");

  // Not while someone is at work.
  for (let i = 0; i < 5; i++) {
    fireEvent.keyDown(document.body, { key: "a" });
    act(() => vi.advanceTimersByTime(1000));
  }
  expect(screen.queryByRole("dialog")).toBeNull();
  later();
  expect(title()).toBe("Your paper is open");
  press("Continue");
  wait();
  const titles = [title()];
  while (screen.queryByRole("button", { name: "Next" })) {
    press("Next");
    wait();
    titles.push(title());
  }
  // This window has no buttons for the view, so nothing is said about them.
  expect(titles).toEqual([
    "Mark what you see",
    "Your notes",
    "Ask the paper",
    "Check it",
    "Write your review",
  ]);
  // The one that is open already is left alone.
  expect(onTab.mock.calls.flat()).toEqual(["notes", "extra", "review"]);
  press("Done");
  later();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("asks only once", () => {
  onScreen();
  render(<Paper />);
  go("review");
  press("Close tour");
  later();
  press("Not Now");
  later();
  expect(screen.queryByRole("dialog")).toBeNull();
  // Until someone wants to see it again.
  act(showAround);
  wait();
  press("Close tour");
  later();
  expect(title()).toBe("Your paper is open");
});

it("has three things for each place, and a name that fits each closer look", () => {
  for (const { steps } of Object.values(environmentTours))
    expect(steps).toHaveLength(3);
  for (const [name, { id }] of Object.entries(detailTours))
    expect(id).toBe(`detail-${name}`);
});

it("can be followed with the keyboard alone, and gives it back", () => {
  render(
    <>
      <button>Where I was</button>
      <textarea aria-label="Paper" />
      <App launchNonce={0} />
    </>,
  );
  const mine = screen.getByRole("button", { name: "Where I was" });
  mine.focus();
  go("tools");
  expect(screen.getByRole("button", { name: "Next" })).toHaveFocus();
  press("Close tour");
  expect(mine).toHaveFocus();

  // Nobody is taken out of a sentence.
  const paper = screen.getByRole("textbox", { name: "Paper" });
  paper.focus();
  go("statistics");
  expect(title()).toBe("Your day");
  expect(paper).toHaveFocus();
});
