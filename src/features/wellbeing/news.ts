/*
 * News for the person: new papers, citations, results of reviews. Kept until it
 * is read, also over a restart, and listed under the bell.
 */
import type { NewPaper } from "./paperAlerts";
import { saved } from "./saved";

export interface NewsItem {
  id: string;
  kind: "papers" | "citations" | "reviews";
  title: string;
  detail?: string;
  at: number;
  read: boolean;
  papers?: NewPaper[];
}

const kinds: readonly unknown[] = ["papers", "citations", "reviews"];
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
      // Yesterday's papers make room for today's.
      ...current.filter((other) => item.kind !== "papers" || other.kind !== "papers"),
    ].slice(0, maxNews),
  );
}

export const readAllNews = () => {
  if (news.get().some((item) => !item.read))
    news.set((current) => current.map((item) => ({ ...item, read: true })));
};

export const deleteNews = (id: string) =>
  news.set((current) => current.filter((item) => item.id !== id));

/** Papers shown once are not shown again. */
export const shownPapers = saved<readonly string[]>(
  "latexdo.shownPapers.v1",
  (stored) =>
    Array.isArray(stored)
      ? stored.filter((entry): entry is string => typeof entry === "string").slice(-600)
      : [],
);
