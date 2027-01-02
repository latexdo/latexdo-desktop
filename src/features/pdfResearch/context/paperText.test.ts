import { expect, it } from "vitest";
import { pagesNamed, textFor } from "./paperText";

it("gives the whole paper when there is room", () => {
  expect(textFor("why?", ["One.", "Two."], 1000)).toEqual({
    text: "[Page 1]\nOne.\n\n[Page 2]\nTwo.",
    whole: true,
  });
});

it("finds the part a question is about in a long paper", () => {
  const filler = "the model is trained with data ".repeat(60);
  const pages = Array.from({ length: 30 }, () => filler);
  pages[22] = `${filler} We recruited eighteen participants by email.`;
  const { text, whole } = textFor("How were participants recruited?", pages, 6000);
  expect(whole).toBe(false);
  expect(text).toContain("[Page 1]");
  expect(text).toContain("eighteen participants");
  expect(text.length).toBeLessThan(6500);
  // A question without a word of the paper still gets all ends of it.
  expect(textFor("???", pages, 6000).text).toMatch(/\[Page (?:2\d|1\d)\]/);
});

it("reads the pages an answer names", () => {
  expect(pagesNamed("It is 5% (p. 4). See page 12, p. 4 and p. 99.", 20)).toEqual([
    4, 12,
  ]);
});
