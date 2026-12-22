import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ActivityItems } from "./ActivityItems";
afterEach(() => localStorage.clear());
const slot = (button: HTMLElement) => button.closest<HTMLElement>("[draggable]")!;
const items = (
  <ActivityItems>
    <button title="Explorer">Explorer</button>
    <button title="Search">Search</button>
  </ActivityItems>
);
it("reorders with the keyboard and restores the order after remount (#258)", () => {
  render(items);
  fireEvent.keyDown(screen.getByText("Search"), { altKey: true, key: "ArrowUp" });
  expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
    "Search",
    "Explorer",
  ]);
  cleanup();
  render(items);
  expect(screen.getAllByRole("button")[0]).toHaveTextContent("Search");
});
it("moves a dragged activity before its drop target", () => {
  render(items);
  const dataTransfer = { setData() {}, effectAllowed: "", dropEffect: "" };
  fireEvent.dragStart(slot(screen.getByText("Search")), { dataTransfer });
  fireEvent.drop(slot(screen.getByText("Explorer")), { dataTransfer });
  expect(screen.getAllByRole("button")[0]).toHaveTextContent("Search");
});

it("can drag an activity down onto its immediate neighbor", () => {
  render(items);
  const dataTransfer = { setData() {}, effectAllowed: "", dropEffect: "" };
  fireEvent.dragStart(slot(screen.getByText("Explorer")), { dataTransfer });
  fireEvent.drop(slot(screen.getByText("Search")), { dataTransfer });
  expect(screen.getAllByRole("button")[0]).toHaveTextContent("Search");
});

const order = () => screen.getAllByRole("button").map((button) => button.textContent);

it("ignores unreadable or non-array saved orders and non-string ids", () => {
  localStorage.setItem("latexdo.activity-order.v1", "{not json");
  render(items);
  expect(order()).toEqual(["Explorer", "Search"]);
  cleanup();
  localStorage.setItem("latexdo.activity-order.v1", '{"a":1}');
  render(items);
  expect(order()).toEqual(["Explorer", "Search"]);
  cleanup();
  localStorage.setItem("latexdo.activity-order.v1", '[3,"Search"]');
  render(items);
  expect(order()).toEqual(["Search", "Explorer"]);
});

it("moves down with Alt+ArrowDown and ignores other keys and edges", () => {
  render(items);
  const explorer = screen.getByText("Explorer");
  fireEvent.keyDown(explorer, { key: "ArrowDown" });
  fireEvent.keyDown(explorer, { altKey: true, key: "Enter" });
  fireEvent.keyDown(explorer, { altKey: true, key: "ArrowUp" });
  expect(order()).toEqual(["Explorer", "Search"]);
  fireEvent.keyDown(explorer, { altKey: true, key: "ArrowDown" });
  expect(order()).toEqual(["Search", "Explorer"]);
});

it("keeps working when the order cannot be saved", () => {
  const original = Storage.prototype.setItem;
  Storage.prototype.setItem = () => {
    throw new Error("quota");
  };
  try {
    render(items);
    fireEvent.keyDown(screen.getByText("Search"), { altKey: true, key: "ArrowUp" });
    expect(order()).toEqual(["Search", "Explorer"]);
  } finally {
    Storage.prototype.setItem = original;
  }
});

it("marks the dragged item, accepts drag-over only while dragging and resets on drag end", () => {
  render(items);
  const explorer = slot(screen.getByText("Explorer"));
  const search = slot(screen.getByText("Search"));
  const dataTransfer = { setData() {}, effectAllowed: "", dropEffect: "" };
  expect(fireEvent.dragOver(search, { dataTransfer })).toBe(true);
  fireEvent.dragStart(explorer, { dataTransfer });
  expect(explorer).toHaveClass("activity-dragging");
  expect(fireEvent.dragOver(search, { dataTransfer })).toBe(false);
  expect(dataTransfer.dropEffect).toBe("move");
  fireEvent.dragEnd(explorer);
  expect(explorer).not.toHaveClass("activity-dragging");
  fireEvent.drop(search, { dataTransfer });
  expect(order()).toEqual(["Explorer", "Search"]);
  fireEvent.dragStart(explorer, { dataTransfer });
  fireEvent.drop(explorer, { dataTransfer });
  expect(order()).toEqual(["Explorer", "Search"]);
});

it("shows a name beside the icon at once, and how to hide an open panel", () => {
  render(
    <ActivityItems>
      <button title="Explorer" aria-pressed>
        E
      </button>
      <button title="Search">S</button>
    </ActivityItems>,
  );
  const tip = () => document.querySelector(".hover-tip");
  const explorer = screen.getByRole("button", { name: "Explorer" });
  fireEvent.pointerEnter(explorer.parentElement!, { pointerType: "mouse" });
  expect(tip()).toHaveTextContent("ExplorerClick again to hide its panel");
  // The system's own tooltip would come on top a second later.
  expect(explorer).not.toHaveAttribute("title");
  fireEvent.click(explorer);
  expect(tip()).toBeNull();
  expect(explorer).toHaveAttribute("title", "Explorer");
  fireEvent.pointerEnter(screen.getByText("S").parentElement!, {
    pointerType: "touch",
  });
  expect(tip()).toBeNull();
});

it("keeps side panels and workspaces apart, whatever the saved order", () => {
  localStorage.setItem(
    "latexdo.activity-order.v1",
    JSON.stringify(["Library", "Git", "Files", "Graph"]),
  );
  const { container } = render(
    <ActivityItems dividerBefore="Graph">
      <button title="Files">Files</button>
      <button title="Git">Git</button>
      <button title="Graph">Graph</button>
      <button title="Library">Library</button>
    </ActivityItems>,
  );
  const shown = () =>
    [...container.querySelectorAll("button, [role=separator]")].map(
      (element) => element.textContent || "|",
    );
  expect(shown()).toEqual(["Git", "Files", "|", "Library", "Graph"]);
  // Moving a panel past the line leaves everything where it is.
  fireEvent.keyDown(screen.getByText("Files"), { key: "ArrowDown", altKey: true });
  expect(shown()).toEqual(["Git", "Files", "|", "Library", "Graph"]);
});
