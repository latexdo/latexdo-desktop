const smallWords = new Set(
  "a an and are as at by can do does for from how in into is it its of on or that the their to towards toward using via we what when with".split(
    " ",
  ),
);

/** The words that tell one title from another. */
export function titleWords(title: string): Set<string> {
  return new Set(
    (
      title
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu) ?? []
    ).filter((word) => !smallWords.has(word)),
  );
}
