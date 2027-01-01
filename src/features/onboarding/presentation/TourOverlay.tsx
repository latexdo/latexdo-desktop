import React from "react";
import { Sparkles, X } from "lucide-react";
import {
  getTourProgress,
  markFeatureDiscovery,
  recordOnboardingAnalytics,
  updateTourProgress,
} from "../core/DiscoveryStore";
import { subscribeProductEvents, type ProductEvent } from "../core/ProductEvents";
import type { TourDefinition, TourRuntimeState, TourStep } from "../core/TourTypes";
import { useEscape } from "../../../useEscape";
import { placeBubble, type TargetRect } from "./placeBubble";
import "./TourOverlay.css";

interface TourOverlayProps {
  tour: TourDefinition;
  launchNonce: number;
  /** Asks first. Without, it starts at once. */
  invite?: boolean;
  /** Waits, unseen, and goes on where it was. */
  paused?: boolean;
  onPrepare: () => void;
  onRevealStep?: (step: TourStep) => void;
  onRestore: () => void;
}

function targetElements(step: TourStep): HTMLElement[][] {
  return [step.targetId, step.fallbackTargetId]
    .filter((id): id is string => Boolean(id))
    .map((id) =>
      Array.from(document.querySelectorAll<HTMLElement>(`[data-tour-id="${id}"]`)),
    );
}

function isRendered(element: HTMLElement): boolean {
  const bounds = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  return (
    bounds.width > 0 &&
    bounds.height > 0 &&
    style.visibility !== "hidden" &&
    style.display !== "none"
  );
}

/** The part of the element that is really visible: inside the window and
 * not clipped by a scrolling ancestor such as an overflowing toolbar. */
function visibleRect(element: HTMLElement): TargetRect | null {
  if (!isRendered(element)) return null;
  const bounds = element.getBoundingClientRect();
  let top = Math.max(bounds.top, 0);
  let left = Math.max(bounds.left, 0);
  let bottom = Math.min(bounds.bottom, window.innerHeight);
  let right = Math.min(bounds.right, window.innerWidth);
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const style = window.getComputedStyle(parent);
    if (style.overflowX === "visible" && style.overflowY === "visible") continue;
    const clip = parent.getBoundingClientRect();
    top = Math.max(top, clip.top);
    left = Math.max(left, clip.left);
    bottom = Math.min(bottom, clip.bottom);
    right = Math.min(right, clip.right);
  }
  if (right - left < 8 || bottom - top < 8) return null;
  return { top, left, width: right - left, height: bottom - top };
}

function isOnScreen(element: HTMLElement): boolean {
  return visibleRect(element) !== null;
}

/** The step's control, or its fallback area when the control is not rendered. */
function findTarget(
  step: TourStep,
  accepts: (element: HTMLElement) => boolean,
): HTMLElement | null {
  for (const candidates of targetElements(step)) {
    const match = candidates.find(accepts);
    if (match) return match;
  }
  return null;
}

function rectForStep(step: TourStep): TargetRect | null {
  const element = findTarget(step, isOnScreen);
  return element ? visibleRect(element) : null;
}

/** Scrolls the step's control into view, e.g. inside an overflowing toolbar. */
function scrollStepIntoView(step: TourStep): void {
  findTarget(step, isRendered)?.scrollIntoView?.({
    block: "nearest",
    inline: "nearest",
  });
}

/** Presses what has to be open for the step, such as its tab. */
function openStep(step: TourStep): void {
  for (const id of step.opens ?? []) {
    const button = Array.from(
      document.querySelectorAll<HTMLElement>(`[data-tour-id="${id}"]`),
    ).find((element) => !element.closest("[inert]"));
    const on =
      button?.getAttribute("aria-selected") ?? button?.getAttribute("aria-pressed");
    if (on !== "true") button?.click();
  }
}

/** The part that offers a closer look and is on screen, by the name of its tour. */
export function shownDetail(): string | undefined {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-detail-tour]")).find(
    isOnScreen,
  )?.dataset.detailTour;
}

/** Without the steps about something this window does not have. */
export function possibleSteps<T extends TourDefinition>(tour: T): T {
  return {
    ...tour,
    steps: tour.steps.filter((step) =>
      targetElements(step).some(({ length }) => length),
    ),
  };
}

function stepMatchesEvent(step: TourStep, event: ProductEvent): boolean {
  return step.expectedEvent === event.type;
}

