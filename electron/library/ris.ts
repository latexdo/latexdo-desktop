// RIS export, for reference managers and word processors that read it.
import type { Item, ItemType } from "./types.js";

const risTypes: Record<ItemType, string> = {
  "article-journal": "JOUR",
  "paper-conference": "CPAPER",
  preprint: "UNPB",
  book: "BOOK",
  chapter: "CHAP",
  thesis: "THES",
  report: "RPRT",
  dataset: "DATA",
  webpage: "ELEC",
  manuscript: "MANSCPT",
  other: "GEN",
};

const roleTags = { author: "AU", editor: "A2", translator: "A4" } as const;

export function itemToRis(item: Item): string {
  const lines: string[] = [`TY  - ${risTypes[item.type]}`];
  const add = (tag: string, value: string | undefined) => {
    const clean = value?.replace(/\s*\n\s*/g, " ").trim();
    if (clean) lines.push(`${tag}  - ${clean}`);
  };
  for (const creator of item.creators) {
    add(
      roleTags[creator.role],
      creator.literal ?? [creator.family, creator.given].filter(Boolean).join(", "),
    );
  }
  add("TI", item.title);
  add(item.type === "book" ? "T3" : "T2", item.containerTitle);
  const [year, month, day] = item.date.split("-");
  add("PY", year);
  if (year) add("DA", `${year}/${month ?? ""}/${day ?? ""}/`);
  add("VL", item.volume);
  add("IS", item.issue);
  const [start, end] = item.pages.split("–");
  add("SP", start);
  add("EP", end);
  add("PB", item.publisher);
  add("CY", item.place);
  add("ET", item.edition);
  add("DO", item.doi);
  add("SN", item.isbn || item.issn);
  add("UR", item.url || (item.arxiv ? `https://arxiv.org/abs/${item.arxiv}` : ""));
  add("AB", item.abstract);
  add("LA", item.language);
  add("N1", item.note);
  if (item.arxiv) add("M3", `arXiv:${item.arxiv}`);
  if (item.pmid) add("AN", `PMID: ${item.pmid}`);
  add("ID", item.citationKey);
  for (const tag of item.tags) add("KW", tag);
  lines.push("ER  - ");
  return `${lines.join("\r\n")}\r\n`;
}
