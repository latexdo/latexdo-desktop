/*
 * What someone works on, from the titles of the papers they wrote and keep: the
 * phrases that come back. It is worked out on this computer. The paper being
 * written is left out, since its title may not be public yet.
 */
import { saved } from "./saved";
import type { WellbeingSettings } from "./wellbeingSettings";

const glue = new Set(
  "a all an and are as at based be beyond by can do does for from how in into is it its new not of on or our over that the their this through to toward towards under using via vs we what when where which why with within without".split(
    " ",
  ),
);
const vague = new Set(
  "analysis approach approaches application applications assessment case challenges comparison comparative data design development effect effects empirical evaluation evaluating experience experiment exploring exploratory framework impact improving introduction investigating investigation large learned lessons literature mapping method methods model models novel paper performance perspective practical practice preliminary problem proposal research results review role scale state studies study survey system systems systematic task tasks technique techniques theory tool tools toward understanding use user users work".split(
    " ",
  ),
);

/** Vague alone, but the point of a phrase that they close: "code review". */
const closing =
  /^(?:models?|systems?|tools?|reviews?|analysis|design|development|evaluation|methods?|theory)$/;

/** The words of a title in runs that a phrase may be taken from. */
function runs(title: string): string[][] {
  return title
    .replace(/\$[^$]*\$|\\[a-z]+/gi, " ")
    .replace(/[{}]/g, "")
    .split(/[^\p{L}\p{N}\s+#'’-]+/u)
    .flatMap((part) => {
      const found: string[][] = [[]];
      for (const word of part.toLowerCase().split(/\s+/).filter(Boolean)) {
        if (glue.has(word) || /^\d+$/.test(word)) found.push([]);
        else found.at(-1)!.push(word);
      }
      return found;
    })
    .filter((run) => run.length > 1);
}

/** "models" and "model" are one word when phrases are counted. */
const stem = (word: string) =>
  word.length > 4 && /[^s]s$/.test(word) ? word.slice(0, -1) : word;

export interface TitleSource {
  title: string;
  /** Own papers say more about someone than papers they keep. */
  own: boolean;
}

export function findInterests(sources: readonly TitleSource[], most = 8): string[] {
  const phrases = new Map<
    string,
    { score: number; titles: number; forms: Map<string, number> }
  >();
  const seen = new Set<string>();
  for (const { title, own } of sources) {
    const key = title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const inTitle = new Set<string>();
    for (const run of runs(title)) {
      for (let length = 2; length <= 3; length += 1) {
        for (let at = 0; at + length <= run.length; at += 1) {
          const words = run.slice(at, at + length);
          if (words.every((word) => vague.has(word))) continue;
          // "study code review": a vague word may close a phrase, not open it.
          if (vague.has(words[0]) && words[0] !== "large") continue;
          if (vague.has(words.at(-1)!) && !closing.test(words.at(-1)!)) continue;
          const id = words.map(stem).join(" ");
          if (inTitle.has(id)) continue;
          inTitle.add(id);
          const entry = phrases.get(id) ?? { score: 0, titles: 0, forms: new Map() };
          entry.score += (own ? 3 : 1) * (length === 3 ? 1.25 : 1);
          entry.titles += 1;
          const form = words.join(" ");
          entry.forms.set(form, (entry.forms.get(form) ?? 0) + 1);
          phrases.set(id, entry);
        }
      }
    }
  }
  const ranked = [...phrases]
    .filter(([, entry]) => entry.titles > 1)
    .sort((a, b) => b[1].score - a[1].score || b[0].length - a[0].length);
  const chosen: { id: string; name: string }[] = [];
  for (const [id, entry] of ranked) {
    // "language model" says nothing more beside "large language model".
    if (chosen.some((other) => other.id.includes(id) || id.includes(other.id)))
      continue;
    const name = [...entry.forms].sort((a, b) => b[1] - a[1])[0][0];
    chosen.push({ id, name });
    if (chosen.length === most) break;
  }
  return chosen.map(({ name }) => name);
}

/** What was found last time, to show in Settings at once. */
export const foundInterests = saved("latexdo.interests.v1", (stored) =>
  Array.isArray(stored)
    ? stored.filter((entry): entry is string => typeof entry === "string")
    : [],
);

const same = (left: string, right: string) =>
  left.toLowerCase() === right.toLowerCase();

/** What to look for: their own words first, then what was found. */
export function activeInterests(
  settings: Pick<WellbeingSettings, "interests" | "notInterested">,
  found: readonly string[],
): string[] {
  const all = [...settings.interests];
  for (const entry of found) {
    if (!all.some((own) => same(own, entry))) all.push(entry);
  }
  return all.filter(
    (entry) => !settings.notInterested.some((other) => same(other, entry)),
  );
}
