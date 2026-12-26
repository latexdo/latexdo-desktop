import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  changeChecks,
  dismissFinding,
  readChecks,
  useProjectChecks,
} from "./checksStore";
import { builtInChecks } from "./checkList";
import { WarningsPanel } from "./WarningsPanel";

const onOpenChecks = vi.fn();
function Panel({ projectId = "p" }) {
  return (
    <WarningsPanel
      projectId={projectId}
      checks={useProjectChecks(projectId)}
      onOpenChecks={onOpenChecks}
    >
      <p>The list</p>
    </WarningsPanel>
  );
}

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("WarningsPanel", () => {
  it("asks for a paper first", () => {
    render(<Panel projectId="" />);
    expect(screen.getByText("Open a paper to see its warnings.")).toBeVisible();
    expect(screen.queryByText("The list")).toBeNull();
  });

  it("brings back a dismissed warning", () => {
    dismissFinding("p", {
      check: "warnings",
      key: "k",
      finding: { message: "Too wide" },
    });
    render(<Panel />);
    expect(screen.getByText("1 dismissed")).toBeVisible();
    fireEvent.click(screen.getByText("Bring Back"));
    expect(screen.queryByText("1 dismissed")).toBeNull();
    expect(readChecks("p").dismissed).toEqual([]);
  });

  it("is apart from the checks, and undoes a skip made when it was one", () => {
    expect(builtInChecks.map(({ id }) => id)).not.toContain("warnings");
    changeChecks("p", (current) => ({ ...current, off: ["warnings", "venue"] }));
    render(<Panel />);
    fireEvent.click(screen.getByRole("button", { name: "Show Them" }));
    expect(readChecks("p").off).toEqual(["venue"]);
    fireEvent.click(screen.getByRole("button", { name: "Open Checks" }));
    expect(onOpenChecks).toHaveBeenCalledOnce();
  });
});
