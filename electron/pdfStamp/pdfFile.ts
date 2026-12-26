/*
 * Just enough of the PDF format to add something to the first page and leave
 * the rest alone. The bytes TeX wrote are never touched: what is added goes
 * after them, the way the format itself provides for changes.
 */
import { deflateSync, inflateSync } from "node:zlib";

type Dict = Map<string, string>;
type Place = { at: number } | { inside: number; index: number };

const space = /[\0\t\n\f\r ]/;
const delimiter = /[\0\t\n\f\r ()<>[\]{}/%]/;

export class UnreadablePdf extends Error {}
const fail = (what: string): never => {
  throw new UnreadablePdf(what);
};

function skipSpace(text: string, from: number): number {
  let at = from;
  for (;;) {
    while (at < text.length && space.test(text[at])) at += 1;
    if (text[at] !== "%") return at;
    while (at < text.length && text[at] !== "\n" && text[at] !== "\r") at += 1;
  }
}

const reference = /(\d+)[\0\t\n\f\r ]+(\d+)[\0\t\n\f\r ]+R(?![A-Za-z0-9])/y;

/** Where the value that starts here ends. */
function valueEnd(text: string, from: number, depth = 0): number {
  if (depth > 60) fail("nested too deep");
  let at = from;
  const first = text[at];
  if (first === "<" && text[at + 1] === "<") {
    at = skipSpace(text, at + 2);
    while (!text.startsWith(">>", at)) {
      if (at >= text.length) fail("open dictionary");
      at = skipSpace(text, valueEnd(text, at, depth + 1));
    }
    return at + 2;
  }
  if (first === "[") {
    at = skipSpace(text, at + 1);
    while (text[at] !== "]") {
      if (at >= text.length) fail("open array");
      at = skipSpace(text, valueEnd(text, at, depth + 1));
    }
    return at + 1;
  }
  if (first === "<") {
    const end = text.indexOf(">", at);
    return end < 0 ? fail("open string") : end + 1;
  }
  if (first === "(") {
    let open = 0;
    for (; at < text.length; at += 1) {
      if (text[at] === "\\") at += 1;
      else if (text[at] === "(") open += 1;
      else if (text[at] === ")") {
        open -= 1;
        if (!open) return at + 1;
      }
    }
    return fail("open string");
  }
  reference.lastIndex = at;
  if (reference.test(text)) return reference.lastIndex;
  at += 1;
  while (at < text.length && !delimiter.test(text[at])) at += 1;
  return at;
}

/** The entries of a dictionary, each as it is written. */
export function readDict(text: string): Dict {
  let at = skipSpace(text, 0);
  if (!text.startsWith("<<", at)) fail("no dictionary");
  const dict: Dict = new Map();
  at = skipSpace(text, at + 2);
  while (!text.startsWith(">>", at)) {
    if (text[at] !== "/") fail("bad dictionary");
    const keyEnd = valueEnd(text, at);
    const start = skipSpace(text, keyEnd);
    const end = valueEnd(text, start);
    dict.set(text.slice(at + 1, keyEnd), text.slice(start, end));
    at = skipSpace(text, end);
  }
  return dict;
}

export const writeDict = (dict: Dict) =>
  `<<${[...dict].map(([key, value]) => `/${key} ${value}`).join("\n")}>>`;

export function readArray(text: string): string[] {
  let at = skipSpace(text, 0);
  if (text[at] !== "[") fail("no array");
  const items: string[] = [];
  at = skipSpace(text, at + 1);
  while (text[at] !== "]") {
    const end = valueEnd(text, at);
    items.push(text.slice(at, end));
    at = skipSpace(text, end);
  }
  return items;
}

const refOf = (value: string | undefined) => {
  const match = /^(\d+)\s+(\d+)\s+R$/.exec(value ?? "");
  return match ? Number(match[1]) : null;
};

/** Undoes the row filter that cross-reference streams are packed with. */
function undoRows(data: Buffer, columns: number): Buffer {
  const rows = Math.floor(data.length / (columns + 1));
  const out = Buffer.alloc(rows * columns);
  for (let row = 0; row < rows; row += 1) {
    const kind = data[row * (columns + 1)];
    for (let column = 0; column < columns; column += 1) {
      const raw = data[row * (columns + 1) + 1 + column];
      const to = row * columns + column;
      const left = column ? out[to - 1] : 0;
      const up = row ? out[to - columns] : 0;
      const corner = row && column ? out[to - columns - 1] : 0;
      let guess = 0;
      if (kind === 1) guess = left;
      else if (kind === 2) guess = up;
      else if (kind === 3) guess = (left + up) >> 1;
      else if (kind === 4) {
        const sum = left + up - corner;
        const [a, b, c] = [left, up, corner].map((value) => Math.abs(sum - value));
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      } else if (kind) fail("unknown row filter");
      out[to] = (raw + guess) & 255;
    }
  }
  return out;
}

