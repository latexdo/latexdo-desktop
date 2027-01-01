import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RendererErrorBoundary } from "./RendererErrorBoundary";

const originalLatexDo = window.latexdo;

function BrokenChild() {
  throw new Error("render failed");
  return null;
}

afterEach(() => {
  Object.defineProperty(window, "latexdo", {
    configurable: true,
    value: originalLatexDo,
  });
  vi.restoreAllMocks();
});

describe("RendererErrorBoundary", () => {
  it("renders a recovery state and reports the React error", async () => {
    const reportRendererIssue = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window, "latexdo", {
      configurable: true,
      value: { reportRendererIssue },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <RendererErrorBoundary>
        <BrokenChild />
      </RendererErrorBoundary>,
    );

    expect(
      screen.getByRole("heading", { name: "LatexDo needs a fresh start" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload LatexDo" })).toHaveFocus();
    // What failed is there for who wants it, and out of the way.
    expect(screen.getByText("render failed")).not.toBeVisible();

    await waitFor(() => {
      expect(reportRendererIssue).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "renderer-react-error",
          error: expect.objectContaining({
            message: "render failed",
          }),
        }),
      );
    });
  });

  it("keeps the look chosen in the app", () => {
    window.localStorage.setItem("latexdo.settings", '{"appearanceMode":"light"}');
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <RendererErrorBoundary>
        <BrokenChild />
      </RendererErrorBoundary>,
    );
    expect(screen.getByRole("main").style.colorScheme).toBe("light");
    window.localStorage.removeItem("latexdo.settings");
  });

  it("can be asked again when reloading fails", async () => {
    Object.defineProperty(window, "latexdo", {
      configurable: true,
      value: { reloadWindow: vi.fn().mockRejectedValue(new Error("no")) },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <RendererErrorBoundary>
        <BrokenChild />
      </RendererErrorBoundary>,
    );
    const button = screen.getByRole("button", { name: "Reload LatexDo" });
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-busy", "true");
    await waitFor(() => expect(button).toHaveAttribute("aria-busy", "false"));
  });

  it("reloads the window from the recovery state", () => {
    // By the app: in its window, a page may not navigate by itself.
    const reloadWindow = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window, "latexdo", {
      configurable: true,
      value: {
        reportRendererIssue: vi.fn().mockResolvedValue(undefined),
        reloadWindow,
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <RendererErrorBoundary>
        <BrokenChild />
      </RendererErrorBoundary>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reload LatexDo" }));
    expect(reloadWindow).toHaveBeenCalledOnce();
  });
});
