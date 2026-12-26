/** A small real PDF: one page per text, with optional web links on the first. */
export function samplePdf(pages: string[], links: string[] = []): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  const firstPage = 4;
  const firstLink = firstPage + pages.length * 2;
  add("<< /Type /Catalog /Pages 2 0 R >>");
  const kids = pages.map((_, index) => `${firstPage + index * 2} 0 R`).join(" ");
  add(`<< /Type /Pages /Count ${pages.length} /Kids [${kids}] >>`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  pages.forEach((text, index) => {
    const annotations =
      index || !links.length
        ? ""
        : `/Annots [${links.map((_, link) => `${firstLink + link} 0 R`).join(" ")}]`;
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${firstPage + index * 2 + 1} 0 R ${annotations} >>`,
    );
    const lines = text.match(/.{1,80}(?:\s|$)/g) ?? [""];
    const shown = lines
      .map((line) => `(${line.trim().replace(/[\\()]/g, "\\$&")}) Tj T*`)
      .join("\n");
    const stream = `BT /F1 10 Tf 14 TL 60 720 Td\n${shown}\nET`;
    add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  for (const link of links) {
    add(
      `<< /Type /Annot /Subtype /Link /Rect [60 60 200 80] /Border [0 0 0] /A << /S /URI /URI (${link}) >> >>`,
    );
  }
  let file = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const table = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  file += offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
  return Buffer.from(file, "latin1");
}
