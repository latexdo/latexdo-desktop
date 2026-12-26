import { afterEach, describe, expect, it, vi } from "vitest";
import type { PdfAnnotation } from "../domain/PdfAnnotation";
import type { ResearchDocument } from "../domain/ResearchDocument";
import {
  buildPdfReviewText,
  downloadTextFile,
  pdfReviewFileName,
} from "./ResearchReviewExport";

function doc(overrides: Partial<ResearchDocument> = {}): ResearchDocument {
  return {
    id: "pdf:local:1",
    name: "paper.pdf",
    source: { type: "project-file", fileId: "1", relativePath: "refs/paper.pdf" },
    metadata: {},
    processing: { status: "indexed" },
    permissions: { canAnnotate: true, canExport: true },
    ...overrides,
  };
}

function annotation(overrides: Partial<PdfAnnotation>): PdfAnnotation {
  return {
    id: "a",
    documentId: "pdf:local:1",
    userId: "u",
    type: "highlight",
    pageNumber: 1,
    anchor: { quote: { exact: "quoted" } } as PdfAnnotation["anchor"],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

afterEach(() => vi.useRealTimers());

describe("pdfReviewFileName", () => {
  it("prefers the title and sanitises it", () => {
    expect(pdfReviewFileName(doc({ metadata: { title: "Deep: Nets!" } }))).toBe(
      "Deep-Nets-review.txt",
    );
    expect(pdfReviewFileName(doc())).toBe("paper-review.txt");
    expect(pdfReviewFileName(doc({ name: "???.pdf" }))).toBe("paper-review.txt");
  });
});

describe("buildPdfReviewText", () => {
  it("says when there is nothing yet", () => {
    expect(buildPdfReviewText(doc(), [])).toBe(
      'Review of "paper.pdf"\n\nNo notes yet.\n',
    );
  });

  it("says exactly where each comment belongs, in the order of the paper", () => {
    const at = (exact: string, x: number, y: number) =>
      ({
        quote: { exact },
        geometry: [{ x, y, width: 0.3, height: 0.01 }],
      }) as PdfAnnotation["anchor"];
    const text = buildPdfReviewText(
      doc({ metadata: { title: "T" } }),
      [
        annotation({
          id: "late",
          pageNumber: 2,
          comment: " Why?\nHow? ",
          anchor: at("b", 0.6, 0.1),
        }),
        annotation({
          id: "left",
          pageNumber: 2,
          comment: "Unclear",
          anchor: at("a", 0.1, 0.8),
        }),
        annotation({ id: "mark", pageNumber: 1, anchor: at("first", 0.1, 0.1) }),
      ],
      {
        left: { page: 2, where: "left column, line 40", section: "3 Method" },
        late: { page: 2, where: "right column, line 5", section: "" },
      },
    );
    expect(text).toBe(`Review of "T"

1. Page 1
   Text: "first"
   (highlighted)

2. Page 2, left column, line 40
   Section: 3 Method
   Text: "a"
   Comment: Unclear

3. Page 2, right column, line 5
   Text: "b"
   Comment: Why?
   How?
`);
  });
});

describe("downloadTextFile", () => {
  it("clicks a temporary link and revokes the object URL", () => {
    vi.useFakeTimers();
    const create = vi.fn(() => "blob:x");
    const revoke = vi.fn();
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
    const clicks: HTMLAnchorElement[] = [];
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        clicks.push(this);
      });
    try {
      downloadTextFile("r.txt", "hello");
      expect(create).toHaveBeenCalledWith(expect.any(Blob));
      expect(clicks).toHaveLength(1);
      expect(clicks[0].download).toBe("r.txt");
      expect(clicks[0].rel).toBe("noopener");
      expect(clicks[0].isConnected).toBe(false);
      expect(revoke).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(revoke).toHaveBeenCalledWith("blob:x");
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = original.create;
      URL.revokeObjectURL = original.revoke;
    }
  });
});
