import { describe, expect, it } from "vitest";
import type { CitationEntry } from "../../latex/latexIndex";
import { messages, paper, words } from "./paperFixture";

const body = (text: string) => messages(paper({ body: text }));
const entry = (key: string, fields: Partial<CitationEntry>): CitationEntry => ({
  key,
  type: "article",
  raw: "",
  sourceFile: "refs.bib",
  ...fields,
});

describe("claims about other work", () => {
  it.each([
    ["Several studies have shown that order matters.", "Several studies have"],
    ["Green et al. water by hand.", "et al"],
    ["It is well known that soil dries.", "It is well known that"],
  ])("reports: %s", (sentence, quoted) => {
    expect(body(`${words(40)} ${sentence} ${words(40)}`)).toEqual([
      `"${quoted}" has no citation nearby`,
    ]);
  });

  it.each([
    "Green et al.~\\cite[p.~3]{green} water by hand.",
    "Several studies have shown this \\parencite{a}.",
    "Several studies have looked at this. One is by Green \\autocite{a}.",
    "Green waters by hand~\\cite{a}. Green et al. explain why.",
    "The planner is novel and achieves good results. These studies show little.",
    "We recommend that future garden studies report the soil.",
    "Our method is efficient, robust and outperforms the baseline.",
  ])("accepts: %s", (sentence) => {
    expect(body(`${words(40)} ${sentence} ${words(40)}`)).toEqual([]);
  });

  it("understands citation macros of the author", () => {
    expect(
      body(`${words(40)} Several studies have shown this~\\citeA{x}. ${words(40)}`),
    ).toEqual([]);
  });
});

describe("reference list", () => {
  const list = (items: string) => ({
    end: `\\begin{thebibliography}{9}\n${items}\n\\end{thebibliography}`,
  });
  const green = "\\bibitem{green2021} Green. Soil and water in small gardens. 2021.";

  it("reports a printed reference nobody cites, once, on its line", () => {
    expect(
      messages(paper(list(`${green}\n\\bibitem{b} Other. A different thing.`))),
    ).toEqual(['Reference "b" is never cited']);
    expect(
      messages(paper({ ...list(`${green}\n\\bibitem{b} B.`), body: "\\nocite{*}" })),
    ).toEqual([]);
  });

  it("finds repeated entries but not similar keys", () => {
    const cite = "\\cite{smith2020a,smith2020b}";
    const smith = (key: string, title: string) =>
      `\\bibitem{${key}} Smith. ${title}. 2020.`;
    expect(
      messages(
        paper({
          ...list(
            `${green}\n${smith("smith2020a", "On the planning of rounds")}\n${smith("smith2020b", "On the planning of rounds")}`,
          ),
          body: cite,
        }),
      ),
    ).toEqual(['"smith2020a" and "smith2020b" are the same reference']);
    expect(
      messages(
        paper({
          ...list(
            `${green}\n${smith("smith2020a", "First topic")}\n${smith("smith2020b", "Second topic")}`,
          ),
          body: cite,
        }),
      ),
    ).toEqual([]);
  });

  it("finds one work cited under two .bib keys", () => {
    const text = paper({ body: "\\cite{a,b}" });
    const title = "Watering plants in the right order";
    const run = (...bibliography: CitationEntry[]) =>
      messages(text, {}, { bibliography });
    expect(
      run(entry("a", { doi: "10.1/X" }), entry("b", { doi: "https://doi.org/10.1/x" })),
    ).toEqual(['"a" and "b" are the same work']);
    expect(
      run(
        entry("a", { title, author: "Green, A.", year: "2021" }),
        entry("b", { title: `${title}.`, author: "Green, A.", year: "2021" }),
      ),
    ).toEqual(['"a" and "b" are the same work']);
    // An uncited double in a shared .bib changes nothing in the paper.
    expect(run(entry("a", { doi: "10.1/x" }), entry("z", { doi: "10.1/x" }))).toEqual(
      [],
    );
    expect(
      run(
        entry("a", { title, author: "Green, A.", year: "2021" }),
        entry("b", { title, author: "Green, A.", year: "2023" }),
      ),
    ).toEqual([]);
  });

  it("mentions it when nothing cited is recent", () => {
    const keys = ["a", "b", "c", "d", "e"];
    const text = paper({ body: `\\cite{${keys.join(",")}}` });
    const old = keys.map((key) => entry(key, { year: "1999" }));
    expect(messages(text, {}, { bibliography: old })).toEqual([
      "The newest work cited is from 1999",
    ]);
    const recent = entry("a", { year: String(new Date().getFullYear()) });
    expect(messages(text, {}, { bibliography: [recent, ...old.slice(1)] })).toEqual([]);
  });
});

describe("addresses", () => {
  it.each([
    ["\\url{http:/a.org}", '"http:/a.org" has a mistyped beginning'],
    ["\\url{htps://a.org}", '"htps://a.org" has a mistyped beginning'],
    ["\\href{}{x}", "Empty address in \\href"],
    ["\\href{www.a.org}{x}", '"www.a.org" needs https:// to work as a link'],
    ["\\url{https://a.org/b c}", '"https://a.org/b c" contains a space'],
    [
      "\\url{https://example.com/tool}",
      '"https://example.com/tool" looks like a placeholder',
    ],
    ["\\doi{11.123/x}", '"11.123/x" is not a valid DOI'],
  ])("reports %s", (link, message) => {
    expect(body(link)).toEqual([message]);
  });

  it.each([
    "\\url{https://a.org/~x/b%20c?d=1&e=2#f}",
    "\\url{www.a.org}",
    "\\href{mailto:a@b.org}{mail}",
    "\\href{#section}{here}",
    "\\href{\\repo/tree}{code}",
    "\\href{files/data.csv}{data}",
    "\\doi{10.1145/1234567.8901}",
    "\\doi{https://doi.org/10.1145/12}",
    "The DOI 10.1145/1234567 is plain text.",
  ])("accepts %s", (link) => {
    expect(body(link)).toEqual([]);
  });
});
