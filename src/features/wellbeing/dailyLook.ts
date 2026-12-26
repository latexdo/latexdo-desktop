/*
 * What LatexDo looks up for someone while it is open: their own papers, new
 * papers, and the conferences they reviewed for. Seldom, one after the other,
 * and silently when there is no connection.
 *
 * What is sent: their ORCID iD and their interests to OpenAlex, and the names
 * of conferences. Never text of a paper, a name or an address.
 */
import { checkOutcomes } from "../reviewing/outcomes";
import { activeInterests, findInterests, foundInterests } from "./interests";
import { paperClues } from "../needs/clues";
import { learned, leaning } from "../needs/learner";
import { addNews, passedOver, shownPapers } from "./news";
import { fetchOwnPapers, newCitations, ownPapers } from "./ownPapers";
import { findNewPapers, paperKey } from "./paperAlerts";
import { announceReviewNews } from "./reviewNews";
import { saved } from "./saved";
import { wellbeingSettings } from "./wellbeingSettings";

const hour = 60 * 60 * 1000;
const day = 24 * hour;

interface LookTimes {
  papers: number;
  /** The last try, so that a refusal is not answered with another question. */
  tried: number;
}

export const lookTimes = saved<LookTimes>("latexdo.lookTimes.v1", (stored) => {
  const from = stored as Partial<LookTimes> | null;
  return {
    papers: typeof from?.papers === "number" ? from.papers : 0,
    tried: typeof from?.tried === "number" ? from.tried : 0,
  };
});

export interface Person {
  orcid: string;
  /** Titles read from their ORCID record. */
  papers: readonly { title: string; doi?: string }[];
}

interface KnownPaper {
  title: string;
  doi: string;
}

async function libraryPapers(): Promise<KnownPaper[]> {
  if (window.latexdo.runtime === "browser" || !window.latexdo.library) return [];
  const snapshot = await window.latexdo.library.snapshot().catch(() => null);
  return (snapshot?.items ?? [])
    .filter((item) => !item.deleted)
    .map(({ title, doi }) => ({ title, doi }));
}

/** Once a week is enough for citations: they come slowly. */
async function lookAtOwnPapers(person: Person, now: number): Promise<void> {
  if (!person.orcid) return;
  const before = ownPapers.get();
  const same = before?.orcid === person.orcid;
  if (same && now - before.at < 7 * day) return;
  const papers = await fetchOwnPapers(person.orcid);
  const gain = same ? newCitations(before.papers, papers) : null;
  ownPapers.set({ orcid: person.orcid, at: now, papers, gained: gain?.gained ?? 0 });
  if (gain && wellbeingSettings.get().citations)
    addNews({
      kind: "citations",
      title: `${gain.gained} new ${gain.gained === 1 ? "citation" : "citations"} of your papers`,
      detail: gain.title,
      at: now,
    });
}

/** Works out the interests again, from what is known on this computer. */
export async function refreshInterests(person: Person): Promise<{
  interests: string[];
  own: KnownPaper[];
  library: KnownPaper[];
}> {
  const own = [
    ...person.papers.map(({ title, doi }) => ({ title, doi: doi ?? "" })),
    ...(person.orcid && ownPapers.get()?.orcid === person.orcid
      ? ownPapers.get()!.papers
      : []),
  ];
  const library = await libraryPapers();
  const found = findInterests([
    ...own.map(({ title }) => ({ title, own: true })),
    ...library.map(({ title }) => ({ title, own: false })),
  ]);
  if (JSON.stringify(found) !== JSON.stringify(foundInterests.get()))
    foundInterests.set(found);
  return { interests: activeInterests(wellbeingSettings.get(), found), own, library };
}

async function lookForPapers(
  person: Person,
  now: number,
  force: boolean,
): Promise<number> {
  const settings = wellbeingSettings.get();
  const { interests, own, library } = await refreshInterests(person);
  if ((!settings.papers && !force) || !interests.length) return 0;
  // A little less than a day: opened at nine, then at half past eight.
  const between = settings.papersEvery === "week" ? 6.8 * day : 0.8 * day;
  if (!force && now - lookTimes.get().papers < between) return 0;
  const shown = shownPapers.get();
  const known = new Set([
    ...shown,
    ...[...own, ...library].flatMap(({ title, doi }) =>
      [title, doi].filter(Boolean).map(paperKey),
    ),
  ]);
  const papers = await findNewPapers(
    {
      interests,
      titles: [...own, ...library].map(({ title }) => title),
      known,
      avoid: settings.avoid,
      leaning: (paper) => leaning(paperClues(paper), learned.get()),
    },
    settings.papersCount,
    now,
  );
  lookTimes.set((times) => ({ ...times, papers: now }));
  if (!papers.length) return 0;
  shownPapers.set((current) => [
    ...current,
    ...papers.flatMap(({ title, doi }) => [title, doi].filter(Boolean).map(paperKey)),
  ]);
  passedOver();
  addNews({
    kind: "papers",
    title:
      papers.length === 1
        ? "A new paper for you"
        : `${papers.length} new papers for you`,
    at: now,
    papers,
  });
  return papers.length;
}

let looking: Promise<number> | null = null;

/** Resolves to how many new papers there are. `force` is a person asking. */
export function dailyLook(
  person: Person,
  { force = false, now = Date.now() }: { force?: boolean; now?: number } = {},
): Promise<number> {
  looking ??= (async () => {
    if (!force && now - lookTimes.get().tried < hour && now >= lookTimes.get().tried)
      return 0;
    lookTimes.set((times) => ({ ...times, tried: now }));
    if (navigator.onLine === false) {
      if (force) throw new Error("You are offline.");
      return 0;
    }
    const settings = wellbeingSettings.get();
    // Each on its own: one service being away does not hide the others.
    if (settings.citations || settings.papers)
      await lookAtOwnPapers(person, now).catch(() => undefined);
    if (settings.reviews)
      await checkOutcomes().then(
        (items) => items.forEach(announceReviewNews),
        () => undefined,
      );
    return lookForPapers(person, now, force);
  })().finally(() => {
    looking = null;
  });
  return looking;
}
