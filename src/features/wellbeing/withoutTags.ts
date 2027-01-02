/**
 * A title without its markup: "H<sub>2</sub>O" is "H2O". Repeated until nothing
 * changes, so no tag can be left over (CodeQL: incomplete multi-character sanitization).
 */
export function withoutTags(text: string): string {
  let before: string;
  do {
    before = text;
    text = text.replace(/<[^>]+>/g, "");
  } while (text !== before);
  return text;
}