export class PdfFile {
  private readonly text: string;
  private readonly places = new Map<number, Place>();
  private readonly packs = new Map<number, Map<number, string>>();
  private readonly trailer: Dict;
  private readonly start: number;
  private readonly streamed: boolean;

  constructor(private readonly bytes: Buffer) {
    this.text = bytes.toString("latin1");
    if (!this.text.startsWith("%PDF-")) fail("not a PDF");
    const last = this.text.lastIndexOf("startxref");
    const start = /^startxref\s+(\d+)/.exec(this.text.slice(last, last + 40));
    if (last < 0 || !start) fail("no cross-reference");
    this.start = Number(start![1]);
    let newest: Dict | null = null;
    let streamed = false;
    const seen = new Set<number>();
    const waiting = [this.start];
    while (waiting.length) {
      const at = waiting.shift()!;
      if (seen.has(at)) continue;
      seen.add(at);
      const isTable = this.text.startsWith("xref", skipSpace(this.text, at));
      const dict = isTable ? this.readTable(at) : this.readTableStream(at);
      if (!newest) {
        newest = dict;
        streamed = !isTable;
      }
      for (const key of ["XRefStm", "Prev"]) {
        const next = dict.get(key);
        if (next) waiting.push(Number(next));
      }
    }
    this.trailer = newest!;
    this.streamed = streamed;
    if (this.trailer.has("Encrypt")) fail("locked");
  }

  private note(id: number, place: Place): void {
    // The newest word on an object comes first.
    if (!this.places.has(id)) this.places.set(id, place);
  }

  private readTable(from: number): Dict {
    let at = skipSpace(this.text, from) + 4;
    const head = /\s*(\d+)\s+(\d+)\s*/y;
    const entry = /\s*(\d{10})\s(\d{5})\s([nf])/y;
    for (;;) {
      head.lastIndex = at;
      const match = head.exec(this.text);
      if (!match) break;
      at = head.lastIndex;
      const first = Number(match[1]);
      for (let index = 0; index < Number(match[2]); index += 1) {
        entry.lastIndex = at;
        const line = entry.exec(this.text);
        if (!line) return fail("bad cross-reference");
        at = entry.lastIndex;
        this.note(first + index, { at: line[3] === "n" ? Number(line[1]) : -1 });
      }
    }
    at = skipSpace(this.text, at);
    if (!this.text.startsWith("trailer", at)) fail("no trailer");
    return readDict(this.text.slice(at + 7));
  }

  private readTableStream(from: number): Dict {
    const { dict, data } = this.streamAt(from);
    const widths = readArray(dict.get("W") ?? "").map(Number);
    if (widths.length < 3) fail("bad cross-reference");
    const index = dict.has("Index")
      ? readArray(dict.get("Index")!).map(Number)
      : [0, Number(dict.get("Size"))];
    let at = 0;
    const field = (width: number) => {
      let value = 0;
      for (let count = 0; count < width; count += 1) value = value * 256 + data[at++];
      return value;
    };
    for (let part = 0; part + 1 < index.length; part += 2) {
      for (let count = 0; count < index[part + 1] && at < data.length; count += 1) {
        const kind = widths[0] ? field(widths[0]) : 1;
        const second = field(widths[1]);
        const third = field(widths[2]);
        this.note(
          index[part] + count,
          kind === 2
            ? { inside: second, index: third }
            : { at: kind === 1 ? second : -1 },
        );
      }
    }
    return dict;
  }

  private bodyAt(at: number): number {
    const head = /\s*\d+\s+\d+\s+obj/y;
    head.lastIndex = at;
    return head.test(this.text) ? skipSpace(this.text, head.lastIndex) : fail("lost");
  }

  private streamAt(at: number): { dict: Dict; data: Buffer } {
    const body = this.bodyAt(at);
    const end = valueEnd(this.text, body);
    const dict = readDict(this.text.slice(body, end));
    const mark = /\s*stream(?:\r\n|\n|\r)/y;
    mark.lastIndex = end;
    if (!mark.test(this.text)) fail("no stream");
    const length = Number(this.resolve(dict.get("Length")));
    if (!Number.isFinite(length)) fail("no length");
    let data = this.bytes.subarray(mark.lastIndex, mark.lastIndex + length);
    const filter = dict.get("Filter")?.replace(/^\[\s*|\s*\]$/g, "");
    if (filter && filter !== "/FlateDecode") fail("unknown packing");
    if (filter) data = inflateSync(data);
    const parms = this.resolve(dict.get("DecodeParms")?.replace(/^\[\s*|\s*\]$/g, ""));
    if (parms && parms !== "null") {
      const how = readDict(parms);
      if (Number(how.get("Predictor") ?? 1) >= 10)
        data = undoRows(data, Number(how.get("Columns") ?? 1));
      else if (Number(how.get("Predictor") ?? 1) > 1) fail("unknown packing");
    }
    return { dict, data };
  }

