import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PanelErrorBoundary } from "./PanelErrorBoundary";

afterEach(() => vi.restoreAllMocks());

it("keeps a failure inside its panel, reports it and can try again", () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const reportRendererIssue = vi.fn().mockResolvedValue(undefined);
  window.latexdo = { reportRendererIssue } as unknown as typeof window.latexdo;
  let broken = true;
  const Panel = () => {
    if (broken) throw new ReferenceError("useRef is not defined");
    return <p>Works</p>;
  };
  render(
    <>
      <p>Editor</p>
      <PanelErrorBoundary name="The AI chat">
        <Panel />
      </PanelErrorBoundary>
    </>,
  );
  expect(screen.getByText("Editor")).toBeVisible();
  expect(screen.getByText("The AI chat stopped working")).toBeVisible();
  expect(reportRendererIssue.mock.calls[0][0]).toMatchObject({
    kind: "renderer-react-error",
    context: { source: "panel: The AI chat" },
  });
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(screen.getByText("Works")).toBeVisible();
});
