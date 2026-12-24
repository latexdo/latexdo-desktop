import { describe, expect, it } from "vitest";
import { localPdfPath, researchDocumentId } from "./ResearchDocument";

describe("the identity of a reviewed PDF", () => {
  it("is the same every time the same file is opened, in any project", async () => {
    const first = await localPdfPath(new Uint8Array([37, 80, 68, 70]));
    const second = await localPdfPath(new Uint8Array([37, 80, 68, 70]));
    expect(first).toMatch(/^local-pdf:\/\/[0-9a-f]{64}$/);
    expect(second).toBe(first);
    expect(researchDocumentId("one", first)).toBe(researchDocumentId("two", second));
    expect(researchDocumentId(undefined, first)).toBe(researchDocumentId("one", first));
  });

  it("differs for another file", async () => {
    expect(await localPdfPath(new Uint8Array([1]))).not.toBe(
      await localPdfPath(new Uint8Array([2])),
    );
  });

  it("keeps project files separate per project", () => {
    expect(researchDocumentId("one", "/a.pdf")).toBe("pdf:one:/a.pdf");
    expect(researchDocumentId("two", "/a.pdf")).toBe("pdf:two:/a.pdf");
    expect(researchDocumentId(undefined, "/a.pdf")).toBe("pdf:local:/a.pdf");
  });
});
