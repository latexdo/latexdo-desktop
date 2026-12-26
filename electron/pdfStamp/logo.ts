/*
 * The LatexDo logo, shape by shape as in build/icon.svg. A PDF page takes no
 * gradient or shadow without changing its resources, so both are drawn as thin
 * bands of plain colour: each band also fills what the next one covers, so no
 * gap can show between them.
 */
type Colour = readonly [number, number, number];
type Stop = readonly [number, Colour];

const hex = (value: string): Colour => [
  parseInt(value.slice(1, 3), 16),
  parseInt(value.slice(3, 5), 16),
  parseInt(value.slice(5, 7), 16),
];
const mix = (from: Colour, to: Colour, share: number): Colour => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
  from[2] + (to[2] - from[2]) * share,
];
const at = (value: number) => String(Number(value.toFixed(2)));
const paint = (colour: Colour) =>
  colour.map((part) => String(Number((part / 255).toFixed(3)))).join(" ");
const colourAt = (stops: readonly Stop[], share: number): Colour => {
  const next = stops.findIndex(([place]) => place >= share);
  if (next <= 0) return stops[next < 0 ? stops.length - 1 : 0]![1];
  const [from, start] = stops[next - 1]!;
  const [to, end] = stops[next]!;
  return mix(start, end, (share - from) / (to - from));
};

interface Gradient {
  from: readonly [number, number];
  to: readonly [number, number];
  stops: readonly Stop[];
}
const blue: Gradient = {
  from: [130, 100],
  to: [870, 920],
  stops: [
    [0, hex("#789FFF")],
    [0.55, hex("#5079D4")],
    [1, hex("#3155A5")],
  ],
};
const paper: Gradient = {
  from: [330, 220],
  to: [680, 790],
  stops: [
    [0, hex("#FFFFFF")],
    [1, hex("#E8EEFA")],
  ],
};

/** Fills whatever is clipped with a gradient, with a colour mixed into it. */
function bands(
  { from, to, stops }: Gradient,
  count: number,
  tint: (colour: Colour) => Colour = (colour) => colour,
): string {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(dx, dy);
  const [ux, uy] = [dx / length, dy / length];
  const far = 1500;
  const out: string[] = [];
  for (let band = 0; band < count; band += 1) {
    // The first band also covers all that comes before the gradient.
    const start = band ? (band / count) * length : -far;
    const [x, y] = [from[0] + ux * start, from[1] + uy * start];
    const corner = (along: number, across: number) =>
      `${at(x + ux * along - uy * across)} ${at(y + uy * along + ux * across)}`;
    out.push(
      `${paint(tint(colourAt(stops, (band + 0.5) / count)))} rg ${corner(0, -far)} m ${corner(0, far)} l ${corner(2 * far, far)} l ${corner(2 * far, -far)} l f`,
    );
  }
  return out.join("\n");
}

const tile =
  "272 52 m 752 52 l 873.5 52 972 150.5 972 272 c 972 752 l 972 873.5 873.5 972 752 972 c 272 972 l 150.5 972 52 873.5 52 752 c 52 272 l 52 150.5 150.5 52 272 52 c h";
const behind =
  "720 194 m 826 300 l 826 749 l 826 810 777 859 716 859 c 308 859 l 247 859 198 810 198 749 c 198 304 l 198 243 247 194 308 194 c h";
const page =
  "680 174 m 806 300 l 806 729 l 806 790 757 839 696 839 c 328 839 l 267 839 218 790 218 729 c 218 284 l 218 223 267 174 328 174 c h";
const fold = "680 174 m 680 254 l 680 290 710 320 746 320 c 806 320 l h";

const clipped = (paths: readonly string[], body: string) =>
  `q ${paths.map((path) => `${path} W n`).join(" ")}\n${body}\nQ`;

/** The page, moved down and grown by so much on each side. */
function grown(by: number): string {
  const [middleX, middleY] = [512, 506.5];
  const [wide, high] = [(294 + by) / 294, (332.5 + by) / 332.5];
  return page.replace(
    /(-?[\d.]+) (-?[\d.]+)/g,
    (_, x: string, y: string) =>
      `${at(middleX + (Number(x) - middleX) * wide)} ${at(middleY + 36 + (Number(y) - middleY) * high)}`,
  );
}

const line = (path: string, colour: string, width: number) =>
  `${paint(hex(colour))} RG ${width} w ${path} S`;

/** In a square of `size`, its lower left corner at x, y. */
export function drawLogo(x: number, y: number, size: number): string {
  // The drawing keeps the coordinates of the file: 920 wide, y downwards.
  const scale = size / 920;
  const place = (value: number) => String(Number(value.toFixed(5)));
  const dark = (colour: Colour) => mix(colour, hex("#244788"), 0.32);
  const shadow: string[] = [];
  const steps = 6;
  for (let step = 0; step < steps; step += 1) {
    const spread = 44 - (step * 88) / (steps - 1);
    const strength = (0.36 * (step + 1)) / (steps + 1);
    const shade = (colour: Colour) => mix(colour, hex("#142B67"), strength);
    shadow.push(
      clipped([grown(spread)], bands(blue, 12, shade)),
      clipped(
        [grown(spread), behind],
        bands(blue, 12, (colour) => shade(dark(colour))),
      ),
    );
  }
  return [
    `q ${place(scale)} 0 0 ${place(-scale)} ${place(x - 52 * scale)} ${place(y + 972 * scale)} cm 1 J`,
    clipped(
      [tile],
      [bands(blue, 28), clipped([behind], bands(blue, 28, dark)), ...shadow].join("\n"),
    ),
    clipped([page], bands(paper, 12)),
    `${paint(hex("#C5D3F1"))} rg ${fold} f`,
    line("357 385 m 667 385 l", "#C3CCE0", 28),
    line("357 680 m 667 680 l", "#C3CCE0", 28),
    line("387 452 m 637 452 l", "#D5DCEB", 20),
    line("387 615 m 637 615 l", "#D5DCEB", 20),
    line("411 535 m 613 535 l", "#5178CB", 22),
    `${paint(hex("#315DB8"))} rg 470 470 m 514 470 l 514 581 l 586 581 l 586 623 l 470 623 l h f`,
    "Q",
  ].join("\n");
}
