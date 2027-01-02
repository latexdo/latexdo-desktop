import { describe, expect, it } from "vitest";
import {
  lineOfQuote,
  replaceOnce,
  rewriteProblem,
  unknownNumbers,
  withDoi,
  withKeys,
} from "./guards";

const original =
  "Smith et al.~\\cite{smith} reach $97\\%$ accuracy on \\textbf{ImageNet}.";
const quote = "we reach 94.2% accuracy on ImageNet";

describe("a rewritten sentence", () => {
  it("may change a number to the one in the quoted passage", () => {
    expect(rewriteProblem(original, original.replace("97", "94.2"), quote)).toBeNull();
  });

  it.each([
    ["an invented number", original.replace("97", "95.1"), "95.1"],
    [
      "an invented name",
      original.replace("accuracy", "accuracy with ResNet"),
      "resnet",
    ],
    ["another citation", original.replace("{smith}", "{jones}"), "citations"],
    ["a citation more", original.replace("{smith}", "{smith,jones}"), "citations"],
    ["a lost citation", original.replace("~\\cite{smith}", ""), "citations"],
    ["a lost command", original.replace("\\textbf{ImageNet}", "ImageNet"), "commands"],
    ["a new command", original.replace("reach", "\\input{x} reach"), "commands"],
    ["an open brace", original.replace("ImageNet}", "ImageNet"), "braces"],
    ["open math", original.replace("\\%$", "\\%"), "braces"],
    ["a comment", original.replace("reach", "reach % or not\n"), "comment"],
    ["a new paragraph", original.replace("reach", "reach\n\n"), "paragraph"],
    ["nothing new", original, "nothing"],
    ["nothing at all", "", "nothing"],
    ["an essay", original + " and so on".repeat(20), "longer"],
  ])("is refused with %s", (_what, rewritten, reason) => {
    expect(rewriteProblem(original, rewritten, quote)?.toLowerCase()).toContain(reason);
  });

  it("must still be the author's sentence", () => {
    const own =
      "Learned positional embeddings were clearly better than sinusoidal ones in the experiments of Vaswani et al.~\\cite{v}.";
    const found = "Noam proposed the parameter-free position representation";
    expect(
      rewriteProblem(
        own,
        `${found} in the experiments of Vaswani et al.~\\cite{v}.`,
        found,
      ),
    ).toBe("it is another sentence");
    expect(
      rewriteProblem(
        own,
        "Learned positional embeddings and sinusoidal ones gave nearly identical results in the experiments of Vaswani et al.~\\cite{v}.",
        "nearly identical results",
      ),
    ).toBeNull();
  });

  it("keeps words out of math", () => {
    const own = "AdaMax is based on the $L_1$ norm and $\\alpha$~\\cite{a}.";
    const found = "based on the infinity norm";
    expect(rewriteProblem(own, own.replace("L_1", "infinity"), found)).toBe(
      "it puts words in math",
    );
    expect(rewriteProblem(own, own.replace("$L_1$", "infinity"), found)).toBeNull();
  });

  it("is refused when a JSON mistake ate a backslash", () => {
    const reply = JSON.parse(
      String.raw`{"s":"Smith et al.~\\cite{smith} reach $94.2\\%$ accuracy on \textbf{ImageNet}."}`,
    ) as { s: string };
    expect(rewriteProblem(original, reply.s, quote)).toContain("commands");
  });
});

it("compares numbers as a reader does", () => {
  expect(unknownNumbers("94% of 10{,}000", "0.94 of 10,000 images")).toEqual([]);
  expect(unknownNumbers("97 and 3.5", "97.5 and 3.50")).toEqual(["97"]);
});

it("shows the assistant math and citations", () => {
  expect(withKeys("It works~\\cite{a}.")).toBe("It works [a].");
  expect(withKeys("As \\citet[p.~3]{a,b}\nshow, $x = 3$.")).toBe(
    "As [a, b] show, $x = 3$.",
  );
});

it("replaces only what stands there exactly once", () => {
  expect(replaceOnce("a b c", "b", "x")?.content).toBe("a x c");
  expect(replaceOnce("a b b", "b", "x")).toBeNull();
  expect(replaceOnce("aaa", "aa", "x")).toBeNull();
  expect(replaceOnce("a", "b", "x")).toBeNull();
  expect(replaceOnce("a\r\nb\r\nc", "a\nb", "x\ny")?.content).toBe("x\r\ny\r\nc");
  // "$&" is text, not a pattern.
  expect(replaceOnce("a b", "b", "$&$1")?.content).toBe("a $&$1");
});

it("changes the DOI of one entry only", () => {
  const bib =
    '@article{a,\n  title = {A},\n  doi = {10.1/old}\n}\n@article{b, doi = "10.1/old"}\n';
  const change = withDoi(bib, "a", "10.1234/new")!;
  expect(replaceOnce(bib, change.before, change.after)?.content).toBe(
    bib.replace("10.1/old", "10.1234/new"),
  );
  expect(withDoi(bib, "b", "10.1234/new")?.after).toContain('"10.1234/new"');
  expect(withDoi(bib, "c", "10.1234/new")).toBeNull();
  expect(withDoi(bib, "a", "10.1234/x}, evil = {")).toBeNull();
  expect(withDoi("@article{a, url={x}}", "a", "10.1234/new")).toBeNull();
});

it("finds the line of a passage", () => {
  const text = "One.\nTwo words\nstand here, really.";
  expect(lineOfQuote(text, "words stand here")).toBe(2);
  expect(lineOfQuote(text, "never said that")).toBe(0);
});