export const TourOverlay: React.FC<TourOverlayProps> = ({
  tour,
  launchNonce,
  invite = true,
  paused = false,
  onPrepare,
  onRestore,
  onRevealStep,
}) => {
  const [runtimeState, setRuntimeState] = React.useState<TourRuntimeState>("idle");
  const [visible, setVisible] = React.useState(false);
  const [currentStepIndex, setCurrentStepIndex] = React.useState(0);
  const [targetRect, setTargetRect] = React.useState<TargetRect | null>(null);
  const [startedAt, setStartedAt] = React.useState(0);
  const [attemptCount, setAttemptCount] = React.useState(0);
  const shownStepRef = React.useRef<string | null>(null);
  const currentStep = tour.steps[currentStepIndex];
  const transitionTimerRef = React.useRef<number | undefined>(undefined);
  /** The last step that was left: an event can arrive twice. */
  const leftStepRef = React.useRef(-1);
  const bubbleRef = React.useRef<HTMLElement>(null);
  const [bubbleSize, setBubbleSize] = React.useState({ width: 280, height: 140 });
  const revealRef = React.useRef(onRevealStep);
  revealRef.current = onRevealStep;
  const inviteRef = React.useRef(invite);
  inviteRef.current = invite;
  const startRef = React.useRef(() => {});

  React.useEffect(
    () => () => {
      window.clearTimeout(transitionTimerRef.current);
    },
    [],
  );

  React.useEffect(() => {
    if (paused || !visible || runtimeState !== "waiting-for-user" || !currentStep)
      return;
    openStep(currentStep);
    revealRef.current?.(currentStep);
    // Once the revealed panel has rendered, bring the control on screen.
    const timer = window.setTimeout(() => {
      scrollStepIntoView(currentStep);
      setTargetRect(rectForStep(currentStep));
    }, 60);
    return () => window.clearTimeout(timer);
  }, [currentStep, paused, runtimeState, visible]);

  const updateTargetRect = React.useCallback(() => {
    if (!currentStep) {
      setTargetRect(null);
      return;
    }
    const next = rectForStep(currentStep);
    setTargetRect((current) =>
      current &&
      next &&
      (["top", "left", "width", "height"] as const).every(
        (side) => current[side] === next[side],
      )
        ? current
        : next,
    );
  }, [currentStep]);

  React.useEffect(() => {
    if (launchNonce <= 0) return;
    const progress = getTourProgress(tour.id, tour.version);
    if (progress.state === "completed" || progress.state === "dismissed") return;
    const timer = window.setTimeout(() => {
      setVisible(true);
      updateTourProgress({
        ...progress,
        state: "introduced",
      });
      if (inviteRef.current) setRuntimeState("showing");
      else startRef.current();
    }, 650);
    return () => window.clearTimeout(timer);
  }, [launchNonce, tour.id, tour.version]);

  React.useEffect(() => {
    if (paused || !visible || runtimeState === "showing" || runtimeState === "idle")
      return;
    updateTargetRect();
    const onResize = () => updateTargetRect();
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    const timer = window.setInterval(updateTargetRect, 500);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
      window.clearInterval(timer);
    };
  }, [paused, runtimeState, updateTargetRect, visible]);

  React.useEffect(() => {
    if (!visible || runtimeState !== "waiting-for-user" || !currentStep) return;
    const shownStepKey = `${tour.id}:${tour.version}:${currentStep.id}`;
    if (shownStepRef.current === shownStepKey) return;
    shownStepRef.current = shownStepKey;
    const progress = getTourProgress(tour.id, tour.version);
    updateTourProgress({
      ...progress,
      state: "started",
    });
    markFeatureDiscovery(currentStep.featureId, "introduced");
    recordOnboardingAnalytics({
      type: "tour_step_shown",
      tourId: tour.id,
      tourVersion: tour.version,
      stepId: currentStep.id,
      featureId: currentStep.featureId,
      attemptCount,
    });
  }, [attemptCount, currentStep, runtimeState, tour.id, tour.version, visible]);

  React.useEffect(() => {
    if (runtimeState !== "waiting-for-user" || !currentStep?.expectedEvent) return;
    return subscribeProductEvents((event) => {
      if (!stepMatchesEvent(currentStep, event)) return;
      completeStep("event");
    });
    // completeStep intentionally reads current runtime state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStep, runtimeState]);

  const startTour = () => {
    window.clearTimeout(transitionTimerRef.current);
    setRuntimeState("preparing");
    onPrepare();
    shownStepRef.current = null;
    setCurrentStepIndex(0);
    setStartedAt(Date.now());
    setAttemptCount(1);
    leftStepRef.current = -1;
    transitionTimerRef.current = window.setTimeout(() => {
      setRuntimeState("waiting-for-user");
      updateTargetRect();
      recordOnboardingAnalytics({
        type: "tour_step_started",
        tourId: tour.id,
        tourVersion: tour.version,
        stepId: tour.steps[0]?.id,
        featureId: tour.steps[0]?.featureId,
        attemptCount: 1,
      });
    }, 80);
  };

  startRef.current = startTour;

  const completeTour = (completionMethod: "manual" | "skip") => {
    window.clearTimeout(transitionTimerRef.current);
    const progress = getTourProgress(tour.id, tour.version);
    updateTourProgress({
      ...progress,
      state: completionMethod === "skip" ? "dismissed" : "completed",
    });
    recordOnboardingAnalytics({
      type: completionMethod === "skip" ? "tour_dismissed" : "tour_completed",
      tourId: tour.id,
      tourVersion: tour.version,
      elapsedMs: Date.now() - startedAt,
      completionMethod,
    });
    setRuntimeState("completed");
    setVisible(false);
    onRestore();
  };

  const completeStep = (completionMethod: "event" | "manual") => {
    if (runtimeState !== "waiting-for-user") return;
    if (leftStepRef.current >= currentStepIndex) return;
    leftStepRef.current = currentStepIndex;
    if (currentStep) {
      const progress = getTourProgress(tour.id, tour.version);
      updateTourProgress({
        ...progress,
        state: "started",
        completedSteps: Array.from(
          new Set([...progress.completedSteps, currentStep.id]),
        ),
      });
      markFeatureDiscovery(
        currentStep.featureId,
        completionMethod === "event" ? "mastered" : "tried",
      );
      recordOnboardingAnalytics({
        type: "tour_step_succeeded",
        tourId: tour.id,
        tourVersion: tour.version,
        stepId: currentStep.id,
        featureId: currentStep.featureId,
        elapsedMs: Date.now() - startedAt,
        attemptCount,
        completionMethod,
      });
    }
    if (currentStepIndex >= tour.steps.length - 1) {
      completeTour("manual");
      return;
    }
    setCurrentStepIndex(currentStepIndex + 1);
    setAttemptCount((count) => count + 1);
  };

  const abandonTour = () => completeTour("skip");

  useEscape(visible && !paused && abandonTour, { shared: true });

  React.useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    if (!bubble?.offsetHeight) return;
    const { offsetWidth: width, offsetHeight: height } = bubble;
    setBubbleSize((size) =>
      size.width === width && size.height === height ? size : { width, height },
    );
  }, [currentStep, paused, runtimeState]);

  // Whoever uses the keyboard is at the button, and back where they were after
  // it. A text that is being written in keeps the keyboard.
  const nextRef = React.useRef<HTMLButtonElement>(null);
  const touring = visible && !paused && runtimeState === "waiting-for-user";
  React.useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!touring || before?.matches("input, textarea, [contenteditable]")) return;
    const next = nextRef.current;
    next?.focus({ preventScroll: true });
    return () => {
      const now = document.activeElement;
      if (now === document.body || now === next || !now) before?.focus?.();
    };
  }, [touring]);

  if (!visible || paused) return null;

  if (runtimeState === "showing") {
    return (
      <div className="tour-prompt-backdrop" role="presentation">
        <section
          className="tour-prompt"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tour-prompt-title"
        >
          <Sparkles size={44} strokeWidth={1.4} aria-hidden="true" />
          <h2 id="tour-prompt-title">{tour.title}</h2>
          <p>{tour.intro}</p>
          <div className="tour-prompt-actions">
            <button
              type="button"
              className="tour-primary"
              autoFocus
              onClick={startTour}
            >
              Continue
            </button>
            <button type="button" className="tour-secondary" onClick={abandonTour}>
              Not Now
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (runtimeState !== "waiting-for-user")
    return (
      <div className="tour-layer" role="presentation">
        <div className="tour-scrim" />
      </div>
    );

  // A button needs some air around it; a whole part of the window has its own.
  const room = targetRect && targetRect.height < 120 ? 4 : 0;
  const last = currentStepIndex >= tour.steps.length - 1;
  const place = placeBubble(targetRect, bubbleSize, {
    width: window.innerWidth,
    height: window.innerHeight,
  });
  return (
    <div className="tour-layer" role="presentation">
      {targetRect ? (
        <div
          className="tour-spotlight"
          style={{
            top: targetRect.top - room,
            left: targetRect.left - room,
            width: targetRect.width + room * 2,
            height: targetRect.height + room * 2,
          }}
        />
      ) : (
        <div className="tour-scrim" />
      )}
      <section
        ref={bubbleRef}
        className="tour-bubble"
        data-side={place.side}
        style={
          {
            top: place.top,
            left: place.left,
            "--tour-arrow": `${place.arrow}px`,
          } as React.CSSProperties
        }
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-step-title"
        aria-describedby="tour-step-body"
      >
        <button
          type="button"
          className="tour-close"
          onClick={abandonTour}
          title="Close (Escape)"
          aria-label="Close tour"
        >
          <X size={15} />
        </button>
        <div aria-live="polite">
          <h2 id="tour-step-title">{currentStep?.title}</h2>
          <p id="tour-step-body">{currentStep?.body}</p>
        </div>
        <footer>
          <span
            className="tour-dots"
            role="img"
            aria-label={`${currentStepIndex + 1} of ${tour.steps.length}`}
          >
            {tour.steps.map((step, index) => (
              <i key={step.id} className={index === currentStepIndex ? "now" : ""} />
            ))}
          </span>
          <button
            type="button"
            ref={nextRef}
            className="tour-primary"
            onClick={() => completeStep("manual")}
          >
            {last ? "Done" : "Next"}
          </button>
        </footer>
      </section>
    </div>
  );
};
