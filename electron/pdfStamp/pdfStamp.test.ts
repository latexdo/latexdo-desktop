import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stampSize } from "./art.js";
import { drawLogo } from "./logo.js";
import { findSpot, measureFirstPage, type Box } from "./freeSpace.js";
import { PdfFile, readArray, readDict } from "./pdfFile.js";
import { addStamp, stampPdfFile, stampUrl } from "./pdfStamp.js";

/** A page of text, as old and as new TeX programs write it. */
function makePdf({
  packed = false,
  text = "BT /F1 10 Tf 72 700 Td (Hello) Tj ET",
  page = "",
  trailer = "",
} = {}): Buffer {
  const bodies = [
    "<</Type /Catalog /Pages 2 0 R>>",
    "<</Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 612 792]>>",
    `<</Type /Page /Parent 2 0 R /Contents 4 0 R /Resources <</Font <</F1 5 0 R>>>>${page}>>`,
    `<</Length ${text.length}>>\nstream\n${text}\nendstream`,
    "<</Type /Font /Subtype /Type1 /BaseFont /Helvetica>>",
  ];
  let out = "%PDF-1.5\n";
  const at: number[] = [];
  const add = (id: number, body: string) => {
    at[id] = out.length;
    out += `${id} 0 obj\n${body}\nendobj\n`;
  };
  if (!packed) {
    bodies.forEach((body, index) => add(index + 1, body));
    const start = out.length;
    out += `xref\n0 6\n0000000000 65535 f \n${at
      .slice(1)
      .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
      .join(
        "",
      )}trailer\n<</Size 6 /Root 1 0 R${trailer}>>\nstartxref\n${start}\n%%EOF\n`;
    return Buffer.from(out, "latin1");
  }
  add(4, bodies[3]!);
  const inside = [1, 2, 3, 5];
  let head = "";
  let body = "";
  for (const id of inside) {
    head += `${id} ${body.length} `;
    body += `${bodies[id - 1]} `;
  }
  const pack = deflateSync(head + body).toString("latin1");
  add(
    6,
    `<</Type /ObjStm /N 4 /First ${head.length} /Filter /FlateDecode /Length ${pack.length}>>\nstream\n${pack}\nendstream`,
  );
  at[7] = out.length;
  const rows = [0, 1, 2, 3, 4, 5, 6, 7].map((id) => {
    const index = inside.indexOf(id);
    if (!id) return [0, 0, 0, 0];
    return index >= 0 ? [2, 0, 6, index] : [1, at[id]! >> 8, at[id]! & 255, 0];
  });
  // With the "up" filter, as TeX does.
  const filtered = rows.flatMap((row, index) => [
    2,
    ...row.map((value, column) => (value - (rows[index - 1]?.[column] ?? 0)) & 255),
  ]);
  const table = deflateSync(Buffer.from(filtered)).toString("latin1");
  add(
    7,
    `<</Type /XRef /Size 8 /W [1 2 1] /Root 1 0 R${trailer} /Filter /FlateDecode /DecodeParms <</Predictor 12 /Columns 4>> /Length ${table.length}>>\nstream\n${table}\nendstream`,
  );
  return Buffer.from(`${out}startxref\n${at[7]}\n%%EOF\n`, "latin1");
}

describe.each([
  ["an old PDF", false],
  ["a packed PDF", true],
])("the stamp on %s", (_, packed) => {
  it("goes after the PDF, which stays as it was", async () => {
    const pdf = makePdf({ packed });
    const stamped = addStamp(pdf, { x: 300, y: 24, size: 1 });
    expect(stamped.subarray(0, pdf.length).equals(pdf)).toBe(true);
    const before = (await measureFirstPage(pdf))!;
    const after = (await measureFirstPage(stamped))!;
    expect(after.page).toEqual(before.page);
    expect(after.used[0]).toEqual(before.used[0]);
    const link = readDict(
      new PdfFile(stamped).resolve(
        readArray(new PdfFile(stamped).firstPage().dict.get("Annots")!)[0],
      ),
    );
    expect(link.get("A")).toContain(stampUrl);
    expect(readArray(link.get("Rect")!).map(Number)).toEqual([
      300,
      24,
      Number((300 + stampSize.width).toFixed(2)),
      24 + stampSize.height,
    ]);
    // Drawn where it can be clicked, and nowhere else.
    const drawn = after.used.slice(before.used.length);
    for (const [left, bottom, right, top] of drawn) {
      expect(left).toBeGreaterThanOrEqual(299.4);
      expect(bottom).toBeGreaterThanOrEqual(23.4);
      expect(right).toBeLessThanOrEqual(300.6 + stampSize.width);
      expect(top).toBeLessThanOrEqual(24.6 + stampSize.height);
    }
  });

  it("is put on once", () => {
    const once = addStamp(makePdf({ packed }), { x: 300, y: 24, size: 1 });
    expect(addStamp(once, { x: 10, y: 10, size: 1 }).equals(once)).toBe(true);
  });

  it("keeps the links the page has", () => {
    const own = " /Annots [<</Type /Annot /Subtype /Link /Rect [1 2 3 4]>>]";
    const stamped = addStamp(makePdf({ packed, page: own }), {
      x: 300,
      y: 24,
      size: 1,
    });
    const { dict } = new PdfFile(stamped).firstPage();
    expect(readArray(dict.get("Annots")!)).toHaveLength(2);
  });
});

