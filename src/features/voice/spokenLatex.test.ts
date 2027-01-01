import { expect, it } from "vitest";
import { fitted, spokenLatex } from "./spokenLatex";

it.each([
  ["We gained 50% & saved $3.", "We gained 50\\% \\& saved \\$3."],
  ["The end. New paragraph. We then", "The end.\n\nWe then"],
  ["New paragraph.", "\n\n"],
  ["A new paragraph begins here.", "A new paragraph begins here."],
  ["New section, related work.", "\n\n\\section{Related work}\n\n"],
  ["New subsection data & code", "\n\n\\subsection{Data \\& code}\n\n"],
  ["We could undo that later.", "We could undo that later."],
])("writes %j", (heard, text) => {
  expect(spokenLatex(heard)).toEqual({ do: "write", text });
});

it.each([
  ["Undo that.", "undo"],
  ["Stop listening.", "stop"],
  ["Make the PDF!", "pdf"],
  [" [BLANK_AUDIO] ", "nothing"],
  ["(upbeat music)", "nothing"],
  ["...", "nothing"],
])("does %j", (heard, what) => {
  expect(spokenLatex(heard)).toEqual({ do: what });
});

it("keeps words apart, and not too far", () => {
  expect(fitted("then", "We", " go")).toBe(" then");
  expect(fitted("then", "We ", "go")).toBe("then ");
  expect(fitted("then", "(", ")")).toBe("then");
  expect(fitted("\n\n\\section{A}\n\n", "End.\n", "")).toBe("\n\\section{A}\n\n");
  expect(fitted("\n\n", "", "")).toBe("");
});
