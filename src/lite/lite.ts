/* LatexDo Lite: a second, tiny app for very old computers (Developer Mode). */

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
