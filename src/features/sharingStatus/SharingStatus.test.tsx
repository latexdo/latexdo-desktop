import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearNotifications, getNotifications } from "../notifications/notifications";
import {
  checkSharingStatus,
  SharingStatusLine,
  SharingStatusSettingsRow,
  SharingStatusWatcher,
} from "./SharingStatus";

const original = window.latexdo;
const getSharingStatus = vi.fn();
const openExternalUrl = vi.fn();
const page = "https://status.latexdo.org/";

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  window.latexdo = { getSharingStatus, openExternalUrl } as never;
  openExternalUrl.mockResolvedValue(undefined);
  getSharingStatus.mockResolvedValue("unknown");
  await checkSharingStatus();
  getSharingStatus.mockClear();
  clearNotifications();
});
afterEach(() => {
  vi.useRealTimers();
  window.latexdo = original;
});
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const messages = () => getNotifications().map((entry) => entry.message);

it("says once that sharing broke, with the page, and when it is back", async () => {
  getSharingStatus.mockResolvedValue("down");
  render(<SharingStatusWatcher sharing connection="connected" />);
  await wait(0);
  await wait(10 * 60_000);
  expect(messages()).toEqual([expect.stringContaining("not working right now")]);
  expect(getNotifications()[0]).toMatchObject({ severity: "warning", popup: true });
  getNotifications()[0].action!.run();
  expect(openExternalUrl).toHaveBeenCalledWith(page);
  // Losing the page in between is not good news.
  getSharingStatus.mockRejectedValue(new Error("offline"));
  await wait(2 * 60_000);
  expect(messages()).toHaveLength(1);
  getSharingStatus.mockResolvedValue("up");
  await wait(2 * 60_000);
  expect(messages()[0]).toBe("Sharing is working again.");
});

it("asks nothing for people who do not share, and at once when a connection drops", async () => {
  getSharingStatus.mockResolvedValue("up");
  const { rerender } = render(
    <SharingStatusWatcher sharing={false} connection="idle" />,
  );
  await wait(10 * 60_000);
  expect(getSharingStatus).not.toHaveBeenCalled();
  rerender(<SharingStatusWatcher sharing connection="connected" />);
  await wait(0);
  expect(getSharingStatus).toHaveBeenCalledTimes(1);
  expect(messages()).toEqual([]);
  getSharingStatus.mockResolvedValue("browser");
  rerender(<SharingStatusWatcher sharing connection="error" />);
  await wait(0);
  expect(getSharingStatus).toHaveBeenCalledTimes(2);
  expect(messages()).toEqual([expect.stringContaining("web browser")]);
});

it("shows the state in the Share window and leads to the page", async () => {
  getSharingStatus.mockResolvedValue("up");
  render(<SharingStatusLine />);
  await wait(0);
  expect(screen.getByText("Sharing is working")).toBeInTheDocument();
  openExternalUrl.mockRejectedValueOnce(new Error("no"));
  fireEvent.click(screen.getByRole("button", { name: "See Status" }));
  await wait(0);
  expect(openExternalUrl).toHaveBeenCalledWith(page);
  expect(messages()).toEqual(["The status page could not be opened."]);
});

it("is in Settings without asking", () => {
  render(<SharingStatusSettingsRow />);
  fireEvent.click(screen.getByRole("button", { name: "See Status" }));
  expect(openExternalUrl).toHaveBeenCalledWith(page);
  expect(getSharingStatus).not.toHaveBeenCalled();
});
