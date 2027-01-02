import { deflateRawSync } from "node:zlib";
import { expect, it, vi } from "vitest";
import { readFormFile, wordText } from "./formFile";
import { readForm } from "./reviewTemplate";

vi.mock("../../paperAgents/pdfText", () => ({
  readPdfText: async () => ({ pages: ["Strengths:", "Weaknesses:"] }),
}));

/** A Word document with one file in it. */
function word(xml: string): Uint8Array<ArrayBuffer> {
  const name = Buffer.from("word/document.xml");
  const packed = deflateRawSync(Buffer.from(xml));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(packed.length, 20);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(30 + name.length + packed.length, 16);
  return new Uint8Array(Buffer.concat([local, name, packed, central, name, end]));
}
const file = (content: BlobPart, name: string) => new File([content], name);

it("opens a form from Word, with its headings", async () => {
  const text = await readFormFile(
    file(
      word(
        `<w:document xmlns:w="w"><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Paper </w:t></w:r><w:r><w:t>strengths</w:t></w:r></w:p><w:p><w:r><w:t>What is good?</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Weaknesses</w:t></w:r></w:p></w:document>`,
      ),
      "form.docx",
    ),
  );
  expect(readForm(text).map(({ heading, guide }) => [heading, guide])).toEqual([
    ["Paper strengths", "What is good?"],
    ["Weaknesses", ""],
  ]);
});

it("opens a PDF and plain text, and says when it cannot", async () => {
  expect(await readFormFile(file("%PDF-1.7", "form.pdf"))).toBe(
    "Strengths:\nWeaknesses:",
  );
  expect(await readFormFile(file("Summary:", "form.txt"))).toBe("Summary:");
  await expect(readFormFile(file(" ", "empty.txt"))).rejects.toThrow(/no text/);
  await expect(readFormFile(file("\0\x01", "old.doc"))).rejects.toThrow(
    /Word \(.docx\)/,
  );
  await expect(readFormFile(file("PK\x03\x04", "x.zip"))).rejects.toThrow(/not a Word/);
});

it("reads only the text of a Word document", () => {
  const p = (inside: string) => `<w:p w:rsidR="1">${inside}</w:p>`;
  const t = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;
  expect(
    wordText(
      p(t("R&amp;D &amp;lt; &#233;&#xE9; &#9999999;") + "<w:r><w:tab/><w:t/></w:r>") +
        "<w:p/>" +
        p(
          t("Around ") + `<w:txbxContent>${p(t("In a box"))}</w:txbxContent>` + t("it"),
        ) +
        p(`<w:pPr><w:pStyle w:val='Titre2'/></w:pPr>${t("Forces")}`) +
        p(`<w:pPr><w:pStyle w:val="Normal"/></w:pPr>${t("&lt;img src=x&gt;")}`),
    ),
  ).toBe("R&D &lt; éé &#9999999;\n\nAround it\nIn a box\n## Forces\n<img src=x>");
});
