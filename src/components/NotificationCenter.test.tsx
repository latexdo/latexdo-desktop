import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearNotifications,
  getNotifications,
  notify,
  useNotificationMode,
} from "../features/notifications/notifications";
import { NotificationCenter } from "./NotificationCenter";

beforeEach(() => {
  clearNotifications();
  localStorage.removeItem("latexdo.notificationMode");
});

describe("NotificationCenter", () => {
  it("tells the unread badge at once when the mode changes", () => {
    const Badge = () => <output>{useNotificationMode()}</output>;
    render(
      <>
        <Badge />
        <NotificationCenter />
      </>,
    );
    expect(screen.getByText("reviewing")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    fireEvent.change(screen.getByLabelText("Mode"), {
      target: { value: "do-not-disturb" },
    });
    expect(screen.getByText("do-not-disturb")).toBeVisible();
  });

  it.each([
    ["do-not-disturb", false, false, false],
    ["writing", true, false, true],
    ["reviewing", true, true, true],
    ["reading", false, false, true],
  ] as const)(
    "applies %s mode and retains history",
    (mode, errorToast, warningToast, badge) => {
      render(<NotificationCenter />);
      fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
      fireEvent.change(screen.getByLabelText("Mode"), { target: { value: mode } });
      fireEvent.click(screen.getByRole("button", { name: "Close notifications" }));
      act(() => {
        notify("Compile failed", { severity: "error" });
        notify("Missing citation", { severity: "warning" });
      });
      expect(Boolean(screen.queryByText("Compile failed"))).toBe(errorToast);
      expect(Boolean(screen.queryByText("Missing citation"))).toBe(warningToast);
      expect(
        screen.getByRole("button", {
          name: badge ? "Notifications, 2 unread" : "Notifications",
        }),
      ).toBeVisible();
      expect(getNotifications()).toHaveLength(2);
      expect(localStorage.getItem("latexdo.notificationMode")).toBe(mode);
      fireEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
      expect(screen.getByText("Compile failed")).toBeVisible();
      expect(screen.getByText("Missing citation")).toBeVisible();
    },
  );

  it("restores the mode without replaying suppressed notifications when changed", () => {
    localStorage.setItem("latexdo.notificationMode", "do-not-disturb");
    const view = render(<NotificationCenter />);
    act(() => {
      notify("Compile failed");
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    expect(screen.getByLabelText("Mode")).toHaveValue("do-not-disturb");
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "writing" } });
    fireEvent.click(screen.getByRole("button", { name: "Close notifications" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    act(() => {
      notify("New error");
    });
    expect(screen.getByRole("alert")).toHaveTextContent("New error");
    view.unmount();
    render(<NotificationCenter />);
    fireEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    expect(screen.getByLabelText("Mode")).toHaveValue("writing");
  });

  it("toasts errors, counts them on the bell and lists everything", () => {
    render(<NotificationCenter />);
    act(() => {
      notify("Saved main.tex");
      notify("Compile failed: missing \\end{document}");
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Compile failed");
    const bell = screen.getByRole("button", { name: "Notifications, 1 unread" });

    fireEvent.click(bell);
    const panel = screen.getByRole("dialog", { name: "Notifications" });
    expect(within(panel).getByText("Saved main.tex")).toBeVisible();
    expect(within(panel).getByText(/Compile failed/)).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Notifications" })).toBeVisible();

    fireEvent.click(
      within(panel).getByRole("button", { name: "Clear all notifications" }),
    );
    expect(within(panel).getByText("No notifications yet.")).toBeVisible();
  });

  it("shows an answer that was asked for, though it is only information", () => {
    render(<NotificationCenter />);
    act(() => {
      notify("Saved main.tex");
      notify("No writing issues found.", { popup: true });
    });
    const toasts = [...document.querySelectorAll(".notification-toast")];
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toHaveTextContent("No writing issues found.");
  });

  it("gives every notification the same card, and drops what was only passing", () => {
    act(() => {
      notify("Loading project…");
      notify("Ready");
      notify("Opened main.tex");
      notify("The library could not be saved. Close it and try again.", {
        severity: "error",
      });
      notify("Hello", { detail: "How are you?", popup: true });
    });
    render(<NotificationCenter />);
    fireEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    const cards = [...document.querySelectorAll(".notification-card")];
    expect(cards.map((card) => card.querySelector("strong")?.textContent)).toEqual([
      "Hello",
      "The library could not be saved.",
      "Opened main.tex",
    ]);
    for (const card of cards)
      expect(card.querySelectorAll(".notification-icon > svg")).toHaveLength(1);
    expect(screen.getByText("Close it and try again.")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Activity" })).toBeVisible();
  });

  it("deletes only the selected notification and shows the empty state after the last", () => {
    render(<NotificationCenter />);
    act(() => {
      notify("First message");
      notify("Second message");
    });
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Delete notification: First message" }),
    );
    expect(screen.queryByText("First message")).not.toBeInTheDocument();
    expect(screen.getByText("Second message")).toBeVisible();
    expect(getNotifications().map((entry) => entry.message)).toEqual([
      "Second message",
    ]);
    fireEvent.click(
      screen.getByRole("button", { name: "Delete notification: Second message" }),
    );
    expect(screen.getByText("No notifications yet.")).toBeVisible();
  });

  it("deletes a toast from the log and updates the unread count", () => {
    render(<NotificationCenter />);
    act(() => {
      notify("Compile failed");
      notify("Missing bibliography");
    });
    expect(
      screen.getByRole("button", { name: "Notifications, 2 unread" }),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Delete notification: Compile failed" }),
    );
    expect(screen.queryByText("Compile failed")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Notifications, 1 unread" }));
    expect(screen.getByText("Missing bibliography")).toBeVisible();
    expect(screen.queryByText("Compile failed")).not.toBeInTheDocument();
  });

  it("records uncaught errors as system notifications", () => {
    render(<NotificationCenter />);
    act(() => {
      window.dispatchEvent(
        new ErrorEvent("error", { error: new Error("Renderer exploded") }),
      );
    });
    fireEvent.click(screen.getByRole("button", { name: /Notifications/ }));
    expect(screen.getByText("Renderer exploded")).toBeVisible();
    expect(screen.getByText(/Error · System/)).toBeVisible();
  });
});

it("lists uncaught failures, but not work the editor cancelled", () => {
  clearNotifications();
  render(<NotificationCenter />);
  const reject = (reason: Error) => {
    const event = new Event("unhandledrejection");
    Object.defineProperty(event, "reason", { value: reason });
    act(() => void window.dispatchEvent(event));
  };
  reject(Object.assign(new Error("Canceled"), { name: "Canceled" }));
  reject(new Error("disk is full"));
  expect(getNotifications().map(({ message }) => message)).toEqual(["disk is full"]);
});

describe("popups on the screen", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  it("stay while they are being read, and leave afterwards", () => {
    render(<NotificationCenter />);
    act(() => void notify("Compile failed"));
    const popups = screen.getByRole("alert").parentElement!;
    fireEvent.pointerEnter(popups);
    wait(30_000);
    expect(screen.getByRole("alert")).toBeVisible();
    fireEvent.pointerLeave(popups);
    wait(3_000);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // The next one leaves on its own again.
    act(() => void notify("Another failed"));
    wait(9_000);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("wait for the window to be looked at", () => {
    const visible = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    render(<NotificationCenter />);
    act(() => void notify("Compile failed"));
    wait(60_000);
    expect(screen.getByRole("alert")).toBeVisible();
    visible.mockReturnValue("visible");
    wait(3_000);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("do not pile up when the same thing fails again", () => {
    render(<NotificationCenter />);
    act(() => void notify("Compile failed"));
    wait(3_000);
    act(() => void notify("Compile failed"));
    expect(getNotifications()).toHaveLength(2);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });
});
