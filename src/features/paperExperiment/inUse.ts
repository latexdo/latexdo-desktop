/*
 * One window reads one paper's code at a time: the folder it is downloaded to
 * is thrown away as soon as another begins. Whoever uses it says so here.
 */
export type CodeUser = "experiment" | "checker";

let user: CodeUser | null = null;

export const codeUser = () => user;

/** What gives it back, or null while the other one has it. */
export function takeCode(next: CodeUser): (() => void) | null {
  if (user) return null;
  user = next;
  let mine = true;
  return () => {
    if (mine) user = null;
    mine = false;
  };
}
