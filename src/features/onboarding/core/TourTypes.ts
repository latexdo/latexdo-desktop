import type { ProductEvent } from "./ProductEvents";

export type TourMode = "explain" | "demonstrate" | "user-action";

export interface TourDefinition {
  id: string;
  version: number;
  /** The invitation; a tour without one starts by itself. */
  title?: string;
  intro?: string;
  steps: TourStep[];
}

export interface TourStep {
  id: string;
  featureId: string;
  targetId: string;
  /** Area to highlight when the target control is not rendered. */
  fallbackTargetId?: string;
  /** Pressed before it is shown, by tour id, unless they are on already. */
  opens?: string[];
  title: string;
  body: string;
  mode: TourMode;
  /** Doing it goes on to the next step, like the button. */
  expectedEvent?: ProductEvent["type"];
}

export type TourRuntimeState =
  | "idle"
  | "preparing"
  | "showing"
  | "waiting-for-user"
  | "completed";
