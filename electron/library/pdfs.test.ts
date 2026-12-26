// @vitest-environment node
// PDFs from the computer: import, online check, details written into the file.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Http } from "./http.js";
import { Library } from "./library.js";
import { withPdfInfo } from "./pdfInfo.js";
import { LibraryStore } from "./store.js";

/** A one-page PDF, with a table or a stream of cross-references. */
function pdf(kind: "table" | "stream" = "table", extra = "", trailer = ""): Buffer {
  let text = "%PDF-1.5\n";
  const offsets: number[] = [];
  const object = (body: string) => {
    offsets.push(text.length);
    text += `${offsets.length} 0 obj\n${body}\nendobj\n`;
  };
  object("<< /Type /Catalog /Pages 2 0 R >>");
  object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] ${extra} >>`);
  const start = text.length;
  if (kind === "table") {
    text += `xref\n0 4\n0000000000 65535 f\r\n${offsets
      .map((offset) => `${String(offset).padStart(10, "0")} 00000 n\r\n`)
      .join("")}trailer\n<< /Size 4 /Root 1 0 R ${trailer} >>\n`;
    return Buffer.from(`${text}startxref\n${start}\n%%EOF\n`, "latin1");
  }
  const rows = Buffer.alloc(5 * 4);
  [0, ...offsets, start].forEach((offset, index) => {
    rows.writeUInt8(index ? 1 : 0, index * 4);
    rows.writeUInt16BE(offset, index * 4 + 1);
  });
  return Buffer.concat([
    Buffer.from(
      `${text}4 0 obj\n<< /Type /XRef /Size 5 /W [1 2 1] /Root 1 0 R /ID [<AA> <BB>] /Length 20 ${trailer} >>\nstream\n`,
      "latin1",
    ),
    rows,
    Buffer.from(`\nendstream\nendobj\nstartxref\n${start}\n%%EOF`, "latin1"),
  ]);
}
const infoOf = async (file: Buffer) => {
  const document = await getDocument({ data: new Uint8Array(file) }).promise;
  try {
    expect(document.numPages).toBe(1);
    return (await document.getMetadata()).info as Record<string, unknown>;
  } finally {
    await document.destroy();
  }
};
const details = {
  title: "Graphs (and \\ trees)",
  author: "Zoë Doe",
  subject: "",
  keywords: "",
};

describe("details written into a PDF", () => {
  it.each(["table", "stream"] as const)(
    "are read back, and the original is untouched (%s)",
    async (kind) => {
      const original = pdf(kind);
      const once = withPdfInfo(original, details);
      expect(once.subarray(0, original.length).equals(original)).toBe(true);
      expect(await infoOf(once)).toMatchObject({
        Title: "Graphs (and \\ trees)",
        Author: "Zoë Doe",
      });
      // Again, over what was written before.
      const twice = withPdfInfo(once, { ...details, title: "Changed" });
      expect(await infoOf(twice)).toMatchObject({ Title: "Changed" });
    },
  );

  it("are refused where they could do harm", () => {
    expect(() => withPdfInfo(Buffer.from("hello"), details)).toThrow("not a PDF");
    expect(() =>
      withPdfInfo(pdf("table", "/Sig << /ByteRange [0 1 2 3] >>"), details),
    ).toThrow("signed");
    expect(() => withPdfInfo(pdf("table", "", "/Encrypt 9 0 R"), details)).toThrow(
      "protected",
    );
    expect(() => withPdfInfo(pdf().subarray(0, 200), details)).toThrow("damaged");
    expect(() =>
      withPdfInfo(Buffer.from("%PDF-1.4\nxx\nstartxref\n9\n%%EOF"), details),
    ).toThrow("damaged");
  });
});

let directory: string;
let store: LibraryStore;
let library: Library;
let answers: Record<string, unknown>;
let calls: string[];

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "library-pdfs-"));
  store = new LibraryStore({ directory: path.join(directory, "library") });
  await store.load();
  answers = {};
  calls = [];
  library = new Library({
    store,
    arxivPause: 0,
    settings: () => ({
      pdfMode: "link",
      findPdfOnAdd: false,
      contactEmail: "",
      citationKeyPattern: "authorYear",
    }),
    http: new Http({
      userAgent: "test",
      fetch: (async (input: string | URL) => {
        const url = decodeURIComponent(String(input)).replace(/\+/g, " ");
        calls.push(url);
        const answer = Object.entries(answers).find(([start]) => url.startsWith(start));
        if (!answer) return new Response("", { status: 404 });
        if (answer[1] === "offline") throw new TypeError("fetch failed");
        if (answer[1] === "busy") return new Response("", { status: 429 });
        if (answer[1] === "broken") return new Response("", { status: 500 });
        return typeof answer[1] === "string"
          ? new Response(answer[1])
          : Response.json(answer[1]);
      }) as typeof fetch,
    }),
  });
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const file = async (name: string, content: Buffer | string = pdf()) => {
  const target = path.join(directory, name);
  await writeFile(target, content);
  return target;
};
const record = (DOI: string, title: string) => ({
  DOI,
  type: "journal-article",
  title: [title],
  author: [{ family: "Doe", given: "Ada" }],
  "container-title": ["Journal of Graphs"],
  issued: { "date-parts": [[2020]] },
});

describe("PDFs from the computer", () => {
  it("are readable when their name is very long, in any alphabet", async () => {
    const names = [`${"A very long title ".repeat(12)}.pdf`, `${"图".repeat(80)}.pdf`];
    for (const [index, name] of names.entries()) {
      const source = await file(name, pdf("table", `/N ${index}`));
      const [added] = await library.importPdfs([source], null);
      expect(added.status).toBe("added");
      const read = await library.readPdf(added.itemId!, added.attachmentId!);
      expect(read.equals(await readFile(source))).toBe(true);
      const stored = store.filePath(added.itemId!, added.attachmentId!)!;
      expect(Buffer.byteLength(path.basename(stored))).toBeLessThanOrEqual(200);
      await library.writePdfInfo(added.itemId!, added.attachmentId!);
    }
  });

  it("leave no empty item behind when the copy fails", async () => {
    const source = await file("paper.pdf");
    // A file where the storage folder belongs: nothing can be copied there.
    await mkdir(path.dirname(store.storagePath), { recursive: true });
    await writeFile(store.storagePath, "");
    const [failed] = await library.importPdfs([source], null);
    expect(failed.status).toBe("failed");
    expect(store.snapshot().items).toEqual([]);
  });

  it("become items with a copy, once each, in the library asked for", async () => {
    const work = await store.createLibrary("Work");
    const thesis = await store.createCollection("Thesis", null, work.id);
    const paths = [
      await file("My_first paper.PDF"),
      await file("again.pdf"),
      await file("fake.pdf", "<html>"),
      path.join(directory, "missing.pdf"),
    ];
    const results = await library.importPdfs(paths.slice(0, 1), null, work.id);
    expect(results).toMatchObject([{ file: "My_first paper.PDF", status: "added" }]);
    const [{ itemId, attachmentId }] = results;
    expect(store.get(itemId!)).toMatchObject({
      title: "My first paper",
      libraryId: work.id,
      collections: [],
      attachments: [{ id: attachmentId, kind: "stored" }],
    });
    expect(await library.importPdfs(paths.slice(1), thesis.id)).toEqual([
      { file: "again.pdf", status: "duplicate", itemId },
      { file: "fake.pdf", status: "failed", error: "It is not a PDF." },
      {
        file: "missing.pdf",
        status: "failed",
        error: expect.stringContaining("ENOENT"),
      },
    ]);
    expect(store.get(itemId!)!.collections).toEqual([thesis.id]);
    expect(store.snapshot().items).toHaveLength(1);
    // The person's own file is only copied.
    expect((await readFile(paths[0])).equals(pdf())).toBe(true);
    expect((await library.readPdf(itemId!, attachmentId!)).equals(pdf())).toBe(true);
  });

  it("carry the item's details when asked, in the library's copy only", async () => {
    const mine = await file("a.pdf");
    const [{ itemId, attachmentId }] = await library.importPdfs([mine], null);
    await store.update(itemId!, {
      title: "Graphs",
      doi: "10.1234/x",
      date: "2020",
      tags: ["trees"],
      creators: [{ role: "author", family: "Doe", given: "Ada" }],
    });
    await library.writePdfInfo(itemId!, attachmentId!);
    expect(await infoOf(await library.readPdf(itemId!, attachmentId!))).toMatchObject({
      Title: "Graphs",
      Author: "Ada Doe",
      Subject: "2020, doi:10.1234/x",
      Keywords: "trees",
    });
    expect((await readFile(mine)).equals(pdf())).toBe(true);
    const linked = await store.addFile(itemId!, mine, "file");
    await expect(library.writePdfInfo(itemId!, linked.id)).rejects.toThrow(
      "Only a PDF",
    );
    await rm(mine);
    await expect(library.readPdf(itemId!, linked.id)).rejects.toThrow("missing");
    await store.addLink(itemId!, { url: "https://example.org/a.pdf", source: "url" });
    await expect(
      library.readPdf(itemId!, store.get(itemId!)!.attachments[2].id),
    ).rejects.toThrow("cannot be read");
  });
});

describe("looking a PDF up online", () => {
  const title = "Learning graphs from very small trees";
  const search = "https://api.crossref.org/works?query.bibliographic";
  const match = async (facts: { titles: string[]; text: string }, name = "scan 1") => {
    const item = await store.add({ title: name });
    return library.matchOnline(item.id, facts);
  };

  it("takes the DOI on the page only when it is this paper's", async () => {
    answers = {
      "https://api.crossref.org/works/10.1/cited": {
        message: record("10.1/cited", "A cited paper about something"),
      },
      "https://api.crossref.org/works/10.1/own": { message: record("10.1/own", title) },
    };
    const text = `Learning graphs from\nvery small trees\nAda Doe\n10.1/cited 10.1/own`;
    // Those are not valid DOIs (four digits), so none is asked for.
    expect(await match({ titles: [], text })).toBeNull();
    answers = {
      "https://api.crossref.org/works/10.1234/cited": {
        message: record("10.1234/cited", "A cited paper about something"),
      },
      "https://api.crossref.org/works/10.1234/own": {
        message: record("10.1234/own", title),
      },
    };
    const found = await match({
      titles: [],
      text: text.replaceAll("10.1/", "10.1234/"),
    });
    expect(found).toMatchObject({
      service: "Crossref",
      duplicateId: null,
      details: {
        title,
        doi: "10.1234/own",
        date: "2020",
        containerTitle: "Journal of Graphs",
        creators: [{ family: "Doe", given: "Ada" }],
      },
    });
    expect(found!.details).not.toHaveProperty("citationKey");
    // Proposed only: nothing was saved.
    expect(store.snapshot().items.every((item) => !item.doi)).toBe(true);
  });

  it("searches by title, in Crossref and then arXiv, sending only the title", async () => {
    answers = {
      [search]: {
        message: {
          items: [
            record("10.1234/a", "Learning graphs"),
            record("10.1234/b", title.toUpperCase()),
          ],
        },
      },
    };
    const secret = "Unpublished words of the paper";
    expect(await match({ titles: [title], text: secret })).toMatchObject({
      details: { doi: "10.1234/b" },
    });
    expect(calls.join()).not.toContain("Unpublished");
    answers = {
      [search]: { message: { items: [] } },
      "https://export.arxiv.org/api/query": `<feed><entry><id>http://arxiv.org/abs/2401.00001v1</id><title>${title}</title><published>2024-01-02T00:00:00Z</published><author><name>Ada Doe</name></author></entry></feed>`,
    };
    expect(await match({ titles: [title], text: "" })).toMatchObject({
      service: "arXiv",
      details: { arxiv: "2401.00001" },
    });
    answers = {
      [search]: { message: { items: [record("10.1234/a", "Another one entirely")] } },
    };
    expect(await match({ titles: [title], text: "" })).toBeNull();
    // A title too short to tell papers apart is not searched for.
    calls = [];
    expect(await match({ titles: ["Trees"], text: "" }, "x")).toBeNull();
    expect(calls).toEqual([]);
  });

  it("uses the item's own identifier, and says when it is here already", async () => {
    answers = {
      "https://api.crossref.org/works/10.1234/own": {
        message: record("10.1234/own", title),
      },
    };
    const first = await store.add({ title, doi: "10.1234/own" });
    expect(await library.matchOnline(first.id, { titles: [], text: "" })).toMatchObject(
      {
        duplicateId: null,
      },
    );
    expect(await match({ titles: [], text: `${title} 10.1234/own` })).toMatchObject({
      duplicateId: first.id,
    });
    await expect(
      library.matchOnline("GONE2222", { titles: [], text: "" }),
    ).rejects.toThrow("no longer");
  });

  it("does not call a paper unknown when nobody could be asked", async () => {
    answers = { "https://": "offline" };
    await expect(match({ titles: [title], text: "" })).rejects.toThrow();
    // Refused for asking too often, or out of order: nobody looked either.
    for (const answer of ["busy", "broken"]) {
      answers = { "https://": answer };
      await expect(match({ titles: [title], text: "" })).rejects.toThrow("HTTP");
    }
  });
});
