import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { GitChangeEntry } from "../types";
import {
  CommitContextMenu,
  SourceControlView,
  type SourceControlViewProps,
} from "./SourceControlView";

const change: GitChangeEntry = {
  path: "chapters/intro.tex",
  indexStatus: "modified",
  worktreeStatus: "modified",
  staged: true,
  unstaged: true,
  untracked: false,
  conflicted: false,
};

function view() {
  const action = vi.fn();
  const named =
    (name: string) =>
    (...args: unknown[]) =>
      void action(name, ...args);
  const props = {
    status: {
      isRepo: true,
      branch: "main",
      upstream: "origin/main",
      entries: [change],
    },
    info: { remotes: ["origin"], branches: [], stashCount: 2, hasCommits: true },
    loading: false,
    busy: null,
    error: "",
    message: "Fix intro",
    graph: undefined,
    ...Object.fromEntries(
      [
        "onDismissError",
        "onMessageChange",
        "onCommit",
        "onAction",
        "onRefresh",
        "onInit",
        "onPickBranch",
        "onCreateBranch",
        "onDeleteBranch",
        "onPublish",
        "onStash",
        "onStage",
        "onUnstage",
        "onDiscard",
        "onStageAll",
        "onUnstageAll",
        "onDiscardAll",
        "onOpenDiff",
        "onOpenFile",
        "onContextMenu",
      ].map((name) => [name, named(name)]),
    ),
  } as unknown as SourceControlViewProps;
  render(<SourceControlView {...props} />);
  return action;
}

it.each([
  ["Pull", "onAction", { kind: "pull" }],
  ["Push", "onAction", { kind: "push" }],
  ["Fetch", "onAction", { kind: "fetch" }],
  ["Commit All", "onCommit", { all: true }],
  ["Undo Last Commit", "onAction", { kind: "undo-last-commit" }],
  ["Pop Latest Stash (2)", "onAction", { kind: "stash-pop" }],
])("the Source Control menu: %s", (label, name, argument) => {
  const action = view();
  fireEvent.click(screen.getByRole("button", { name: "More Source Control actions" }));
  fireEvent.click(screen.getByRole("menuitem", { name: label }));
  expect(action).toHaveBeenCalledExactlyOnceWith(name, argument);
});

it.each([
  ["Commit Staged", []],
  ["Commit All", [{ all: true }]],
  ["Commit & Push", [{ push: true }]],
  ["Commit & Sync", [{ sync: true }]],
  [/Amend/, [{ amend: true }]],
])("the commit button's menu: %s", (label, args) => {
  const action = view();
  fireEvent.click(screen.getByRole("button", { name: "More commit actions" }));
  fireEvent.click(screen.getByRole("menuitem", { name: label }));
  expect(action).toHaveBeenCalledExactlyOnceWith("onCommit", ...args);
});

it.each([
  ["Copy Commit Hash", "copy-hash"],
  ["Copy Commit Message", "copy-message"],
  ["Create Branch…", "branch-at"],
  ["Create Tag…", "tag"],
  ["Checkout (Detached)…", "checkout-commit"],
  ["Cherry Pick…", "cherry-pick"],
  ["Revert Commit…", "revert"],
])("a commit's menu: %s", (label, kind) => {
  const onAction = vi.fn();
  const commit = { hash: "abc1234", shortHash: "abc1234", subject: "Fix" };
  const props = { commit, x: 1, y: 1, onAction, onOpen: vi.fn(), onClose: vi.fn() };
  render(
    <CommitContextMenu
      {...(props as never as Parameters<typeof CommitContextMenu>[0])}
    />,
  );
  fireEvent.click(screen.getByRole("menuitem", { name: label }));
  expect(onAction).toHaveBeenCalledExactlyOnceWith(kind);
});

it("folds the changes and each group of files", () => {
  view();
  const groups = screen
    .getAllByRole("button")
    .filter(
      (button) =>
        button.hasAttribute("aria-expanded") && /change/i.test(button.textContent!),
    );
  expect(groups.length).toBeGreaterThan(1);
  for (const group of groups.reverse()) {
    const before = document.querySelectorAll('[role="list"]').length;
    fireEvent.click(group);
    expect(group).toHaveAttribute("aria-expanded", "false");
    expect(document.querySelectorAll('[role="list"]').length).toBeLessThan(before);
    fireEvent.click(group);
    expect(document.querySelectorAll('[role="list"]').length).toBe(before);
  }
});
