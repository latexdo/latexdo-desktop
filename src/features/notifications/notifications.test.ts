import { beforeEach, describe, expect, it } from "vitest";
import {
  classifyMessage,
  clearNotifications,
  getNotifications,
  markAllNotificationsRead,
  notify,
} from "./notifications";

beforeEach(() => clearNotifications());

describe("classifyMessage", () => {
  it.each([
    ["Update check failed: Website unavailable", "error"],
    ["Could not open the project.", "error"],
    ["LatexDo couldn't access the microphone.", "error"],
    ["Compiled with no errors", "info"],
    ["Ollama is offline", "warning"],
    ["Saved main.tex", "info"],
    // Why a button did nothing has to be seen.
    ["No LaTeX link at the cursor.", "warning"],
    ["Open a TeX file first.", "warning"],
    ["Compile successfully before downloading the PDF", "warning"],
    ["Already cited near the cursor: knuth", "warning"],
    ["notes.tex is no longer in this project.", "warning"],
    ["Opened main.tex", "info"],
    ["Compiling main.tex in the background...", "info"],
    ["Choose a PDF file to review in Reader Mode...", "info"],
    ["No visual change", "info"],
    // A name is not a problem, and one zero does not hide the other count.
    ["Saved error-analysis.tex", "info"],
    ["Opened chapters/missing-data.tex:12:3", "info"],
    ["Renamed invalid.tex to ok.tex", "info"],
    ["Created folder failures", "info"],
    ["Applied fix: Missing $ inserted. Recompiling...", "info"],
    ["Could not save error-analysis.tex", "error"],
    ["Saved main.tex, but the upload failed", "error"],
    ["Build finished with 3 errors, 0 warnings", "error"],
    ["No errors, 2 warnings", "warning"],
    ["Compiled with 0 errors and 0 warnings", "info"],
  ] as const)("%s → %s", (message, severity) => {
    expect(classifyMessage(message)).toBe(severity);
  });
});

describe("notify", () => {
  it("leaves out Electron's channel names", () => {
    notify("Error invoking remote method 'git:push': Error: No remote is set.");
    expect(getNotifications()[0].message).toBe("No remote is set.");
  });

  it("records newest first and ignores blank messages", () => {
    notify("First", { now: 1 });
    notify("   ", { now: 2 });
    notify("Second", { now: 10_000 });
    expect(getNotifications().map((entry) => entry.message)).toEqual([
      "Second",
      "First",
    ]);
  });

  it("collapses an immediately repeated message", () => {
    notify("Compile failed", { now: 1_000 });
    notify("Compile failed", { now: 1_500 });
    notify("Compile failed", { now: 5_000 });
    expect(getNotifications()).toHaveLength(2);
  });

  it("marks everything read and clears", () => {
    notify("Compile failed", { now: 1 });
    markAllNotificationsRead();
    expect(getNotifications()[0].read).toBe(true);
    clearNotifications();
    expect(getNotifications()).toEqual([]);
  });
});
