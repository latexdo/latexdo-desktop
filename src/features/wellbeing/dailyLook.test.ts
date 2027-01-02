import { beforeEach, expect, it, vi } from "vitest";
import { fetchJson } from "../scholarly/scholarlyClient";
import { dailyLook, lookTimes } from "./dailyLook";
import { addNews, news, readAllNews, shownPapers } from "./news";
import { changeWellbeing, wellbeingSettings } from "./wellbeingSettings";

vi.mock("../scholarly/scholarlyClient", () => ({ fetchJson: vi.fn() }));

const day = 24 * 60 * 60 * 1000;
const start = Date.parse("2027-01-01T09:00:00Z");
const person = { orcid: "", papers: [] };
const work = (id: string) => ({
  id,
  title: `Code review with agents ${id}`,
  publication_date: "2026-12-20",
  doi: `https://doi.org/10.1/${id}`,
  language: "en",
  primary_location: { source: { display_name: "arXiv", type: "repository" } },
  authorships: ["A", "B"].map((name) => ({ author: { display_name: name } })),
  abstract_inverted_index: { code: [0, 2, 4], review: [1, 3, 5] },
});
const look = (days: number, force = false) =>
  dailyLook(person, { now: start + days * day, force });
const listed = () => news.get().map(({ papers }) => papers!.map(({ id }) => id));

beforeEach(() => {
  localStorage.clear();
  for (const store of [news, shownPapers, lookTimes, wellbeingSettings]) store.forget();
  window.latexdo = { runtime: "browser" } as never;
  changeWellbeing({ interests: ["code review"], papersCount: 1 });
  vi.mocked(fetchJson).mockResolvedValue({
    meta: { count: 2 },
    results: [work("one"), work("two")],
  });
});

it("never lets papers go by that nobody has seen", async () => {
  expect(await look(0)).toBe(1);
  const first = listed();
  expect(await look(1)).toBe(0);
  expect(listed()).toEqual(first);
  readAllNews();
  expect(await look(2)).toBe(1);
  expect(listed()).toHaveLength(1);
  expect(listed()).not.toEqual(first);
});

it("adds to what waits when asked by hand", async () => {
  await look(0);
  expect(await look(0.1, true)).toBe(1);
  expect(listed().flat().sort()).toEqual(["one", "two"]);
});

it("keeps other news when papers come", () => {
  addNews({ kind: "citations", title: "1 new citation", at: 1 });
  readAllNews();
  addNews({ kind: "papers", title: "A new paper for you", at: 2, papers: [] });
  expect(news.get()).toHaveLength(2);
});
