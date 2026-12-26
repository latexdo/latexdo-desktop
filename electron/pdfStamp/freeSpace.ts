/*
 * Where on a page there is room for the stamp: everything that is printed or
 * can be clicked is measured first, and nothing of it may be touched.
 */
import { stampSize } from "./art.js";

/** Left, bottom, right, top; in points from the lower left corner. */
export type Box = readonly [number, number, number, number];

export interface PageUse {
  page: Box;
  used: Box[];
}

export interface Spot {
  x: number;
  y: number;
  size: number;
}

/** Room around the stamp, and from the edge that printers cannot reach. */
const clear = 5;
const edge = 17;

const meets = (one: Box, other: Box) =>
  one[0] < other[2] && one[2] > other[0] && one[1] < other[3] && one[3] > other[1];

/**
 * In the bottom margin, in line with the edge of the text, where a note of the
 * publisher or a page number leaves room; else in the top margin. Null when
 * the page is full.
 */
export function findSpot({ page, used }: PageUse): Spot | null {
  const [left, bottom, right, top] = page;
  const width = right - left;
  const height = top - bottom;
  // A coloured page is no content.
  const boxes = used.filter(
    (box) => (box[2] - box[0]) * (box[3] - box[1]) < 0.7 * width * height,
  );
  // The text itself, without a note that runs up along the margin.
  const body = boxes.filter((box) => box[2] - box[0] > 0.25 * width);
  const inner = (body.length ? body : boxes).filter(
    (box) => box[2] > left && box[0] < right,
  );
  const textLeft = Math.max(
    left + edge,
    Math.min(...inner.map((box) => box[0]), right),
  );
  const textRight = Math.min(
    right - edge,
    Math.max(...inner.map((box) => box[2]), left),
  );
  // Slides are small pages that are shown large.
  const full = Math.min(1, Math.max(0.5, width / 560));
  for (const size of [full, full * 0.85]) {
    const w = stampSize.width * size;
    const h = stampSize.height * size;
    const columns =
      textRight - textLeft >= w
        ? [textRight - w, textLeft, (left + right - w) / 2]
        : [right - edge - w, left + edge, (left + right - w) / 2];
    const rows = [
      // A little higher first: the very edge looks lost.
      ...[24, 20, edge].map((up) => bottom + up),
      ...[24, 20, edge].map((down) => top - down - h),
    ];
    for (const y of rows) {
      for (const x of columns) {
        const spot: Box = [x - clear, y - clear, x + w + clear, y + h + clear];
        if (!boxes.some((box) => meets(spot, box))) return { x, y, size };
      }
    }
  }
  return null;
}

type Matrix = readonly number[];
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

