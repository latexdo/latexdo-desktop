/**
 * LatexDo's own joined-up handwriting: just the letters its greetings need. Every
 * letter goes on from where the pen is, so a word is one line that can be drawn.
 * The baseline is y = 0 and a small letter is 50 high.
 */
interface Letter {
  /** The first curve, without its first control point: that follows the pen. */
  enter: [number, number, number, number];
  /** The pen goes up around the letter's own curve instead of through it. */
  round?: boolean;
  /** The curves after it. */
  rest: string;
  /** Where the pen leaves. */
  exit: [number, number];
  /** Shown once the word is written. */
  dot?: [number, number];
}

const letters: Record<string, Letter> = {
  a: {
    enter: [2, -58, 46, -45],
    round: true,
    rest: "C 34 -54 10 -50 10 -22 C 10 6 40 4 47 -45 C 44 -20 44 0 62 0",
    exit: [62, 0],
  },
  b: {
    enter: [40, -62, 40, -98],
    rest: "C 40 -124 20 -124 18 -96 C 15 -56 10 0 30 0 C 52 0 56 -44 36 -47 C 40 -36 52 -36 62 -40",
    exit: [62, -40],
  },
  c: {
    enter: [2, -52, 38, -50],
    round: true,
    rest: "C 46 -49 46 -42 42 -39 C 36 -54 10 -50 10 -22 C 10 -5 24 0 48 0",
    exit: [48, 0],
  },
  e: {
    enter: [34, -20, 34, -34],
    rest: "C 34 -54 12 -54 12 -28 C 12 -8 22 0 40 0",
    exit: [40, 0],
  },
  h: {
    enter: [40, -62, 40, -98],
    rest: "C 40 -124 20 -124 18 -96 C 16 -60 15 -30 14 0 C 17 -30 28 -50 40 -50 C 54 -50 51 -32 50 -20 C 49 -7 54 0 68 0",
    exit: [68, 0],
  },
  i: {
    enter: [12, -28, 18, -48],
    rest: "C 14 -24 10 0 32 0",
    exit: [32, 0],
    dot: [21, -74],
  },
  j: {
    enter: [14, -28, 22, -48],
    rest: "C 18 -10 20 46 0 47 C -18 47 -10 22 10 10 C 22 3 30 0 40 0",
    exit: [40, 0],
    dot: [25, -74],
  },
  l: {
    enter: [40, -62, 40, -98],
    rest: "C 40 -124 20 -124 18 -96 C 15 -56 10 0 38 0",
    exit: [38, 0],
  },
  n: {
    enter: [6, -50, 15, -50],
    rest: "C 24 -50 20 -20 18 0 C 20 -30 31 -50 43 -50 C 56 -50 54 -32 53 -20 C 52 -7 57 0 70 0",
    exit: [70, 0],
  },
  o: {
    enter: [12, -50, 36, -50],
    rest: "C 12 -50 6 0 31 0 C 56 0 60 -46 37 -50 C 41 -37 56 -38 68 -43",
    exit: [68, -43],
  },
  r: {
    enter: [12, -30, 17, -56],
    rest: "C 18 -45 30 -47 39 -46 C 33 -24 30 0 52 0",
    exit: [52, 0],
  },
  u: {
    enter: [12, -30, 16, -48],
    rest: "C 13 -20 10 0 29 0 C 43 0 50 -24 52 -48 C 49 -20 49 0 67 0",
    exit: [67, 0],
  },
};

export interface HandwrittenWord {
  path: string;
  dots: [number, number][];
  width: number;
}

/** Moves the points of a path to the right. */
const shifted = (path: string, by: number) => {
  let across = false;
  return path.replace(/-?\d+(?:\.\d+)?/g, (number) => {
    across = !across;
    return across ? String(Number(number) + by) : number;
  });
};

export function handwrite(word: string): HandwrittenWord {
  let [x, y] = [0, 0];
  let path = "M 0 0";
  const dots: [number, number][] = [];
  for (const name of word) {
    const letter = letters[name];
    if (!letter) throw new Error(`There is no handwritten “${name}”.`);
    const [, , toX, toY] = letter.enter;
    // From up here a small letter is reached straight along the top.
    const [x2, y2] = y && toY > -60 ? [toX - 7, toY - 1] : letter.enter;
    path += ` C ${x + (y || letter.round ? 8 : 20)} ${y} ${x + x2} ${y2} ${x + toX} ${toY}`;
    path += ` ${shifted(letter.rest, x)}`;
    if (letter.dot) dots.push([x + letter.dot[0], letter.dot[1]]);
    [x, y] = [x + letter.exit[0], letter.exit[1]];
  }
  return { path, dots, width: x };
}
