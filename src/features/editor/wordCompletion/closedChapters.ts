// Text of project files that are not open, so completion knows the words of
// every chapter and not only of the open tabs.

export interface ChapterFile {
  path: string;
  relativePath: string;
}

/** Plenty for a thesis, and little enough to read in the background. */
const maxFiles = 80;
const maxChars = 3_000_000;

export class ClosedChapters {
  private listing: unknown = null;
  private texts = new Map<string, string>();

  constructor(private readonly read: (relativePath: string) => Promise<string>) {}

  /**
   * The texts read so far, except of `open` files. A new `listing` (another
   * project, or a file added or removed) is read in the background.
   */
  get(
    listing: unknown,
    files: () => ChapterFile[],
    open: ReadonlySet<string>,
  ): string[] {
    if (this.listing !== listing) {
      this.listing = listing;
      void this.load(listing, files().slice(0, maxFiles));
    }
    return [...this.texts].filter(([path]) => !open.has(path)).map(([, text]) => text);
  }

  private async load(listing: unknown, files: ChapterFile[]): Promise<void> {
    const texts = new Map<string, string>();
    let chars = 0;
    for (const file of files) {
      const text = await this.read(file.relativePath).catch(() => "");
      if (this.listing !== listing) return;
      chars += text.length;
      if (chars > maxChars) break;
      texts.set(file.path, text);
    }
    this.texts = texts;
  }
}
