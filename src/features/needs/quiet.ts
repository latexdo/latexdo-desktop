/*
 * Messages that went quiet get another chance now and then. Without one, nobody
 * could ever show that they want them again.
 */
import { saved } from "../wellbeing/saved";
import { messageClues, unwanted } from "./clues";
import { leaning } from "./learner";

const anotherChanceAfter = 7 * 24 * 60 * 60 * 1000;

type Message = Parameters<typeof messageClues>[0];

/** When each kind of message last popped up. */
export const lastPopups = saved<Readonly<Record<string, number>>>(
  "latexdo.lastPopups.v1",
  (stored) =>
    stored && typeof stored === "object" && !Array.isArray(stored)
      ? Object.fromEntries(
          Object.entries(stored).filter(([, at]) => typeof at === "number"),
        )
      : {},
);

const kindOf = ({ source, severity }: Message) => `${source}/${severity}`;

export const isQuiet = (message: Message) => leaning(messageClues(message)) <= unwanted;

/** Whether a message may pop up: it is not quiet, or has been for long enough. */
export function mayPopUpAgain(message: Message, now = Date.now()): boolean {
  if (!isQuiet(message)) return true;
  const last = lastPopups.get()[kindOf(message)] ?? 0;
  // A clock that was set back must not keep it quiet for ever.
  return now - last >= anotherChanceAfter || last > now;
}

export const poppedUp = (message: Message, now = Date.now()) =>
  lastPopups.set((all) => ({ ...all, [kindOf(message)]: now }));
