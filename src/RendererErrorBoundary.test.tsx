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
      screen.getByRole("heading", { name: "LatexDo needs to reload" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload LatexDo" })).toBeInTheDocument();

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
