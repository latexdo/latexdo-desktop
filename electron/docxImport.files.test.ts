// @vitest-environment node
// Word files as Word really writes them, read by the built-in importer.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importDocxIntoProject } from "./docxImport.js";

const processMock = vi.hoisted(() => ({
  execFile: (...args: unknown[]) =>
    (args.at(-1) as (error: Error) => void)(new Error("no pandoc")),
}));
vi.mock("node:child_process", () => processMock);
vi.mock("child_process", () => processMock);

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "latexdo-word-"));
});
afterEach(() => rm(directory, { recursive: true, force: true }));

// Small standards-compliant ZIP fixture writer: tests exercise the real DOCX reader.
function zip(entries: Record<string, string | Buffer>, compressed = false): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, value] of Object.entries(entries)) {
    const original = Buffer.from(value);
    const data = compressed ? deflateRawSync(original) : original;
    let crc = 0xffffffff;
    for (const byte of original) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(compressed ? 8 : 0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(original.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(compressed ? 8 : 0, 10);
    record.writeUInt32LE(crc, 16);
    record.writeUInt32LE(data.length, 20);
    record.writeUInt32LE(original.length, 24);
    record.writeUInt16LE(nameBytes.length, 28);
    record.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    central.push(record, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(Buffer.concat(central).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...central, end]);
}

const p = (content: string, properties = "") =>
  `<w:p><w:pPr>${properties}</w:pPr>${content}</w:p>`;
const r = (content: string, properties = "") =>
  `<w:r><w:rPr>${properties}</w:rPr><w:t>${content}</w:t></w:r>`;
const table = (...cells: string[]) =>
  `<w:tbl><w:tr>${cells.map((cell) => `<w:tc>${p(r(cell))}</w:tc>`).join("")}</w:tr></w:tbl>`;
const item = (content: string, level: number, list: number) =>
  p(
    r(content),
    `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${list}"/></w:numPr>`,
  );

async function convert(
  body: string,
  extra: Record<string, string> = {},
  change?: (file: Buffer) => void,
  compressed = false,
) {
  const source = path.join(directory, "paper.docx");
  const file = zip(
    {
      "word/document.xml": `<w:document><w:body>${body}</w:body></w:document>`,
      ...extra,
    },
    compressed,
  );
  change?.(file);
  await writeFile(source, file);
  const result = await importDocxIntoProject(directory, source);
  const latex = await readFile(path.join(directory, result.relativePath), "utf8");
  return { ...result, latex, body: latex.split("\\maketitle")[1]! };
}

it.each([
  ["compressed, as Word saves it", true],
  ["stored without compression", false],
])("reads a file %s", async (_name, compressed) => {
  const { body } = await convert(
    p(r("Première phrase. ".repeat(200))) + table("Left", "Right"),
    {},
    undefined,
    compressed,
  );
  expect(body.split("Première phrase.")).toHaveLength(201);
  expect(body).toContain("Left & Right");
});

describe("text around empty paragraphs and marks", () => {
  it.each([
    ["an empty paragraph", "<w:p/>"],
    ["an empty paragraph with an id", '<w:p w14:paraId="1A" w:rsidR="00"/>'],
    ["a spelling mark", '<w:proofErr w:type="spellStart"/>'],
    ["a permission mark", '<w:permStart w:id="1" w:edGrp="everyone"/>'],
  ])("keeps a table that follows %s", async (_name, before) => {
    const { body } = await convert(before + table("Left", "Right") + p(r("After")));
    expect(body).toContain("\\begin{tabular}{ll}");
    expect(body).toContain("Left & Right");
    expect(body.indexOf("After")).toBeGreaterThan(body.indexOf("\\end{tabular}"));
  });

  it("keeps the heading that follows an empty paragraph a heading", async () => {
    const { body } = await convert(
      p(r("Before")) + "<w:p/>" + p(r("Method"), '<w:pStyle w:val="Heading1"/>'),
    );
    expect(body).toContain("\\section{Method}");
  });

  it("keeps what comes before a damaged end", async () => {
    expect((await convert(p(r("Kept")) + "<w:p><w:r>")).body).toContain("Kept");
    expect((await convert(p(r("Kept")) + "<w:tbl><w:tr>")).body).toContain("Kept");
  });

  it("keeps a table inside a table's cell from ending the outer one", async () => {
    const outer = `<w:tbl><w:tr><w:tc>${table("Inner")}</w:tc></w:tr></w:tbl>`;
    const { body } = await convert(outer + p(r("After")));
    expect(body.indexOf("After")).toBeGreaterThan(body.indexOf("Inner"));
    expect(body.match(/After/g)).toHaveLength(1);
  });

  it("ignores an empty table", async () => {
    expect((await convert("<w:tbl></w:tbl>" + p(r("Text")))).body).not.toContain(
      "tabular",
    );
  });
});

describe("formatting", () => {
  it.each([
    ['<w:u w:val="none"/>', "\\underline"],
    ['<w:highlight w:val="none"/>', "\\hl"],
    ['<w:b w:val="0"/>', "\\textbf"],
    ['<w:i w:val="false"/>', "\\emph"],
  ])("%s means the text is plain", async (property, command) => {
    const { body } = await convert(p(r("Plain", property)));
    expect(body).toContain("Plain");
    expect(body).not.toContain(command);
  });

  it("nests and switches lists", async () => {
    const abstract = (id: number, format: string) =>
      `<w:abstractNum w:abstractNumId="${id}"><w:lvl w:ilvl="0"><w:numFmt w:val="${format}"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="${format}"/></w:lvl></w:abstractNum>`;
    const numbering =
      abstract(1, "bullet") +
      abstract(2, "decimal") +
      "<w:abstractNum></w:abstractNum>" +
      [1, 2]
        .map((id) => `<w:num w:numId="${id}"><w:abstractNumId w:val="${id}"/></w:num>`)
        .join("");
    const { body } = await convert(
      item("a", 0, 1) +
        item("b", 1, 1) +
        item("c", 0, 1) +
        item("one", 0, 2) +
        p(r("End")),
      { "word/numbering.xml": numbering },
    );
    expect(body.replace(/\s+/g, " ")).toContain(
      "\\begin{itemize} \\item a \\begin{itemize} \\item b \\end{itemize} \\item c \\end{itemize} \\begin{enumerate} \\item one \\end{enumerate} End",
    );
  });

  it("reads a heading level from the style's name in any language's id", async () => {
    const { body } = await convert(
      p(r("Résultats"), '<w:pStyle w:val="Titre2"/>') +
        [4, 5]
          .map((n) => p(r(`Deep ${n}`), `<w:pStyle w:val="Heading${n}"/>`))
          .join(""),
      {
        "word/styles.xml":
          '<w:style w:styleId="Titre2"><w:name w:val="heading 2"/></w:style><w:style><w:name w:val="x"/></w:style>',
      },
    );
    expect(body).toContain("\\subsection{Résultats}");
    expect(body).toContain("\\paragraph{Deep 4}");
    expect(body).toContain("\\subparagraph{Deep 5}");
  });
});

describe("links, pictures and equations", () => {
  const relations =
    '<Relationship Id="web" Target="https://latexdo.org" TargetMode="External"/>' +
    '<Relationship Id="inside" Target="#top"/><Relationship Id="gone" Target="media/a.png"/><Relationship/>';

  it("links to the web only, and says what it left out", async () => {
    const link = (id: string) =>
      `<w:hyperlink r:id="${id}">${r(`to ${id}`)}</w:hyperlink>`;
    const picture = (id: string) =>
      `<w:r><w:drawing><a:blip r:embed="${id}"/></w:drawing></w:r>`;
    const { body, warnings } = await convert(
      p(link("web") + link("inside") + picture("gone") + picture("unknown")) +
        p("<m:oMath></m:oMath>") +
        p("<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>"),
      { "word/_rels/document.xml.rels": relations },
    );
    expect(body).toContain("\\href{https://latexdo.org}{to web}");
    expect(body).toContain("to inside");
    expect(body).not.toContain("#top");
    expect(body).toContain("$x$");
    expect(warnings.join("\n")).toContain(
      "Skipped missing DOCX media: word/media/a.png",
    );
    expect(warnings.join("\n")).toContain("equation that could not be read");
  });
});

describe("a damaged file", () => {
  const central = (file: Buffer) => file.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  const end = (file: Buffer) => file.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  it.each<[string, (file: Buffer) => void, RegExp]>([
    [
      "list of files",
      (file) => void file.writeUInt32LE(0, central(file)),
      /central directory/,
    ],
    [
      "size of the list",
      (file) => void file.writeUInt32LE(1e9, end(file) + 12),
      /too large or malformed/,
    ],
    [
      "start of a file",
      (file) => void file.writeUInt32LE(0, 0),
      /local header is invalid/,
    ],
    [
      "compression",
      (file) => void file.writeUInt16LE(99, central(file) + 10),
      /unsupported compression/,
    ],
    [
      "huge file",
      (file) => void file.writeUInt32LE(0xfffffff0, central(file) + 24),
      /too large/,
    ],
  ])("explains what is wrong: %s", async (_name, change, message) => {
    await expect(convert(p(r("x")), {}, change)).rejects.toThrow(message);
  });
});

it("gives a second import of the same file a new name", async () => {
  const first = await convert(p(r("One")));
  const second = await convert(p(r("Two")));
  expect([first.relativePath, second.relativePath]).toEqual([
    "paper.tex",
    "paper-2.tex",
  ]);
  expect(await readFile(path.join(directory, "paper.tex"), "utf8")).toContain("One");
});
