/**
 * Replaces a shared text, touching only the part that differs, so other
 * people's cursors and edits elsewhere in the file stay where they are.
 */
export function replaceLiveText(text, content, origin) {
  const current = text.toString();
  if (current === content) return;
  const shorter = Math.min(current.length, content.length);
  let start = 0;
  while (start < shorter && current[start] === content[start]) start += 1;
  // Never cut a character made of two code units (an emoji) in half.
  if (/[\uD800-\uDBFF]/.test(current[start - 1] ?? "")) start -= 1;
  let end = 0;
  while (
    end < shorter - start &&
    current[current.length - 1 - end] === content[content.length - 1 - end]
  ) {
    end += 1;
  }
  if (/[\uDC00-\uDFFF]/.test(current[current.length - end] ?? "")) end -= 1;
  text.doc.transact(() => {
    text.delete(start, current.length - start - end);
    text.insert(start, content.slice(start, content.length - end));
  }, origin);
}
