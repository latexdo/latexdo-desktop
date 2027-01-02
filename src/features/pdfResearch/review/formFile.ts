/* A review form from a file: plain text, a PDF, or a Word document. */
import { readPdfText } from "../../paperAgents/pdfText";

export const formFileTypes =
  ".txt,.md,.pdf,.docx,text/plain,text/markdown,application/pdf";

/** One file out of a zip, which is what a Word document is. */
async function fromZip(data: Uint8Array, wanted: string): Promise<Uint8Array | null> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) return null;
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) return null;
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(data.subarray(at + 46, at + 46 + nameLength));
    if (name === wanted) {
      const local = view.getUint32(at + 42, true);
      const start =
        local +
        30 +
        view.getUint16(local + 26, true) +
        view.getUint16(local + 28, true);
      const packed = data.slice(start, start + size);
      if (method === 0) return packed;
      const stream = new Response(packed).body!.pipeThrough(
        new DecompressionStream("deflate-raw"),
      );
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    at +=
      46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return null;
}

const xmlEntities: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};

/** In one pass: "&amp;lt;" is the text "&lt;". */
function decodeXml(value: string): string {
  return value.replace(
    /&(?:(lt|gt|amp|quot|apos)|#x([0-9a-f]{1,6})|#([0-9]{1,7}));/gi,
    (entity, name?: string, hex?: string, decimal?: string) => {
      if (name) return xmlEntities[name] ?? entity;
      const code = hex ? Number.parseInt(hex, 16) : Number.parseInt(decimal!, 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    },
  );
}

/**
 * The paragraphs of a Word document; its headings become Markdown ones. Only the
 * text is taken out: the file can come from anyone, so it never becomes a page.
 */
export function wordText(xml: string): string {
  const paragraphs: { text: string; heading: boolean }[] = [];
  // A text box has paragraphs of its own inside the one that holds it.
  const open: typeof paragraphs = [];
  for (const [, closing, name, rest = "", text] of xml.matchAll(
    /<(\/?)w:(p|t|pStyle)([\s/][^<>]*)?>([^<]*)/g,
  )) {
    if (name === "p" && closing) open.pop();
    else if (name === "p") {
      const paragraph = { text: "", heading: false };
      paragraphs.push(paragraph);
      if (!rest.endsWith("/")) open.push(paragraph);
    } else if (!closing) {
      const paragraph = open.at(-1);
      if (!paragraph) continue;
      if (name === "pStyle")
        paragraph.heading = /\sw:val=["'](?:heading|titre|title)/i.test(rest);
      else if (!rest.endsWith("/")) paragraph.text += decodeXml(text);
    }
  }
  return paragraphs
    .map(({ text, heading }) =>
      heading && text.trim() ? `## ${text.trim()}` : text.trim(),
    )
    .join("\n");
}

export async function readFormFile(file: File): Promise<string> {
  const data = new Uint8Array(await file.arrayBuffer());
  const start = new TextDecoder("latin1").decode(data.subarray(0, 1024));
  let text: string;
  if (start.includes("%PDF-")) text = (await readPdfText(data)).pages.join("\n");
  else if (start.startsWith("PK")) {
    const xml = await fromZip(data, "word/document.xml");
    if (!xml) throw new Error(`${file.name} is not a Word document.`);
    text = wordText(new TextDecoder().decode(xml));
  } else if (start.includes("\0"))
    throw new Error("Open a text, PDF or Word (.docx) file, or paste the form.");
  else text = new TextDecoder().decode(data);
  if (!text.trim())
    throw new Error(`${file.name} has no text to read. Paste the form instead.`);
  return text.trim();
}
