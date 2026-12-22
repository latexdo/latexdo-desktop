/*
 * Writes a paper's title, authors and identifiers into a PDF's own document
 * information, so other programs show them too. The file is only added to (an
 * "incremental update", ISO 32000-1 §7.5.6): not one byte of what the
 * publisher made changes, and removing the added end gives the original back.
 */

export interface PdfInfo {
  title: string;
  author: string;
  subject: string;
  keywords: string;
}

/** A text string: plain when it is ASCII, otherwise UTF-16 with its mark. */
function pdfString(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return `(${value.replace(/[\\()]/g, "\\$&")})`;
  const bytes = Buffer.from(`\ufeff${value}`, "utf16le").swap16();
  return `<${bytes.toString("hex").toUpperCase()}>`;
}

/** The dictionary that starts at `from`, nested ones included. */
function dictionaryAt(text: string, from: number): string | null {
  const start = text.indexOf("<<", from);
  if (start < 0) return null;
  let depth = 0;
  for (let at = start; at < text.length - 1; at += 1) {
    const two = text.slice(at, at + 2);
    if (two === "<<") {
      depth += 1;
      at += 1;
    } else if (two === ">>") {
      depth -= 1;
      at += 1;
      if (!depth) return text.slice(start, at + 1);
    }
  }
  return null;
}

/** The PDF with the information added; throws when it must be left alone. */
export function withPdfInfo(file: Buffer, info: PdfInfo): Buffer {
  // latin1 keeps one character per byte, so offsets stay true.
  const text = file.toString("latin1");
  if (!text.startsWith("%PDF-")) throw new Error("That file is not a PDF.");
  if (/\/ByteRange\s*\[/.test(text))
    throw new Error("This PDF is signed. Changing it would break the signature.");
  const previous = Number(
    /startxref\s+(\d+)\s+%%EOF\s*$/.exec(text.slice(-2048))?.[1] ?? NaN,
  );
  if (!Number.isInteger(previous) || previous <= 0 || previous >= text.length)
    throw new Error("This PDF is damaged, so its details were not written into it.");
  const table = /^\s*xref\b/.test(text.slice(previous, previous + 20));
  const trailer = dictionaryAt(
    text,
    table ? text.indexOf("trailer", previous) : previous,
  );
  const root = trailer && /\/Root\s+(\d+\s+\d+\s+R)/.exec(trailer)?.[1];
  const size = Number(trailer && /\/Size\s+(\d+)/.exec(trailer)?.[1]);
  if (!trailer || !root || !size || (!table && !/\/Type\s*\/XRef\b/.test(trailer)))
    throw new Error("This PDF is damaged, so its details were not written into it.");
  if (/\/Encrypt\b/.test(trailer))
    throw new Error("This PDF is protected, so its details cannot be written into it.");
  const id = /\/ID\s*\[[^\]]*\]/.exec(trailer)?.[0] ?? "";

  const entries = Object.entries({
    Title: info.title,
    Author: info.author,
    Subject: info.subject,
    Keywords: info.keywords,
  }).filter(([, value]) => value);
  const lead = /[\r\n]$/.test(text) ? "" : "\n";
  const infoAt = file.length + lead.length;
  const object = `${size} 0 obj\n<< ${entries
    .map(([key, value]) => `/${key} ${pdfString(value)}`)
    .join(" ")} >>\nendobj\n`;
  const xrefAt = infoAt + object.length;
  const common = `/Root ${root} /Info ${size} 0 R /Prev ${previous} ${id}`;
  const end = `startxref\n${xrefAt}\n%%EOF\n`;
  if (table) {
    const row = `${String(infoAt).padStart(10, "0")} 00000 n\r\n`;
    return Buffer.concat([
      file,
      Buffer.from(
        `${lead}${object}xref\n${size} 1\n${row}trailer\n<< /Size ${size + 1} ${common} >>\n${end}`,
        "latin1",
      ),
    ]);
  }
  // A file with cross-reference streams goes on with one: two objects, the
  // information and the stream itself, 1 + 4 + 2 bytes each.
  const rows = Buffer.alloc(14);
  [infoAt, xrefAt].forEach((offset, index) => {
    rows.writeUInt8(1, index * 7);
    rows.writeUInt32BE(offset, index * 7 + 1);
  });
  return Buffer.concat([
    file,
    Buffer.from(
      `${lead}${object}${size + 1} 0 obj\n<< /Type /XRef /Size ${size + 2} /W [1 4 2] /Index [${size} 2] /Length 14 ${common} >>\nstream\n`,
      "latin1",
    ),
    rows,
    Buffer.from(`\nendstream\nendobj\n${end}`, "latin1"),
  ]);
}
