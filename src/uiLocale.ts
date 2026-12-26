/**
 * The app is written in English, so its dates and numbers are too: "3 minutes
 * ago", not "il y a 3 minutes" beside English words. English systems keep their own
 * style (12/22 or 22/12, 3 pm or 15:00).
 */
export function uiLocale(language = globalThis.navigator?.language): string {
  return /^en\b/i.test(language ?? "") ? language! : "en-GB";
}
