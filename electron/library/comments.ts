// Highlights and comments as a document: Markdown, or plain text.
import { creatorName, yearOf } from "./text.js";
import type { CommentFormat, Item } from "./types.js";

/** In reading order: by page, then down the page. */
export function sortedAnnotations(item: Pick<Item, "annotations">) {
  const top = (rects: Array<{ y: number }>) => rects[0]?.y ?? 0;
  return [...item.annotations].sort(
    (a, b) =>
      a.page - b.page ||
      top(a.rects) - top(b.rects) ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

export function commentsText(items: Item[], format: CommentFormat): string {
  const markdown = format === "markdown";
  return items
    .filter((item) => item.annotations.length)
    .map((item) => {
      const authors = item.creators
        .filter((creator) => creator.role === "author")
        .map(creatorName);
      const about = [
        authors.length > 6
          ? `${authors.slice(0, 6).join(", ")} et al.`
          : authors.join(", "),
        yearOf(item.date),
        item.containerTitle,
        item.doi ? `https://doi.org/${item.doi}` : item.url,
      ]
        .filter(Boolean)
        .join(" · ");
      const title = item.title || "Untitled";
      const entries = sortedAnnotations(item).map(({ page, quote, comment }) => {
        const lines = (value: string, prefix: string) =>
          value
            .split("\n")
            .map((line) => `${prefix}${line}`.trimEnd())
            .join("\n");
        if (markdown)
          return [`**Page ${page}**`, quote ? lines(quote, "> ") : "", comment]
            .filter(Boolean)
            .join("\n\n");
        return [
          `Page ${page}`,
          quote ? lines(`"${quote}"`, "  ") : "",
          comment ? lines(comment, "  ") : "",
        ]
          .filter(Boolean)
          .join("\n");
      });
      return [
        markdown ? `# ${title}` : `${title}\n${"=".repeat(Math.min(title.length, 78))}`,
        about,
        markdown ? `Citation key: \`${item.citationKey}\`` : `[${item.citationKey}]`,
        ...entries,
      ]
        .filter(Boolean)
        .join("\n\n");
    })
    .join(markdown ? "\n\n---\n\n" : "\n\n\n")
    .concat("\n");
}
