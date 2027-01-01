import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  forgetEnvironment,
  setEnvironment,
  useEnvironment,
} from "../../environments/environment";
import { getTourProgress } from "../core/DiscoveryStore";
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
  while (title() !== "There is more") press("Next");

  go("statistics");
  expect(title()).toBe("Your day");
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
  expect(title()).toBe("Write here");
});
