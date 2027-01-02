/*
 * News for the person: new papers and citations. Kept until it
 * is read, also over a restart, and listed under the bell.
 */
import { paperClues } from "../needs/clues";
import { checkGuess, learned, learnFrom, leaning } from "../needs/learner";
import type { NewPaper } from "./paperAlerts";
import { saved } from "./saved";

export interface NewsItem {
  id: string;
  kind: "papers" | "citations";
  title: string;
  detail?: string;
  at: number;
  read: boolean;
  papers?: NewPaper[];
}

const kinds: readonly unknown[] = ["papers", "citations"];
const maxNews = 30;

function readItem(value: unknown): NewsItem[] {
  const item = value as NewsItem | null;
  if (
    !item ||
    typeof item.id !== "string" ||
    typeof item.title !== "string" ||
    typeof item.at !== "number" ||
    !kinds.includes(item.kind)
  )
    return [];
  const papers = Array.isArray(item.papers)
    ? item.papers.filter(
        (paper) =>
          typeof paper?.title === "string" &&
          typeof paper.url === "string" &&
          Array.isArray(paper.authors),
      )
    : undefined;
  return [{ ...item, read: item.read === true, papers }];
}

export const news = saved<readonly NewsItem[]>("latexdo.news.v1", (stored) =>
  Array.isArray(stored) ? stored.flatMap(readItem).slice(0, maxNews) : [],
);

export function addNews(item: Omit<NewsItem, "id" | "read">): void {
  news.set((current) =>
    [
      { ...item, id: `${item.kind}-${item.at}-${current.length}`, read: false },
      // Yesterday's papers make room for today's, once they were seen.
      ...current.filter(
        (other) => item.kind !== "papers" || other.kind !== "papers" || !other.read,
      ),
    ].slice(0, maxNews),
  );
}

export const readAllNews = () => {
  if (news.get().some((item) => !item.read))
    news.set((current) => current.map((item) => ({ ...item, read: true })));
};

export const deleteNews = (id: string) =>
  news.set((current) => current.filter((item) => item.id !== id));

/** Papers that nobody has seen yet. */
export const papersWait = () =>
  news.get().some(({ kind, read }) => kind === "papers" && !read);

/** Papers shown once are not shown again. */
export const shownPapers = saved<readonly string[]>(
  "latexdo.shownPapers.v1",
  (stored) =>
    Array.isArray(stored)
      ? stored.filter((entry): entry is string => typeof entry === "string").slice(-600)
      : [],
);

/** What someone did with a paper: LatexDo remembers what it says about them. */
export function markPaper(paper: NewPaper, sign: "opened" | "saved" | "not-for-me") {
  const clues = paperClues(paper);
  const liked = sign !== "not-for-me";
  // The first sign only: after it, the answer is known.
  if (!paper.used) checkGuess(clues, liked);
  learnFrom(clues, liked, sign === "opened" ? 1 : 2);
  news.set((current) =>
    current.flatMap((item) => {
      if (!item.papers?.some(({ id }) => id === paper.id)) return [item];
      const papers = item.papers
        .filter(({ id }) => sign !== "not-for-me" || id !== paper.id)
        .map((other) => (other.id === paper.id ? { ...other, used: true } : other));
      return papers.length ? [{ ...item, papers }] : [];
    }),
  );
}

/** Seen and left alone: a weak sign, but a sign. */
export function passedOver(items: readonly NewsItem[] = news.get()): void {
  for (const item of items)
    if (item.read)
      for (const paper of item.papers ?? [])
        if (!paper.used) learnFrom(paperClues(paper), false, 0.25);
}

const kindClue = (kind: NewsItem["kind"]) => [`n:${kind}`];

/** The person went to it from its popup, or sent the popup away. */
export const learnKind = (kind: NewsItem["kind"], liked: boolean) =>
  learnFrom(kindClue(kind), liked, liked ? 1 : 0.5);

/** What is waited for longest first, then what this person goes to. */
const waitedFor = { citations: 0.6, papers: 0.4 };

export const byNeed = (items: readonly NewsItem[], from = learned.get()) =>
  [...items].sort((left, right) => {
    const need = (item: NewsItem) =>
      waitedFor[item.kind] + leaning(kindClue(item.kind), from);
    return need(right) - need(left) || right.at - left.at;
  });
