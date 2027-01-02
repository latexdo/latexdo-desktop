import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeItem } from "../../electron/library/store";
import type { LibrarySnapshot } from "../../electron/library/types";
import { AccountLibraries } from "./AccountLibraries";

const item = (id: string, changes: object = {}) =>
  sanitizeItem({ id, title: id, libraryId: "MAIN2222", ...changes })!;
let snapshot: LibrarySnapshot;
let changed: () => void;
const stop = vi.fn();
const library = { snapshot: vi.fn(), createLibrary: vi.fn(), onChanged: vi.fn() };
const settle = () => act(async () => undefined);
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.clearAllMocks();
  snapshot = {
    libraries: [{ id: "MAIN2222", name: "My library" }],
    items: [
      item("AAAA2222"),
      item("BBBB2222", { finishedAt: "2026-01-05T00:00:00.000Z" }),
      item("CCCC2222", { deleted: true }),
    ],
    collections: [],
    storagePath: "",
  };
  library.snapshot.mockImplementation(async () => snapshot);
  library.onChanged.mockImplementation((listener: () => void) => {
    changed = listener;
    return stop;
  });
  window.latexdo = { library } as unknown as typeof window.latexdo;
});

describe("the libraries in the account", () => {
  it("shows what is in each one, follows changes, and opens the chosen one", async () => {
    const onOpen = vi.fn();
    const { unmount } = render(<AccountLibraries onOpen={onOpen} />);
    await settle();
    expect(screen.getByRole("heading", { name: "Library" })).toBeVisible();
    expect(button("Open My library")).toHaveAccessibleDescription("2 papers, 1 read");
    snapshot = {
      ...snapshot,
      libraries: [
        ...snapshot.libraries,
        { id: "WWWW2222", name: "Work" },
        { id: "EEEE2222", name: "Empty" },
      ],
      items: [...snapshot.items, item("DDDD2222", { libraryId: "WWWW2222" })],
    };
    changed();
    await settle();
    expect(screen.getByRole("heading", { name: "Libraries" })).toBeVisible();
    expect(button("Open Work")).toHaveAccessibleDescription("1 paper");
    expect(button("Open Empty")).toHaveAccessibleDescription("No papers yet");
    fireEvent.click(button("Open Work"));
    expect(onOpen).toHaveBeenCalledWith("WWWW2222");
    unmount();
    expect(stop).toHaveBeenCalledOnce();
  });

  it("makes a new library and opens it", async () => {
    const onOpen = vi.fn();
    render(<AccountLibraries onOpen={onOpen} />);
    await settle();
    fireEvent.click(button("New library"));
    fireEvent.click(button("Cancel"));
    fireEvent.click(button("New library"));
    const field = screen.getByLabelText("New library name");
    fireEvent.submit(field);
    expect(library.createLibrary).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: " Teaching " } });
    library.createLibrary.mockRejectedValueOnce(new Error("The disk is full."));
    fireEvent.submit(field);
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("The disk is full.");
    library.createLibrary.mockResolvedValue({ id: "TTTT2222", name: "Teaching" });
    fireEvent.submit(field);
    await settle();
    expect(library.createLibrary).toHaveBeenLastCalledWith("Teaching");
    expect(onOpen).toHaveBeenCalledWith("TTTT2222");
  });

  it("says when the library cannot be read, and when a name is missing", async () => {
    library.snapshot.mockRejectedValue(new Error("Damaged."));
    const { rerender } = render(<AccountLibraries onOpen={vi.fn()} />);
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("Damaged.");
    expect(button("Find my papers")).toBeDisabled();
    expect(button("Find my papers")).toHaveAccessibleDescription(
      "Add your name above first.",
    );
    const find = vi.fn();
    rerender(<AccountLibraries onOpen={vi.fn()} onFindPapers={find} />);
    fireEvent.click(button("Find my papers"));
    expect(find).toHaveBeenCalledOnce();
  });
});
