/*
 * What the setup learns about someone's work: who they are among the people with
 * their name, and the topics the news will be about. Kept once the setup is done.
 */
import type { AuthorMatch } from "../../../electron/library/types";
import { changeWellbeing, wellbeingSettings } from "./wellbeingSettings";

export interface AboutYou {
  /** Who they said they are. */
  person: AuthorMatch | null;
  /** From the titles of their papers. */
  found: string[];
  typed: string[];
  /** Found, but sent away. */
  removed: string[];
}

export const nobodyYet: AboutYou = { person: null, found: [], typed: [], removed: [] };

export const sameTopic = (left: string, right: string) =>
  left.toLowerCase() === right.toLowerCase();

export const topicsOf = ({ found, typed }: AboutYou): string[] => [
  ...typed,
  ...found.filter((topic) => !typed.some((other) => sameTopic(other, topic))),
];

/** Another name is another person; what was typed by hand stays. */
export const forgetPerson = (about: AboutYou): AboutYou => ({
  ...nobodyYet,
  typed: about.typed,
});

export function keepTopics(about: AboutYou): void {
  const topics = topicsOf(about);
  if (!topics.length && !about.removed.length) return;
  const { interests, notInterested, avoid } = wellbeingSettings.get();
  const without = (list: string[], gone: string[]) =>
    list.filter((entry) => !gone.some((other) => sameTopic(other, entry)));
  changeWellbeing({
    interests: [...topics, ...without(interests, [...topics, ...about.removed])],
    notInterested: [
      ...without(notInterested, [...topics, ...about.removed]),
      ...about.removed,
    ],
    avoid: without(avoid, topics),
  });
}
