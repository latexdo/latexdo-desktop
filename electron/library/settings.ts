/*
 * Preferences (plain JSON in the profile). Nothing here is secret: the
 * library asks no accounts and keeps no tokens.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { LibrarySettings } from "./types.js";

export const defaultSettings: LibrarySettings = {
  pdfMode: "link",
  findPdfOnAdd: true,
  contactEmail: "",
  citationKeyPattern: "authorYear",
};

export function sanitizeSettings(
  raw: unknown,
  base = defaultSettings,
): LibrarySettings {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const email =
    typeof value.contactEmail === "string" ? value.contactEmail.trim() : null;
  return {
    pdfMode:
      value.pdfMode === "store" || value.pdfMode === "link"
        ? value.pdfMode
        : base.pdfMode,
    findPdfOnAdd:
      typeof value.findPdfOnAdd === "boolean" ? value.findPdfOnAdd : base.findPdfOnAdd,
    contactEmail:
      email === null
        ? base.contactEmail
        : email === "" ||
            (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200)
          ? email
          : base.contactEmail,
    citationKeyPattern: (
      ["authorYear", "authorYearTitle", "authorTitleYear"] as const
    ).includes(value.citationKeyPattern as LibrarySettings["citationKeyPattern"])
      ? (value.citationKeyPattern as LibrarySettings["citationKeyPattern"])
      : base.citationKeyPattern,
  };
}

export class SettingsStore {
  private settings: LibrarySettings = defaultSettings;

  constructor(private readonly directory: string) {}

  private get settingsPath() {
    return path.join(this.directory, "settings.json");
  }

  async load(): Promise<void> {
    try {
      this.settings = sanitizeSettings(
        JSON.parse(await readFile(this.settingsPath, "utf8")),
      );
    } catch {
      this.settings = defaultSettings;
    }
  }

  get current(): LibrarySettings {
    return this.settings;
  }

  async save(raw: unknown): Promise<LibrarySettings> {
    this.settings = sanitizeSettings(raw, this.settings);
    await mkdir(this.directory, { recursive: true });
    const temporary = `${this.settingsPath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temporary, `${JSON.stringify(this.settings, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    await rename(temporary, this.settingsPath);
    return this.settings;
  }
}