function boxOf(matrix: Matrix, points: readonly (readonly [number, number])[]): Box {
  const xs = points.map(([x, y]) => matrix[0] * x + matrix[2] * y + matrix[4]);
  const ys = points.map(([x, y]) => matrix[1] * x + matrix[3] * y + matrix[5]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const corners = (x: number, y: number, w: number, h: number) =>
  [
    [x, y],
    [x + w, y],
    [x, y + h],
    [x + w, y + h],
  ] as const;

const shared = (one: Box, other: Box): Box => [
  Math.max(one[0], other[0]),
  Math.max(one[1], other[1]),
  Math.min(one[2], other[2]),
  Math.min(one[3], other[3]),
];

interface PdfJsPage {
  view: number[];
  rotate: number;
  getTextContent(): Promise<{
    items: { str?: string; width?: number; height?: number; transform?: number[] }[];
  }>;
  getAnnotations(): Promise<{ rect?: number[] }[]>;
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
}

interface PdfJs {
  OPS: Record<string, number>;
  getDocument(parameters: Record<string, unknown>): {
    promise: Promise<{ getPage(number: number): Promise<PdfJsPage> }>;
    destroy(): Promise<void>;
  };
}

function drawn(
  ops: Record<string, number>,
  { fnArray, argsArray }: { fnArray: number[]; argsArray: unknown[] },
): Box[] {
  const boxes: Box[] = [];
  const stack: [Matrix, Box | null][] = [];
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  /** What is outside of it is not seen, however far a shape goes. */
  let clip: Box | null = null;
  let clips = false;
  const seen = (box: Box) => {
    const [left, bottom, right, top] = clip ? shared(box, clip) : box;
    if (right > left && top > bottom) boxes.push([left, bottom, right, top]);
  };
  const back = () => {
    [matrix, clip] = stack.pop() ?? [matrix, clip];
  };
  const donePath = () => {
    if (clips && path) clip = clip ? shared(clip, path) : path;
    clips = false;
    path = null;
  };
  let path: Box | null = null;
  const paints = new Set(
    [
      "stroke",
      "closeStroke",
      "fill",
      "eoFill",
      "fillStroke",
      "eoFillStroke",
      "closeFillStroke",
      "closeEOFillStroke",
    ].map((name) => ops[name]),
  );
  const images = new Set(
    Object.keys(ops)
      .filter((name) => /^paint.*Image/.test(name))
      .map((name) => ops[name]),
  );
  const coordinates: Record<number, number> = {
    [ops.moveTo]: 2,
    [ops.lineTo]: 2,
    [ops.curveTo]: 6,
    [ops.curveTo2]: 4,
    [ops.curveTo3]: 4,
  };
  for (const [index, fn] of fnArray.entries()) {
    const args = argsArray[index] as unknown[] | null;
    if (fn === ops.save) stack.push([matrix, clip]);
    else if (fn === ops.restore) back();
    else if (fn === ops.clip || fn === ops.eoClip) clips = true;
    else if (fn === ops.transform) matrix = times(matrix, args as number[]);
    else if (fn === ops.paintFormXObjectBegin) {
      stack.push([matrix, clip]);
      if (args?.[0]) matrix = times(matrix, args[0] as number[]);
    } else if (fn === ops.paintFormXObjectEnd) back();
    else if (fn === ops.constructPath) {
      const [steps, values] = args as [number[], number[]];
      const points: (readonly [number, number])[] = [];
      let at = 0;
      for (const step of steps) {
        if (step === ops.rectangle) {
          points.push(
            ...corners(values[at], values[at + 1], values[at + 2], values[at + 3]),
          );
          at += 4;
        } else {
          const count = coordinates[step] ?? 0;
          for (let next = at; next < at + count; next += 2)
            points.push([values[next], values[next + 1]]);
          at += count;
        }
      }
      path = points.length ? boxOf(matrix, points) : null;
    } else if (paints.has(fn)) {
      if (path) seen([path[0] - 0.5, path[1] - 0.5, path[2] + 0.5, path[3] + 0.5]);
      donePath();
    } else if (fn === ops.endPath) donePath();
    else if (images.has(fn)) seen(boxOf(matrix, corners(0, 0, 1, 1)));
  }
  return boxes;
}

/** What is on the first page. Null for a page that is shown turned. */
export async function measureFirstPage(data: Uint8Array): Promise<PageUse | null> {
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfJs;
  const task = pdfjs.getDocument({
    // It keeps what it is given.
    data: new Uint8Array(data),
    useSystemFonts: false,
    isEvalSupported: false,
    disableFontFace: true,
    useWorkerFetch: false,
    verbosity: 0,
  });
  try {
    const page = await (await task.promise).getPage(1);
    if (page.rotate % 360) return null;
    const [text, links, list] = await Promise.all([
      page.getTextContent(),
      page.getAnnotations(),
      page.getOperatorList(),
    ]);
    const words = text.items.flatMap((item): Box[] => {
      if (!item.str?.trim() || !item.transform) return [];
      const [a, b, c, d, e, f] = item.transform;
      const along = Math.hypot(a, b) || 1;
      const up = Math.hypot(c, d) || along;
      // Letters hang below the line they stand on.
      return [
        boxOf(
          [a / along, b / along, c / up, d / up, e, f],
          corners(0, -0.3 * up, item.width ?? 0, 1.3 * up),
        ),
      ];
    });
    const [left, bottom, right, top] = page.view;
    return {
      page: [left, bottom, right, top],
      used: [
        ...words,
        ...links.flatMap(({ rect }): Box[] =>
          rect?.length === 4 ? [rect as unknown as Box] : [],
        ),
        ...drawn(pdfjs.OPS, list),
      ],
    };
  } finally {
    await task.destroy();
  }
}
