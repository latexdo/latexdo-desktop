import { useEffect, useRef, useState } from "react";
import type { Environment } from "../../environments/environment";
import { getTourProgress, updateTourProgress } from "../core/DiscoveryStore";
import type { TourDefinition, TourStep } from "../core/TourTypes";
import { editorActivationTour } from "../tours/editorActivation";
import { environmentTours } from "../tours/environments";
import { detailTours, type DetailTour } from "../tours/details";
import { possibleSteps, shownDetail, TourOverlay } from "./TourOverlay";

const showAroundEvent = "latexdo:show-around";

/** Shows someone around where they are, also when they have seen it before. */
export function showAround(): void {
  window.dispatchEvent(new Event(showAroundEvent));
}

const nothing = () => {};

const quickTour = (environment: Environment): TourDefinition =>
  environment === "write" ? editorActivationTour : environmentTours[environment];

const isOver = ({ id, version }: TourDefinition) =>
  ["completed", "dismissed"].includes(getTourProgress(id, version).state);

const forget = ({ id, version }: TourDefinition) =>
  updateTourProgress({
    ...getTourProgress(id, version),
    state: "unseen",
    completedSteps: [],
  });

/** Nobody is asked anything in the middle of a word or of a line. */
const quietMs = 2000;

/**
 * The closer look at what someone has just put in, such as a paper to review.
 * It comes after the quick tour of the place, and only in a quiet moment.
 */
function useDetailTour(environment: Environment) {
  const [detail, setDetail] = useState<DetailTour | null>(null);
  useEffect(() => {
    setDetail(null);
    let busyAt = 0;
    const onBusy = () => (busyAt = Date.now());
    const look = () => {
      if (Date.now() - busyAt < quietMs || !isOver(quickTour(environment))) return;
      const next = detailTours[shownDetail() ?? ""];
      if (!next || next.environment !== environment || isOver(next)) return;
      if (document.querySelector('[aria-modal="true"], .tour-layer')) return;
      setDetail((current) => current ?? possibleSteps(next));
    };
    const timer = window.setInterval(look, 500);
    const signs = ["keydown", "pointerdown", "pointerup", "wheel"] as const;
    for (const sign of signs) window.addEventListener(sign, onBusy, true);
    return () => {
      window.clearInterval(timer);
      for (const sign of signs) window.removeEventListener(sign, onBusy, true);
    };
  }, [environment]);
  return [detail, () => setDetail(null)] as const;
}

/**
 * Two kinds: three things to know about each place, shown on the first visit,
 * and a closer look that is offered once there is something in it. The tour of
 * writing waits while someone visits another place, and goes on afterwards.
 */
export function Tours({
  environment,
  hasPaper,
  launchNonce,
  onPrepare,
  onRestore,
  onRevealStep,
  onNeedsPaper,
}: {
  environment: Environment;
  /** The tour of writing teaches on a real document, so it waits for one. */
  hasPaper: boolean;
  launchNonce: number;
  onPrepare: () => void;
  onRestore: () => void;
  onRevealStep: (step: TourStep) => void;
  onNeedsPaper: () => void;
}) {
  const [asked, setAsked] = useState({ write: 0, other: 0 });
  const [detail, endDetail] = useDetailTour(environment);
  const latest = useRef({ environment, hasPaper, onNeedsPaper });
  latest.current = { environment, hasPaper, onNeedsPaper };
  useEffect(() => {
    const onAsked = () => {
      const {
        environment: place,
        hasPaper: ready,
        onNeedsPaper: needs,
      } = latest.current;
      forget(quickTour(place));
      for (const detail of Object.values(detailTours))
        if (detail.environment === place) forget(detail);
      if (place === "write" && !ready) needs();
      const key = place === "write" ? "write" : "other";
      setAsked((current) => ({ ...current, [key]: current[key] + 1 }));
    };
    window.addEventListener(showAroundEvent, onAsked);
    return () => window.removeEventListener(showAroundEvent, onAsked);
  }, []);

  return (
    <>
      <TourOverlay
        tour={editorActivationTour}
        launchNonce={hasPaper ? launchNonce + asked.write : 0}
        // Who asks for it needs no invitation.
        invite={!asked.write}
        paused={environment !== "write"}
        onPrepare={onPrepare}
        onRestore={onRestore}
        onRevealStep={onRevealStep}
      />
      {environment === "write" ? null : (
        <TourOverlay
          key={environment}
          tour={environmentTours[environment]}
          launchNonce={1 + asked.other}
          invite={false}
          onPrepare={nothing}
          onRestore={nothing}
        />
      )}
      {detail?.environment === environment ? (
        <TourOverlay
          key={detail.id}
          tour={detail}
          launchNonce={1}
          onPrepare={environment === "write" ? onPrepare : nothing}
          onRestore={() => {
            endDetail();
            if (environment === "write") onRestore();
          }}
          onRevealStep={onRevealStep}
        />
      ) : null}
    </>
  );
}
