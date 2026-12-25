/**
 * The lines an edit really changes. A one-sentence edit arrives as two whole
 * files: showing their first lines would ask for approval of a change that is
 * not on screen.
 */
export function changedLines(
  before: string,
  after: string,
): { before: string; after: string; line: number } {
  const old = before.split(/\r?\n/);
  const next = after.split(/\r?\n/);
  const shortest = Math.min(old.length, next.length);
  let start = 0;
  while (start < shortest && old[start] === next[start]) start++;
  let end = 0;
  while (
    end < shortest - start &&
    old[old.length - 1 - end] === next[next.length - 1 - end]
  )
    end++;
  return {
    before: old.slice(start, old.length - end).join("\n"),
    after: next.slice(start, next.length - end).join("\n"),
    line: start + 1,
  };
}
