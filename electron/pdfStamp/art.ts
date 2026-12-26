/*
 * The stamp: a small pill with the LatexDo icon and "Done in LatexDo". It is
 * drawn, not typed: no font is added to the PDF and its text stays as it was.
 * Letters: Inter, 1000 units to the em.
 */

const doneIn =
  "235 0 m 455 0 582 136 582 362 c 582 586 455 722 242 722 c 0 722 l 0 0 l h 111 97 m " +
  "111 625 l 234 625 l 392 625 473 531 473 362 c 473 191 392 97 229 97 c h 936 -11 m " +
  "1088 -11 1189 101 1189 268 c 1189 437 1088 548 936 548 c 783 548 683 437 683 268 c " +
  "683 101 783 -11 936 -11 c h 936 79 m 838 79 791 165 791 268 c 791 372 838 459 936 " +
  "459 c 1035 459 1081 372 1081 268 c 1081 165 1035 79 936 79 c h 1414 320 m 1414 406 " +
  "1467 455 1540 455 c 1611 455 1655 409 1655 330 c 1655 0 l 1761 0 l 1761 344 l 1761 " +
  "477 1688 548 1577 548 c 1501 548 1444 514 1410 438 c 1410 541 l 1308 541 l 1308 0 l " +
  "1414 0 l h 2139 -11 m 2254 -11 2337 45 2363 130 c 2262 154 l 2243 103 2199 77 2139 " +
  "77 c 2050 77 1990 134 1987 238 c 2371 238 l 2371 276 l 2371 471 2253 548 2129 548 c " +
  "1978 548 1880 434 1880 267 c 1880 98 1979 -11 2139 -11 c h 1987 318 m 1993 396 2044 " +
  "460 2129 460 c 2211 460 2257 403 2265 318 c h 2753 0 m 2859 0 l 2859 541 l 2753 541 " +
  "l h 2807 624 m 2843 624 2874 652 2874 688 c 2874 723 2843 751 2807 751 c 2769 751 " +
  "2739 723 2739 688 c 2739 652 2769 624 2807 624 c h 3109 320 m 3109 406 3162 455 3235 " +
  "455 c 3306 455 3350 409 3350 330 c 3350 0 l 3456 0 l 3456 344 l 3456 477 3383 548 " +
  "3272 548 c 3196 548 3139 514 3105 438 c 3104 541 l 3003 541 l 3003 0 l 3109 0 l h ";

const latexDo =
  "3865 0 m 4313 0 l 4313 109 l 3995 109 l 3995 722 l 3865 722 l h 4572 -11 m 4656 -11 " +
  "4708 28 4731 74 c 4736 74 l 4736 0 l 4857 0 l 4857 362 l 4857 506 4737 548 4636 548 " +
  "c 4527 548 4438 502 4406 407 c 4522 383 l 4536 419 4573 452 4636 452 c 4697 452 4730 " +
  "420 4730 368 c 4730 365 l 4730 328 4691 327 4597 316 c 4492 305 4390 274 4390 152 c " +
  "4390 45 4469 -11 4572 -11 c h 4605 82 m 4551 82 4512 106 4512 154 c 4512 203 4555 " +
  "223 4612 231 c 4644 236 4715 245 4732 258 c 4732 195 l 4732 134 4682 82 4605 82 c h " +
  "5241 541 m 5136 541 l 5136 670 l 5010 670 l 5010 541 l 4933 541 l 4933 443 l 5010 " +
  "443 l 5010 142 l 5010 46 5068 -7 5171 -7 c 5199 -7 5228 -4 5256 5 c 5236 102 l 5224 " +
  "98 5202 95 5190 95 c 5152 95 5136 113 5136 152 c 5136 443 l 5241 443 l h 5571 -11 m " +
  "5691 -11 5775 47 5802 134 c 5685 158 l 5669 112 5627 88 5572 88 c 5491 88 5436 139 " +
  "5433 235 c 5810 235 l 5810 275 l 5810 465 5695 548 5562 548 c 5407 548 5307 434 5307 " +
  "267 c 5307 98 5407 -11 5571 -11 c h 5433 321 m 5439 393 5485 449 5563 449 c 5638 449 " +
  "5680 398 5687 321 c h 5855 0 m 5991 0 l 6058 109 l 6079 145 6095 179 6111 212 c 6128 " +
  "179 6144 145 6166 109 c 6233 0 l 6370 0 l 6191 275 l 6362 541 l 6226 541 l 6169 449 " +
  "l 6148 413 6130 377 6114 344 c 6098 377 6080 412 6059 449 c 6004 541 l 5866 541 l " +
  "6034 278 l h 6711 0 m 6932 0 7061 136 7061 362 c 7061 586 6932 722 6717 722 c 6468 " +
  "722 l 6468 0 l h 6597 112 m 6597 610 l 6709 610 l 6857 610 6933 527 6933 362 c 6933 " +
  "195 6857 112 6705 112 c h 7413 -11 m 7571 -11 7673 102 7673 268 c 7673 437 7571 548 " +
  "7413 548 c 7256 548 7155 437 7155 268 c 7155 102 7256 -11 7413 -11 c h 7413 91 m " +
  "7326 91 7283 170 7283 268 c 7283 368 7326 446 7413 446 c 7502 446 7545 368 7545 268 " +
  "c 7545 170 7502 91 7413 91 c h ";
