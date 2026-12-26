import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GitGraphCommit } from "../../types";
import { ScmGraph } from "./ScmGraph";

const commit = (hash: string, extra: Partial<GitGraphCommit> = {}) =>
  ({
    hash,
    shortHash: hash.slice(0, 7),
    subject: `Commit ${hash}`,
    author: "Ada",
    date: "2026-01-02T00:00:00Z",
    parents: [],
    refs: [],
    lane: 0,
    segments: [],
    ...extra,
  }) as unknown as GitGraphCommit;

const commits = [
  commit("aaaaaaa1", { parents: ["bbbbbbb2"] }),
  commit("bbbbbbb2", { segments: [{ fromLane: 0, toLane: 1 }] as never }),
];
const props = {
  commits,
  loading: false,
  hasMore: true,
  onLoadMore: vi.fn(),
  expanded: new Set<string>(),
  onToggle: vi.fn(),
  files: new Map(),
  onOpenFile: vi.fn(),
  onContextMenu: vi.fn(),
};
const row = (hash: string) =>
  document.querySelector<HTMLElement>(`[data-hash="${hash}"]`)!;
const focusable = (hash: string) =>
  row(hash).matches("[tabindex]")
    ? row(hash)
    : row(hash).querySelector<HTMLElement>("[tabindex]")!;

beforeEach(() => vi.clearAllMocks());

describe("ScmGraph", () => {
  it("opens a commit with Enter or Space, not with other keys", () => {
    render(<ScmGraph {...props} />);
    fireEvent.keyDown(focusable("aaaaaaa1"), { key: "x" });
    expect(props.onToggle).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(focusable("aaaaaaa1"), { key: "Enter" })).toBe(false);
    fireEvent.keyDown(focusable("bbbbbbb2"), { key: " " });
    expect(props.onToggle.mock.calls.map(([c]) => c.hash)).toEqual([
      "aaaaaaa1",
      "bbbbbbb2",
    ]);
  });

  it("offers a commit's actions by right-click and by its button", () => {
    render(<ScmGraph {...props} />);
    fireEvent.contextMenu(focusable("aaaaaaa1"), { clientX: 12, clientY: 34 });
    expect(props.onContextMenu).toHaveBeenLastCalledWith(commits[0], 12, 34);
    fireEvent.click(
      screen.getByRole("button", { name: "Actions for Commit bbbbbbb2" }),
    );
    expect(props.onContextMenu).toHaveBeenLastCalledWith(commits[1], 0, 0);
    // The button does not also open the commit.
    expect(props.onToggle).not.toHaveBeenCalled();
  });

  it("draws a curve where a line changes lane", () => {
    const { container } = render(<ScmGraph {...props} />);
    const lines = [...container.querySelectorAll("path")].map((p) =>
      p.getAttribute("d"),
    );
    expect(lines).toContain("M 6 0 C 6 11, 18 11, 18 22");
  });

  it("loads older commits near the end only", () => {
    const { container, rerender } = render(<ScmGraph {...props} />);
    const list = [...container.querySelectorAll<HTMLElement>("*")].find((element) => {
      fireEvent.scroll(element);
      return props.onLoadMore.mock.calls.length > 0;
    })!;
    props.onLoadMore.mockClear();
    const size = (scrollTop: number) => {
      Object.defineProperties(list, {
        scrollHeight: { configurable: true, value: 1000 },
        clientHeight: { configurable: true, value: 200 },
        scrollTop: { configurable: true, value: scrollTop },
      });
      fireEvent.scroll(list);
    };
    size(100);
    expect(props.onLoadMore).not.toHaveBeenCalled();
    size(750);
    expect(props.onLoadMore).toHaveBeenCalledOnce();
    rerender(<ScmGraph {...props} hasMore={false} />);
    size(800);
    rerender(<ScmGraph {...props} loading />);
    size(800);
    expect(props.onLoadMore).toHaveBeenCalledOnce();
  });

  it("brings the current commit into view", () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled(this.getAttribute("data-hash"));
    };
    render(<ScmGraph {...props} revealHash="bbbbbbb2" />);
    expect(scrolled).toHaveBeenCalledWith("bbbbbbb2");
  });
});
