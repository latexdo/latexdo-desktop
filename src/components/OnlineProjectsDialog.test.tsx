import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OnlineProjectsDialog } from "./OnlineProjectsDialog";

const list = vi.fn();
const localList = vi.fn();
const local = {
  rootPath: "/Users/me/papers/thesis",
  name: "Thesis",
  lastOpened: Date.now(),
  available: true,
};
const owned = {
  id: "project_one",
  name: "My lost paper",
  expiresAt: Date.now() + 86400000,
  needsKey: false,
};
function props() {
  return {
    onClose: vi.fn(),
    onOpen: vi.fn().mockResolvedValue(undefined),
    onDelete: vi.fn().mockResolvedValue(undefined),
    onOpenLocal: vi.fn().mockResolvedValue(undefined),
    onJoin: vi.fn().mockResolvedValue(undefined),
    joining: false,
    joinError: "",
    waitingMessage: "",
    onCancelJoin: vi.fn(),
  };
}
beforeEach(() => {
  list.mockReset().mockResolvedValue([owned]);
  localList.mockReset().mockResolvedValue([]);
  window.latexdo = {
    listOnlineProjects: list,
    listLocalProjects: localList,
    forgetLocalProject: vi.fn().mockResolvedValue(undefined),
  } as unknown as Window["latexdo"];
});

describe("desktop online recovery", () => {
  it("requires confirmation to delete an owned online copy and keeps local rows", async () => {
    localList.mockResolvedValue([local]);
    const p = props();
    render(<OnlineProjectsDialog {...p} />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Delete online copy of My lost paper",
      }),
    );
    expect(p.onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(p.onDelete).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Delete online copy of My lost paper" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete online copy" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Reopen My lost paper" })).toBeNull(),
    );
    expect(p.onDelete).toHaveBeenCalledWith(owned.id);
    expect(screen.getByRole("button", { name: "Open Thesis" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Delete online copy of Thesis" }),
    ).toBeNull();
  });

  it("retains the project and reports server refusal when deletion fails", async () => {
    const p = props();
    p.onDelete.mockRejectedValue(new Error("Only the owner can delete this project."));
    render(<OnlineProjectsDialog {...p} />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Delete online copy of My lost paper",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete online copy" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only the owner");
    expect(screen.getByRole("button", { name: "Reopen My lost paper" })).toBeVisible();
  });
  it("filters and searches local and online copies and opens the correct local path", async () => {
    localList.mockResolvedValue([local]);
    const p = props();
    render(<OnlineProjectsDialog {...p} />);
    await screen.findByRole("button", { name: "Open Thesis" });
    expect(screen.getByRole("button", { name: "Reopen My lost paper" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /^Local/ }));
    expect(screen.queryByRole("button", { name: "Reopen My lost paper" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "missing" } });
    expect(screen.getByText("No matching projects")).toBeVisible();
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "papers/thesis" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Open Thesis" }));
    await waitFor(() => expect(p.onOpenLocal).toHaveBeenCalledWith(local.rootPath));
    expect(p.onOpen).not.toHaveBeenCalled();
  });

  it("keeps local folders usable when the online service fails and identifies missing folders", async () => {
    list.mockRejectedValue(new Error("Offline"));
    localList.mockResolvedValue([
      local,
      { ...local, name: "Moved", rootPath: "/gone", available: false },
    ]);
    const p = props();
    render(<OnlineProjectsDialog {...p} />);
    expect(await screen.findByRole("button", { name: "Open Thesis" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Locate Moved" })).toBeEnabled();
    expect(screen.getByText("Not found")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Locate Moved" }));
    await waitFor(() => expect(p.onOpenLocal).toHaveBeenCalledWith(undefined));
  });

  it("opens like Settings and closes with Escape when focused", async () => {
    const p = props();
    render(<OnlineProjectsDialog {...p} />);
    const dialog = screen.getByRole("dialog", { name: "My projects" });
    expect(dialog).toHaveAttribute("aria-modal", "false");
    expect(dialog).toHaveClass("settings-dialog");
    expect(dialog.parentElement).toHaveClass("settings-backdrop");
    expect(dialog).toHaveFocus();
    await screen.findByRole("button", { name: "Reopen My lost paper" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(p.onClose).toHaveBeenCalledOnce();
  });

  it("leaves workspace keyboard input available while open", async () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const view = render(<OnlineProjectsDialog {...props()} />);
    await screen.findByRole("button", { name: "Reopen My lost paper" });
    trigger.focus();
    expect(fireEvent.keyDown(window, { key: "Tab" })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "Escape" })).toBe(true);
    view.unmount();
    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it("reopens the selected owned project with a short retention notice", async () => {
    const p = props();
    render(<OnlineProjectsDialog {...p} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Reopen My lost paper" }),
    );
    await waitFor(() => expect(p.onOpen).toHaveBeenCalledWith("project_one"));
    expect(
      screen.getByText(/Online copies expire 1 year after creation/),
    ).toBeVisible();
  });

  it("offers the invite fallback for a new installation without suggesting a public search", async () => {
    list.mockResolvedValue([]);
    const p = props();
    render(<OnlineProjectsDialog {...p} />);
    expect(await screen.findByText(/No saved projects/)).toBeVisible();
    expect(screen.queryByLabelText("Project link or invite")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open with an invite" }));
    const input = screen.getByLabelText("Project link or invite");
    fireEvent.change(input, { target: { value: "  latexdo-invite:secret  " } });
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(p.onJoin).toHaveBeenCalledWith("latexdo-invite:secret");
    expect(input).toHaveAttribute("type", "password");
  });

  it("does not open projects with a missing key", async () => {
    list.mockResolvedValue([
      { ...owned, needsKey: true, name: "Encrypted project — invite key required" },
    ]);
    render(<OnlineProjectsDialog {...props()} />);
    expect(
      await screen.findByRole("button", { name: /Reopen Encrypted project/ }),
    ).toBeDisabled();
    expect(screen.getByText(/Invite key required/)).toBeVisible();
  });
  it("removes a saved local entry without invoking online deletion or opening a folder", async () => {
    localList.mockResolvedValue([local]);
    const p = props();
    render(<OnlineProjectsDialog {...p} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Remove Thesis from list" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Open Thesis" })).toBeNull(),
    );
    expect(window.latexdo.forgetLocalProject).toHaveBeenCalledWith(local.rootPath);
    expect(p.onDelete).not.toHaveBeenCalled();
    expect(p.onOpenLocal).not.toHaveBeenCalled();
  });

  it("shows access failures and permits a retry", async () => {
    list.mockRejectedValueOnce(new Error("Network unavailable"));
    render(<OnlineProjectsDialog {...props()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Network unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(
      await screen.findByRole("button", { name: "Reopen My lost paper" }),
    ).toBeVisible();
  });

  it("reports a revoked or expired project without claiming to recover it", async () => {
    const p = props();
    p.onOpen.mockRejectedValue(new Error("Project unavailable"));
    render(<OnlineProjectsDialog {...p} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Reopen My lost paper" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Project unavailable");
  });

  it("keeps approval explicit and cancels waiting when leaving the screen", () => {
    const p = props();
    const view = render(
      <OnlineProjectsDialog
        {...p}
        joining
        waitingMessage="Waiting for owner approval"
      />,
    );
    expect(screen.getByText("Waiting for owner approval")).toBeVisible();
    expect(screen.getByRole("button", { name: "Opening…" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(p.onCancelJoin).toHaveBeenCalledOnce();
    view.unmount();
    expect(p.onCancelJoin).toHaveBeenCalledTimes(2);
  });
});
