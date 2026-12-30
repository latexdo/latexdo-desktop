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

/** The paragraphs of a Word document; its headings become Markdown ones. */
export function wordText(xml: string): string {
  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  const named = (parent: Document | Element, name: string) => [
    ...parent.getElementsByTagName(name),
  ];
  return named(parsed, "w:p")
    .map((paragraph) => {
      const text = named(paragraph, "w:t")
        .map((run) => run.textContent ?? "")
        .join("")
        .trim();
      const style = named(paragraph, "w:pStyle")[0]?.getAttribute("w:val") ?? "";
      return text && /^(?:heading|titre|title)/i.test(style) ? `## ${text}` : text;
    })
    .join("\n");
}

export async function readFormFile(file: File): Promise<string> {
  const data = new Uint8Array(await file.arrayBuffer());
  const start = new TextDecoder("latin1").decode(data.subarray(0, 1024));
  let text = "";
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
