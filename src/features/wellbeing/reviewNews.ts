import type { VenueNews } from "../reviewing/outcomes";
import { requestReview } from "../reviewing/reviewRequest";
import { setEnvironment } from "../environments/environment";
import { addNews } from "./news";

export function reviewNewsText(item: VenueNews): { title: string; detail: string } {
  return {
    title: `${item.venue} ${item.year}: ${item.accepted} of the ${item.reviewed} ${
      item.reviewed === 1 ? "paper" : "papers"
    } you reviewed ${item.accepted === 1 ? "was" : "were"} accepted`,
    detail: `${item.program.toLocaleString("en-US")} papers accepted in all`,
  };
}

export function openReviewOverview(): void {
  requestReview({});
  setEnvironment("review");
}

/** The card in the corner shows it at once, and the bell keeps it. */
export function announceReviewNews(item: VenueNews): void {
  addNews({ kind: "reviews", ...reviewNewsText(item), at: Date.now() });
}