describe("what is on the page", () => {
  it("leaves out what is clipped away", async () => {
    const text =
      "q 100 100 50 40 re W n 0 0 600 700 re f Q q 10 10 5 5 re W n 300 300 9 9 re f Q";
    const { used } = (await measureFirstPage(makePdf({ text })))!;
    expect(used).toEqual([[100, 100, 150, 140]]);
  });
});

describe("its place", () => {
  const page: Box = [0, 0, 612, 792];
  const body: Box = [72, 100, 540, 720];
  const width = stampSize.width;

  it("is under the text, in line with its right edge", () => {
    expect(findSpot({ page, used: [body] })).toEqual({
      x: 540 - width,
      y: 24,
      size: 1,
    });
  });

  it("moves aside for a page number, a notice and an arXiv mark", () => {
    const right: Box = [500, 20, 540, 32];
    expect(findSpot({ page, used: [body, right] })!.x).toBe(72);
    const left: Box = [72, 18, 200, 40];
    expect(findSpot({ page, used: [body, right, left] })!.x).toBe((612 - width) / 2);
    const line: Box = [72, 10, 540, 45];
    expect(findSpot({ page, used: [body, line] })!.y).toBeGreaterThan(720);
    const arxiv: Box = [12, 200, 30, 600];
    expect(findSpot({ page, used: [body, arxiv] })!.x).toBe(540 - width);
  });

  it("is not on a full page, and is small on slides", () => {
    const full = Array.from(
      { length: 78 },
      (_, row): Box => [10, row * 10, 602, row * 10 + 9],
    );
    expect(findSpot({ page, used: full })).toBeNull();
    expect(findSpot({ page: [0, 0, 363, 272], used: [] })!.size).toBeCloseTo(0.65, 1);
  });

  it("does not take a coloured page for content", () => {
    expect(findSpot({ page, used: [page, body] })).not.toBeNull();
  });
});

describe("the file", () => {
  let folder = "";
  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "latexdo-stamp-"));
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));
  const put = async (content: Buffer) => {
    const file = path.join(folder, "paper.pdf");
    await writeFile(file, content);
    return file;
  };

  it("is stamped in place", async () => {
    const file = await put(makePdf({ packed: true }));
    expect(await stampPdfFile(file)).toBe("stamped");
    expect((await readFile(file)).toString("latin1")).toContain(stampUrl);
    expect(await readdir(folder)).toEqual(["paper.pdf"]);
  });

  it.each([
    ["no PDF", Buffer.from("nothing")],
    ["a cut-off PDF", makePdf().subarray(0, 300)],
    ["a turned page", makePdf({ page: " /Rotate 90" })],
  ])("stays as it is when it is %s", async (_, content) => {
    const file = await put(content);
    expect(await stampPdfFile(file)).toBe("not-possible");
    expect((await readFile(file)).equals(content)).toBe(true);
    expect(await readdir(folder)).toEqual(["paper.pdf"]);
  });

  it("refuses a locked PDF", () => {
    expect(() => new PdfFile(makePdf({ trailer: " /Encrypt 9 0 R" }))).toThrow(
      "locked",
    );
  });
});

describe("its logo", () => {
  it("has the shapes and the colours of the logo file", async () => {
    const svg = await readFile(
      path.join(import.meta.dirname, "../../build/icon.svg"),
      "utf8",
    );
    const drawn = drawLogo(0, 0, 9);
    // When the logo changes, this says that the stamp has to follow.
    expect(svg.match(/(?:fill|stroke|stop-color)="#[0-9A-F]{6}"/g)).toHaveLength(13);
    for (const [, colour] of svg.matchAll(/(?:fill|stroke)="#([0-9A-F]{6})"/g)) {
      if (colour === "244788") continue; // Mixed into the blue behind it.
      const parts = [0, 2, 4].map((at) =>
        String(Number((parseInt(colour!.slice(at, at + 2), 16) / 255).toFixed(3))),
      );
      expect(drawn).toMatch(new RegExp(`${parts.join(" ")} (?:rg|RG)`));
    }
    expect((drawn.match(/\bq\b/g) ?? []).length).toBe(
      (drawn.match(/\bQ\b/g) ?? []).length,
    );
  });
});
