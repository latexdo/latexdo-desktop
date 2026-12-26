/* What the small model gets to see of a paper or a message. */
import { titleWords } from "../reviewing/outcomes";

const stem = (word: string) =>
  word.length > 4 && /[^s]s$/.test(word) ? word.slice(0, -1) : word;

/** Words of any title: liking them says nothing. */
const saysNothing = new Set(
  "use used uses new study studies approach paper case based towards toward more not our you your this than but about between across under over when why which who all one two three und der die das les des une dans pour sur et la le de".split(
    " ",
  ),
);

export function paperClues(paper: {
  title: string;
  authors: readonly string[];
  venue: string;
  because: string;
}): string[] {
  return [
    "k:paper",
    `i:${paper.because.toLowerCase()}`,
    ...[...titleWords(paper.title)]
      .filter((word) => !saysNothing.has(word))
      .slice(0, 14)
      .map((word) => `w:${stem(word)}`),
    ...(paper.venue ? [`v:${paper.venue.toLowerCase().slice(0, 60)}`] : []),
    ...paper.authors.slice(0, 6).map((name) => `a:${name.toLowerCase()}`),
  ];
}

/** Where a message comes from and how serious it is; never what it says. */
export const messageClues = ({
  source,
  severity,
}: {
  source: string;
  severity: string;
}): string[] => [`s:${source}`, `s:${source}/${severity}`];

/** Below this, a kind of message is no longer worth a pop-up. */
export const unwanted = -0.35;
