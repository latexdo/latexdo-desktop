import { expect, it } from "vitest";
import { mathPreviewDataUri } from "../../latex/mathPreview";
import { spokenMath } from "./spokenMath";

const readable = (latex: string) => Boolean(mathPreviewDataUri(latex, true, "#000"));

it.each([
  ["x squared over two", "\\frac{x^{2}}{2}"],
  ["E equals m c squared", "E = mc^{2}"],
  ["E = mc²", "E = mc^{2}"],
  ["a squared plus b squared equals c squared", "a^{2} + b^{2} = c^{2}"],
  ["a plus b over c", "a + \\frac{b}{c}"],
  ["a plus b all over c", "\\frac{a + b}{c}"],
  ["two x over three y", "\\frac{2x}{3y}"],
  [
    "the fraction a plus b over c minus d end fraction plus one",
    "\\frac{a + b}{c - d} + 1",
  ],
  ["open paren x plus one close paren squared", "(x + 1)^{2}"],
  ["square root of x plus one", "\\sqrt{x} + 1"],
  ["square root of all x plus one end root", "\\sqrt{x + 1}"],
  ["x sub i plus alpha x", "x_{i} + \\alpha x"],
  ["x sub i plus one end sub", "x_{i + 1}"],
  ["e to the minus x", "e^{-x}"],
  ["two to the n plus one end power", "2^{n + 1}"],
  ["sum from i equals one to n of x sub i", "\\sum_{i = 1}^{n} x_{i}"],
  ["integral from zero to infinity of f of x d x", "\\int_{0}^{\\infty} f(x) d x"],
  ["the sum over i of x", "\\sum_{i} x"],
  ["A squared plus B squared", "a^{2} + b^{2}"],
  ["integral from 0 to 1 f of x dx", "\\int_{0}^{1} f(x) dx"],
  ["the fraction one over two over three end fraction", "\\frac{1}{\\frac{2}{3}}"],
  ["x sub i squared", "x_{i}^{2}"],
  ["x squared to the n", "{x^{2}}^{n}"],
  ["limit as x goes to zero of f of x", "\\lim_{x \\to 0} f(x)"],
  ["sine of theta", "\\sin \\theta"],
  ["capital sigma is not equal to capital a", "\\Sigma \\ne A"],
  ["minus b plus or minus two", "-b \\pm 2"],
  ["x hat is less than or equal to 3.5", "\\hat{x} \\le 3.5"],
  ["x is in capital r", "x \\in R"],
  ["y = 2x + 3", "y = 2x + 3"],
  ["f'(x)".replace("'", " prime "), "f'(x)"],
  ["loss equals one half", "\\mathrm{loss} = \\frac{1}{2}"],
])("%s", (said, latex) => {
  expect(spokenMath(said)).toBe(latex);
  expect(readable(latex)).toBe(true);
});

it("always gives a formula that TeX can read, whatever is said", () => {
  const words =
    "x n two alpha squared over plus minus equals root of sub to the open paren close sum from integral all end fraction power prime hat sine capital limit as goes word , ( ) / ^ _ =".split(
      " ",
    );
  // The same every time.
  let seed = 7;
  const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
  for (let i = 0; i < 1500; i += 1) {
    const said = Array.from(
      { length: 1 + random(9) },
      () => words[random(words.length)],
    );
    const latex = spokenMath(said.join(" "));
    if (latex && !readable(latex)) expect.fail(`${said.join(" ")} → ${latex}`);
  }
});
