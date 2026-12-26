import { Stamp } from "lucide-react";
import { useEffect, useRef } from "react";
import { loadNotificationMode, notify } from "../notifications/notifications";
import { saved } from "../wellbeing/saved";
import { hasPublisherTemplate } from "./publisherTemplate";

/** The projects that were asked about, by their id. */
export const stampOffers = saved("latexdo.stampOffers", (stored) =>
  Array.isArray(stored)
    ? stored.filter((id): id is string => typeof id === "string").slice(-100)
    : [],
);

/** Someone who never took it does not want to hear of it in every paper. */
const mostOffers = 3;
/** The hello and the news come first. */
const after = 25_000;

/**
 * A paper of one's own, not for a conference or a journal, may say what it was
 * made with. Asked once for a paper, and only a few times in all.
 */
export function StampOffer({
  ready,
  projectId,
  tex,
  isOn,
  turnOn,
}: {
  ready: boolean;
  projectId: string | null;
  /** The main file, once it is open. */
  tex: string | undefined;
  isOn: boolean;
  turnOn: () => void;
}) {
  const latest = useRef({ tex, turnOn });
  latest.current = { tex, turnOn };
  const canAsk = ready && !isOn && Boolean(projectId) && Boolean(tex?.trim());
  useEffect(() => {
    if (!canAsk || !projectId) return;
    const timer = window.setTimeout(() => {
      const asked = stampOffers.get();
      if (asked.includes(projectId) || asked.length >= mostOffers) return;
      if (loadNotificationMode() === "do-not-disturb") return;
      if (hasPublisherTemplate(latest.current.tex ?? "")) return;
      stampOffers.set([...asked, projectId]);
      notify("Add “Done in LatexDo”?", {
        severity: "info",
        source: "PDF",
        popup: true,
        icon: Stamp,
        detail: "No conference or journal template.",
        action: { label: "Add", run: () => latest.current.turnOn() },
      });
    }, after);
    return () => window.clearTimeout(timer);
  }, [canAsk, projectId]);
  return null;
}
