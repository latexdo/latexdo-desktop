import { useEffect, useRef, useState } from "react";
import type { Environment } from "../../environments/environment";
import { getTourProgress, updateTourProgress } from "../core/DiscoveryStore";
import type { TourStep } from "../core/TourTypes";
import { editorActivationTour } from "../tours/editorActivation";
import { environmentTours } from "../tours/environments";
import { TourOverlay } from "./TourOverlay";

const showAroundEvent = "latexdo:show-around";

/** Shows someone around where they are, also when they have seen it before. */
export function showAround(): void {
  window.dispatchEvent(new Event(showAroundEvent));
}

const nothing = () => {};

/**
 * The tour of writing, after the setup, and a short one on the first visit to
 * each other environment. The first waits meanwhile, and goes on afterwards.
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
  const latest = useRef({ environment, hasPaper, onNeedsPaper });
  latest.current = { environment, hasPaper, onNeedsPaper };
  useEffect(() => {
    const onAsked = () => {
      const {
        environment: place,
        hasPaper: ready,
        onNeedsPaper: needs,
      } = latest.current;
      const { id, version } =
        place === "write" ? editorActivationTour : environmentTours[place];
      updateTourProgress({
        ...getTourProgress(id, version),
        state: "unseen",
        completedSteps: [],
      });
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
    </>
  );
}
