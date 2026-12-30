/* LatexDo Lite: a second, tiny app for very old computers. */

const liteKey = "latexdo.lite";

export function liteIsOn(): boolean {
  try {
    return window.localStorage.getItem(liteKey) === "on";
  } catch {
    return false;
  }
}

/** Loads the window anew, so that nothing of the other app stays in memory. */
export function switchLite(on: boolean): void {
  if (on) window.localStorage.setItem(liteKey, "on");
  else window.localStorage.removeItem(liteKey);
  void window.latexdo.reloadWindow();
}

const gigabyte = 1024 ** 3;

export interface Computer {
  totalRamBytes: number;
  cpuCount: number;
}

/**
 * Whether the full LatexDo would be a struggle: 4 GB of memory or less, or two
 * processors without much memory. A little is always kept by the system, so
 * the memory it tells is below what was bought.
 */
export const isWeak = ({ totalRamBytes, cpuCount }: Computer): boolean =>
  totalRamBytes > 0 &&
  (totalRamBytes < 4.5 * gigabyte ||
    (cpuCount > 0 && cpuCount <= 2 && totalRamBytes < 8.5 * gigabyte));

/** "4 GB of memory and 2 processors" */
export const describeComputer = ({ totalRamBytes, cpuCount }: Computer): string =>
  `${Math.max(1, Math.round(totalRamBytes / gigabyte))} GB of memory and ${cpuCount} ${
    cpuCount === 1 ? "processor" : "processors"
  }`;

const answeredKey = "latexdo.lite.answered";

export function liteWasAnswered(): boolean {
  try {
    return window.localStorage.getItem(answeredKey) !== null;
  } catch {
    // It could not be remembered, and would come back every time.
    return true;
  }
}

export function answerLite(): void {
  try {
    window.localStorage.setItem(answeredKey, "yes");
  } catch {
    // Only asked again.
  }
}
