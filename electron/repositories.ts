// The code repositories a paper names. Also used in the window: nothing of Node.

const repositoryPattern =
  /(?:https?:\/\/)?(?:www\.)?((?:github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)\/[\w.-]+\/[\w.-]+)/gi;
const ownCodePattern =
  /\b(?:our|the|all|source)\s+(?:source\s+)?(?:code|implementation|models?)\b|\bcode\b.{0,60}\b(?:available|released?|found)\b|\bavailable\s+at\b|\bwe\s+(?:release|open-source|publish)/i;

/** Links first: text often breaks an address over two lines. */
export function findRepositories(text: string, links: readonly string[]): string[] {
  const scores = new Map<string, { url: string; score: number }>();
  const add = (address: string, score: number) => {
    const url = `https://${address.replace(/[.,;:]+$/, "").replace(/\.git$/i, "")}`;
    // GitHub's own pages, not repositories.
    if (/github\.com\/(?:features|orgs|topics|sponsors|marketplace)\//i.test(url))
      return;
    const key = url.toLowerCase();
    const known = scores.get(key);
    if (known) known.score += score;
    else scores.set(key, { url, score });
  };
  for (const link of links) {
    for (const match of link.matchAll(repositoryPattern)) add(match[1]!, 2);
  }
  for (const match of text.matchAll(repositoryPattern)) {
    const before = text.slice(Math.max(0, match.index - 160), match.index);
    const early = match.index < 6000 ? 3 : 0;
    add(match[1]!, 1 + early + (ownCodePattern.test(before) ? 5 : 0));
  }
  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 20)
    .map(({ url }) => url);
}
