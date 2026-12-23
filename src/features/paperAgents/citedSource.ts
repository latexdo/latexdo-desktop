// Finds the text of a cited paper: the person's own PDF first, then an open
// copy on the web, then its abstract.

import type { Item } from "../../../electron/library/types";
import type { CitationEntry } from "../../latex/latexIndex";
import {
  lookupCrossrefByDoi,
  lookupOpenAlexByDoi,
  normalizeDoi,
  normalizeTitle,
  searchOpenAlexByTitle,
} from "../scholarly/scholarlyClient";
import { titleSimilarity } from "../scholarly/scholarlyMatching";
import type { ScholarlyPaper } from "../scholarly/scholarlyTypes";
import type { CitedSource } from "./claimCheck";
import { readPdfText } from "./pdfText";

export function arxivId(entry: CitationEntry): string {
  const places = [
    /arxiv/i.test(entry.archivePrefix ?? "") ? `arXiv:${entry.eprint ?? ""}` : "",
    entry.eprint && /^\d{4}\.\d{4,5}(?:v\d+)?$/.test(entry.eprint)
      ? `arXiv:${entry.eprint}`
      : "",
    entry.url,
    entry.doi,
    entry.journal,
    entry.howpublished,
    entry.note,
  ].join(" ");
  return (
    /arxiv(?:\.org\/(?:abs|pdf|html)\/|[:.\s]+(?:preprint\s+)?(?:arxiv:)?\s*)(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})/i.exec(
      places,
    )?.[1] ?? ""
  );
}

export function libraryItemFor(
  entry: CitationEntry,
  items: readonly Item[],
): Item | undefined {
  const doi = normalizeDoi(entry.doi);
  const title = normalizeTitle(entry.title);
  return items.find(
    (item) =>
      !item.deleted &&
      ((doi && normalizeDoi(item.doi) === doi) ||
        (title.length > 12 && normalizeTitle(item.title) === title)),
  );
}

async function records(entry: CitationEntry): Promise<ScholarlyPaper[]> {
  const doi = normalizeDoi(entry.doi);
  const title = entry.title ?? "";
  // Titles are compared: a wrong DOI must not bring another paper's text.
  const same = (papers: ScholarlyPaper[]) =>
    papers.filter((paper) => titleSimilarity(title, paper.title) >= 0.85);
  const found: ScholarlyPaper[] = [];
  if (doi) {
    for (const lookup of [lookupOpenAlexByDoi, lookupCrossrefByDoi])
      found.push(...same(await lookup(doi).catch(() => [])));
  }
  if (!found.some(({ abstract, pdfUrl }) => abstract || pdfUrl) && title.length > 12)
    found.push(...same(await searchOpenAlexByTitle(title).catch(() => [])));
  return found;
}

export async function readCitedSource(
  entry: CitationEntry,
  items: readonly Item[],
): Promise<CitedSource> {
  const item = libraryItemFor(entry, items);
  for (const attachment of item?.attachments ?? []) {
    if (attachment.kind === "link") continue;
    try {
      const pdf = await readPdfText(
        await window.latexdo.library.readPdf(item!.id, attachment.id),
      );
      const text = pdf.pages.join("\n\n");
      if (text.replace(/\s/g, "").length > 1500)
        return { coverage: "full", text, origin: "the PDF in your library" };
    } catch {
      // Moved, locked or scanned: look elsewhere.
    }
  }

  const arxiv = arxivId(entry) || item?.arxiv || "";
  const known = await records(entry);
  const urls = [
    ...(arxiv ? [`https://arxiv.org/pdf/${arxiv}`] : []),
    ...known.flatMap(({ pdfUrl }) => (pdfUrl ? [pdfUrl] : [])),
    ...(item?.attachments ?? []).flatMap(({ kind, url }) =>
      kind === "link" && url ? [url] : [],
    ),
  ];
  const paper = urls.length
    ? await window.latexdo
        .fetchPaperText([...new Set(urls)].slice(0, 5))
        .catch(() => null)
    : null;
  if (paper) {
    // The right paper names its title near the start.
    const title = normalizeTitle(entry.title).replace(/ /g, "");
    const start = normalizeTitle(paper.text.slice(0, 6000)).replace(/ /g, "");
    if (!title || start.includes(title.slice(0, 40)))
      return {
        coverage: "full",
        text: paper.text,
        origin: new URL(paper.url).hostname.replace(/^www\./, ""),
      };
  }

  const abstract =
    entry.abstract ||
    item?.abstract ||
    known.find((record) => record.abstract)?.abstract;
  return abstract && abstract.length > 80
    ? { coverage: "abstract", text: abstract, origin: "its abstract" }
    : { coverage: "none", text: "", origin: "" };
}
