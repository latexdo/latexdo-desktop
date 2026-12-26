import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LibrarySettings as Settings } from "../../../electron/library/types";
import { LibrarySettings } from "./LibrarySettings";

const settings: Settings = {
  pdfMode: "link",
  findPdfOnAdd: true,
  citationKeyPattern: "authorYear",
  contactEmail: "",
};
const state = (changes: Partial<Settings> = {}) => ({
  settings: { ...settings, ...changes },
  storagePath: "/library/storage",
  libraryPath: "/library/library.json",
});
const library = { getSettings: vi.fn(), saveSettings: vi.fn(), openFolder: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  library.getSettings.mockResolvedValue(state());
  library.saveSettings.mockImplementation(async (next: Settings) => state(next));
  window.latexdo = { library } as unknown as typeof window.latexdo;
});
const click = (element: Element) => act(async () => void fireEvent.click(element));

describe("library settings", () => {
  it("saves each choice as it is made", async () => {
    render(<LibrarySettings />);
    expect(await screen.findByText("/library/library.json")).toBeVisible();
    await click(screen.getByLabelText(/Download a copy/));
    expect(library.saveSettings).toHaveBeenLastCalledWith({
      ...settings,
      pdfMode: "store",
    });
    expect(screen.getByRole("status")).toHaveTextContent("Saved.");
    library.saveSettings.mockClear();
    await click(screen.getByLabelText(/Download a copy/));
    expect(library.saveSettings.mock.lastCall![0].pdfMode).toBe("link");
    await click(screen.getByLabelText(/Look for a free PDF/));
    expect(library.saveSettings.mock.lastCall![0].findPdfOnAdd).toBe(false);
    await act(async () => {
      fireEvent.change(screen.getByLabelText(/Citation keys/), {
        target: { value: "authorYearTitle" },
      });
    });
    expect(library.saveSettings.mock.lastCall![0].citationKeyPattern).toBe(
      "authorYearTitle",
    );
  });

  it("keeps a change made before the last one was saved", async () => {
    render(<LibrarySettings />);
    const pdf = await screen.findByLabelText(/Look for a free PDF/);
    await act(async () => {
      fireEvent.click(pdf);
      fireEvent.click(screen.getByLabelText(/Download a copy/));
    });
    expect(library.saveSettings).toHaveBeenLastCalledWith({
      ...settings,
      findPdfOnAdd: false,
      pdfMode: "store",
    });
  });

  it("says when an address was not accepted", async () => {
    library.saveSettings.mockResolvedValue(state());
    render(<LibrarySettings />);
    fireEvent.change(await screen.findByLabelText(/Contact email/), {
      target: { value: "nobody@invalid" },
    });
    await act(async () => void fireEvent.blur(screen.getByLabelText(/Contact email/)));
    expect(screen.getByRole("status")).toHaveTextContent("not an email address");
  });

  it("shows what went wrong", async () => {
    library.saveSettings.mockRejectedValue(new Error("Disk full."));
    library.openFolder.mockRejectedValue(new Error("No such folder."));
    const { unmount } = render(<LibrarySettings />);
    await click(await screen.findByLabelText(/Look for a free PDF/));
    expect(screen.getByRole("status")).toHaveTextContent("Disk full.");
    await click(screen.getByRole("button", { name: /Open the folder/ }));
    expect(screen.getByRole("status")).toHaveTextContent("No such folder.");
    unmount();
    library.getSettings.mockRejectedValue(new Error("Damaged."));
    render(<LibrarySettings />);
    expect(await screen.findByText("Damaged.")).toBeVisible();
  });
});
