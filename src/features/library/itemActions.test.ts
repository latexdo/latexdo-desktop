import { expect, it } from "vitest";
import type { Item } from "../../../electron/library/types";
import { compareDetails, isIncomplete, onlyMissing } from "./itemActions";

const paper = (changes: Partial<Item> = {}) =>
  ({
    title: "Attention is all you need",
    creators: [],
    date: "",
    doi: "",
    arxiv: "",
    isbn: "",
    pmid: "",
    url: "",
    ...changes,
  }) as unknown as Item;
const ada = { role: "author" as const, family: "Lovelace", given: "Ada" };

it("fills in what is missing, and shows where the record differs", () => {
  const own = paper({ date: "2016" });
  const details = {
    title: "Attention Is All You Need.",
    creators: [ada],
    date: "2017",
    doi: "10.1/x",
  };
  const { missing, different } = compareDetails(own, details);
  expect(missing.map(({ label, after }) => `${label}: ${after}`)).toEqual([
    "Authors: Ada Lovelace",
    "DOI: 10.1/x",
  ]);
  // Capitals and a full stop are not a difference.
  expect(different).toEqual([
    { field: "date", label: "Date", before: "2016", after: "2017" },
  ]);
  expect(onlyMissing(own, details)).toEqual({ creators: [ada], doi: "10.1/x" });
});

it("knows a paper that cannot be cited as it is", () => {
  expect(isIncomplete(paper())).toBe(true);
  const whole = paper({ creators: [ada], date: "2017", arxiv: "1706.03762" });
  expect(isIncomplete(whole)).toBe(false);
  expect(isIncomplete({ ...whole, arxiv: "" })).toBe(true);
  expect(isIncomplete({ ...paper(), deleted: true } as Item)).toBe(false);
});
