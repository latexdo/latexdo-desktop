import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearNotifications, getNotifications } from "../notifications/notifications";
import {
  offerAuthorPapers,
  onAuthorRequest,
  requestAuthorPapers,
  takeAuthorRequest,
} from "./authorRequest";

beforeEach(() => {
  vi.useFakeTimers();
  clearNotifications();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

it("keeps a request until the library opens, and hands it out once", () => {
  const heard = vi.fn();
  const stop = onAuthorRequest(heard);
  requestAuthorPapers(" Ada Doe ");
  expect(heard).toHaveBeenCalledOnce();
  expect(takeAuthorRequest()).toBe("Ada Doe");
  expect(takeAuthorRequest()).toBeNull();
  stop();
  requestAuthorPapers("");
  expect(heard).toHaveBeenCalledOnce();
  expect(takeAuthorRequest()).toBeNull();
});

it("waits for the guided tour to end, then offers once", () => {
  const tour = document.createElement("div");
  tour.className = "tour-coachmark";
  document.body.append(tour);
  const find = vi.fn();
  offerAuthorPapers("Ada Doe", find);
  vi.advanceTimersByTime(60_000);
  expect(getNotifications()).toHaveLength(0);
  tour.remove();
  vi.advanceTimersByTime(60_000);
  expect(getNotifications()).toHaveLength(1);
  // Nothing is looked up until they say so.
  expect(find).not.toHaveBeenCalled();
  getNotifications()[0].action!.run();
  expect(find).toHaveBeenCalledWith("Ada Doe");
});

it("does not pop up in the quiet modes, nor for a nickname", () => {
  localStorage.setItem("latexdo.notificationMode", "do-not-disturb");
  offerAuthorPapers("ada", vi.fn());
  vi.advanceTimersByTime(10_000);
  expect(getNotifications()).toHaveLength(0);
  offerAuthorPapers("Ada Doe", vi.fn());
  vi.advanceTimersByTime(10_000);
  expect(getNotifications()[0].popup).toBeUndefined();
});
