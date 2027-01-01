import { mergeOnlinePapers } from "../citations/citationAssistant";
import { searchCrossref, searchOpenAlex } from "../scholarly/scholarlyClient";

/** Real records for a search, from the indexes that answer. */
export async function searchIndexes(query: string) {
  const results = await Promise.allSettled([
    searchOpenAlex(query, { perProviderLimit: 10 }),
    searchCrossref(query, { perProviderLimit: 6 }),
  ]);
  const found = results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  if (!found.length) throw new Error("No scholarly index answered.");
  return mergeOnlinePapers(found, 14);
}