const wordsWidth = 7673;

/** In points, at full size. */
export const stampSize = { width: 0, height: 13 };

const fontSize = 6.4;
const icon = 8;
const inset = 3.2;
const gap = 2.6;
const scale = fontSize / 1000;
stampSize.width = Number(
  (inset + icon + gap + wordsWidth * scale + inset + 0.8).toFixed(2),
);

const number = (value: number) => String(Number(value.toFixed(5)));

function roundedBox(x: number, y: number, w: number, h: number, r: number): string {
  const k = r * 0.4477;
  const at = (...values: number[]) => values.map(number).join(" ");
  return [
    `${at(x + r, y)} m`,
    `${at(x + w - r, y)} l ${at(x + w - k, y, x + w, y + k, x + w, y + r)} c`,
    `${at(x + w, y + h - r)} l ${at(x + w, y + h - k, x + w - k, y + h, x + w - r, y + h)} c`,
    `${at(x + r, y + h)} l ${at(x + k, y + h, x, y + h - k, x, y + h - r)} c`,
    `${at(x, y + r)} l ${at(x, y + k, x + k, y, x + r, y)} c h`,
  ].join(" ");
}

/** Drawing commands for a stamp with its lower left corner at x, y. */
export function drawStamp(x: number, y: number, size = 1): string {
  const { width, height } = stampSize;
  const middle = height / 2;
  const left = inset;
  const low = middle - icon / 2;
  const textX = left + icon + gap;
  // Capitals are 727 units high: half of that brings them to the middle.
  const textY = middle - 727 * scale * 0.5;
  return [
    // Screen readers and text tools pass over it.
    "/Artifact BMC q",
    `${number(size)} 0 0 ${number(size)} ${number(x)} ${number(y)} cm`,
    `0.5 w 0.76 0.81 0.91 RG ${roundedBox(0.25, 0.25, width - 0.5, height - 0.5, middle - 0.25)} S`,
    `0.29 0.455 0.808 rg ${roundedBox(left, low, icon, icon, 2)} f`,
    // A page with a folded corner, and the L on it.
    `1 g ${number(left + 2)} ${number(low + 1.3)} m ${number(left + 6)} ${number(low + 1.3)} l ${number(left + 6)} ${number(low + 5.3)} l ${number(left + 4.6)} ${number(low + 6.7)} l ${number(left + 2)} ${number(low + 6.7)} l h f`,
    `0.29 0.455 0.808 rg ${number(left + 3)} ${number(low + 2.4)} 0.75 2.9 re ${number(left + 3)} ${number(low + 2.4)} 2.1 0.75 re f`,
    `q ${number(scale)} 0 0 ${number(scale)} ${number(textX)} ${number(textY)} cm`,
    `0.42 0.45 0.52 rg ${doneIn}f`,
    `0.19 0.33 0.65 rg ${latexDo}f Q`,
    "Q EMC",
  ].join("\n");
}
