import { beforeEach, describe, expect, it } from "vitest";
import { loadSettings, settingsStorageKey } from "./settings";

beforeEach(() => window.localStorage.clear());

describe("built-in tools migration", () => {
  it("turns the former extension tools on once for older saved settings", () => {
    window.localStorage.setItem(
      settingsStorageKey,
      JSON.stringify({ tableGeneratorEnabled: false, tikzConverterEnabled: false }),
    );
    const migrated = loadSettings();
    expect(migrated.tableGeneratorEnabled).toBe(true);
    expect(migrated.tikzConverterEnabled).toBe(true);
    expect(migrated.notationManagerEnabled).toBe(true);
    expect(migrated.builtInToolsVersion).toBe(2);

    // After the migration the user's own choice is kept.
    window.localStorage.setItem(
      settingsStorageKey,
      JSON.stringify({ ...migrated, tableGeneratorEnabled: false }),
    );
    expect(loadSettings().tableGeneratorEnabled).toBe(false);
  });

  it("turns the citation checks on once and lets the paper decide the venue", () => {
    const save = (settings: object) =>
      window.localStorage.setItem(settingsStorageKey, JSON.stringify(settings));
    save({
      builtInToolsVersion: 1,
      tableGeneratorEnabled: false,
      citationAssistantEnabled: false,
      conferenceTemplate: "ieee",
    });
    const migrated = loadSettings();
    expect(migrated).toMatchObject({
      citationAssistantEnabled: true,
      detectBrokenLinks: true,
      conferenceTemplate: "auto",
      // An earlier choice about another tool stays.
      tableGeneratorEnabled: false,
    });

    save({ ...migrated, citationAssistantEnabled: false, conferenceTemplate: "ieee" });
    expect(loadSettings()).toMatchObject({
      citationAssistantEnabled: false,
      conferenceTemplate: "ieee",
    });
  });
});

describe("color theme migration", () => {
  it("keeps the look of the retired light-only themes", () => {
    window.localStorage.setItem(
      settingsStorageKey,
      JSON.stringify({ colorTheme: "studio", appearanceMode: "dark" }),
    );
    expect(loadSettings()).toMatchObject({
      colorTheme: "graphite",
      appearanceMode: "light",
    });

    window.localStorage.setItem(
      settingsStorageKey,
      JSON.stringify({ colorTheme: "paper" }),
    );
    expect(loadSettings()).toMatchObject({
      colorTheme: "forest",
      appearanceMode: "light",
    });

    window.localStorage.setItem(
      settingsStorageKey,
      JSON.stringify({ colorTheme: "sepia", appearanceMode: "dark" }),
    );
    expect(loadSettings()).toMatchObject({
      colorTheme: "sepia",
      appearanceMode: "dark",
    });
  });
});

describe("completion settings", () => {
  it("offers word completion and keeps intelligent completion off by default", () => {
    expect(loadSettings()).toMatchObject({
      wordCompletion: true,
      intelligentCompletion: false,
    });
  });

  it("keeps the user's choice and ignores invalid values", () => {
    window.localStorage.setItem(
      settingsStorageKey,
      JSON.stringify({ wordCompletion: false, intelligentCompletion: true }),
    );
    expect(loadSettings()).toMatchObject({
      wordCompletion: false,
      intelligentCompletion: true,
    });
    window.localStorage.setItem(
      settingsStorageKey,
      JSON.stringify({ wordCompletion: "no", intelligentCompletion: 1 }),
    );
    expect(loadSettings()).toMatchObject({
      wordCompletion: true,
      intelligentCompletion: false,
    });
  });
});

describe("PDF reading themes", () => {
  it("keeps original PDF colors by default and validates saved themes", () => {
    expect(loadSettings().pdfReadingTheme).toBe("original");
    for (const pdfReadingTheme of ["original", "sepia", "dark", "midnight", "system"]) {
      localStorage.setItem(settingsStorageKey, JSON.stringify({ pdfReadingTheme }));
      expect(loadSettings().pdfReadingTheme).toBe(pdfReadingTheme);
    }
    localStorage.setItem(
      settingsStorageKey,
      JSON.stringify({ pdfReadingTheme: "invalid" }),
    );
    expect(loadSettings().pdfReadingTheme).toBe("original");
  });
});