  /** An object as it is written, or an empty text when there is none. */
  object(id: number): string {
    const place = this.places.get(id);
    if (!place) return "";
    if ("at" in place) {
      if (place.at < 0) return "";
      const body = this.bodyAt(place.at);
      return this.text.slice(body, valueEnd(this.text, body));
    }
    let pack = this.packs.get(place.inside);
    if (!pack) {
      pack = new Map();
      const holder = this.places.get(place.inside);
      if (!holder || !("at" in holder)) return fail("lost");
      const { dict, data } = this.streamAt(holder.at);
      const text = data.toString("latin1");
      const first = Number(dict.get("First"));
      const numbers = (text.slice(0, first).match(/\d+/g) ?? []).map(Number);
      for (let at = 0; at + 1 < numbers.length; at += 2) {
        const start = skipSpace(text, first + numbers[at + 1]);
        if (!pack.has(numbers[at]))
          pack.set(numbers[at], text.slice(start, valueEnd(text, start)));
      }
      this.packs.set(place.inside, pack);
    }
    return pack.get(id) ?? "";
  }

  /** Follows references to what they stand for. */
  resolve(value: string | undefined): string {
    let found = value ?? "";
    for (let hops = 0; hops < 10; hops += 1) {
      const id = refOf(found);
      if (id === null) return found;
      found = this.object(id);
    }
    return fail("circular");
  }

  firstPage(): { id: number; dict: Dict } {
    const root = readDict(this.resolve(this.trailer.get("Root")));
    const seen = new Set<number>();
    const down = (ref: string): { id: number; dict: Dict } | null => {
      const id = refOf(ref);
      if (id === null || seen.has(id)) return null;
      seen.add(id);
      const dict = readDict(this.object(id));
      if (!dict.has("Kids")) return { id, dict };
      for (const kid of readArray(this.resolve(dict.get("Kids")))) {
        const page = down(kid);
        if (page) return page;
      }
      return null;
    };
    return down(root.get("Pages") ?? "") ?? fail("no page");
  }

  /**
   * The file with more after its end. `build` gets free object numbers, and
   * says what stands under them and under numbers that exist.
   */
  extended(build: (next: () => number) => Map<number, string>): Buffer {
    let size = Number(this.trailer.get("Size") ?? 1) - 1;
    for (const id of this.places.keys()) size = Math.max(size, id);
    const objects = build(() => (size += 1));
    const parts: string[] = [/[\r\n]$/.test(this.text) ? "" : "\n"];
    let at = this.bytes.length + parts[0].length;
    const offsets = new Map<number, number>();
    const add = (id: number, body: string) => {
      offsets.set(id, at);
      const written = `${id} 0 obj\n${body}\nendobj\n`;
      parts.push(written);
      at += written.length;
    };
    for (const [id, body] of objects) add(id, body);
    const trailer: Dict = new Map();
    for (const key of ["Root", "Info", "ID"])
      if (this.trailer.has(key)) trailer.set(key, this.trailer.get(key)!);
    trailer.set("Prev", String(this.start));
    const table = at;
    if (this.streamed) {
      const id = (size += 1);
      offsets.set(id, at);
      const ids = [...offsets.keys()].sort((left, right) => left - right);
      const rows = deflateSync(
        Buffer.from(
          ids
            .map((own) => `01${offsets.get(own)!.toString(16).padStart(10, "0")}0000`)
            .join(""),
          "hex",
        ),
      ).toString("latin1");
      const dict: Dict = new Map([
        ["Type", "/XRef"],
        ["Size", String(size + 1)],
        ["W", "[1 5 2]"],
        ["Index", `[${ids.map((own) => `${own} 1`).join(" ")}]`],
        ...trailer,
        ["Filter", "/FlateDecode"],
        ["Length", String(rows.length)],
      ]);
      parts.push(
        `${id} 0 obj\n${writeDict(dict)}\nstream\n${rows}\nendstream\nendobj\n`,
      );
    } else {
      parts.push("xref\n");
      for (const [id, offset] of [...offsets].sort(([left], [right]) => left - right))
        parts.push(`${id} 1\n${String(offset).padStart(10, "0")} 00000 n \n`);
      trailer.set("Size", String(size + 1));
      parts.push(`trailer\n${writeDict(trailer)}\n`);
    }
    parts.push(`startxref\n${table}\n%%EOF\n`);
    return Buffer.concat([this.bytes, Buffer.from(parts.join(""), "latin1")]);
  }
}
