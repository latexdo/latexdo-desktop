/*
 * The papers a conference accepted, from its public pages: first its site on
 * conf.researchr.org, which lists them months before they are printed, then
 * Crossref, once the proceedings are out.
 *
 * Only the name and the year of the conference are asked for. The titles of the
 * papers someone reviewed are confidential: they are compared on this computer,
 * and never sent.
 */

export interface Venue {
  id: string;
  /** "International Conference on Software Engineering" */
  name: string;
  /** Its folder on conf.researchr.org, where it has one. */
  site?: string;
}

/** "ICSE" is the id, and what people call it. */
export const venues: readonly Venue[] = [
  {
    id: "ICSE",
    name: "International Conference on Software Engineering",
    site: "icse",
  },
  { id: "FSE", name: "Foundations of Software Engineering", site: "fse" },
  { id: "ASE", name: "Automated Software Engineering", site: "ase" },
  { id: "ISSTA", name: "Software Testing and Analysis", site: "issta" },
  { id: "ICST", name: "Software Testing, Verification and Validation", site: "icst" },
  { id: "ICSME", name: "Software Maintenance and Evolution", site: "icsme" },
  {
    id: "SANER",
    name: "Software Analysis, Evolution and Reengineering",
    site: "saner",
  },
  { id: "ICPC", name: "Program Comprehension", site: "icpc" },
  { id: "MSR", name: "Mining Software Repositories", site: "msr" },
  { id: "ESEM", name: "Empirical Software Engineering and Measurement", site: "esem" },
  {
    id: "EASE",
    name: "Evaluation and Assessment in Software Engineering",
    site: "ease",
  },
  {
    id: "MODELS",
    name: "Model Driven Engineering Languages and Systems",
    site: "models",
  },
  {
    id: "VLHCC",
    name: "Visual Languages and Human-Centric Computing",
    site: "vlhcc",
  },
  { id: "POPL", name: "Principles of Programming Languages", site: "POPL" },
  {
    id: "PLDI",
    name: "Programming Language Design and Implementation",
    site: "pldi",
  },
  { id: "CHI", name: "Human Factors in Computing Systems" },
  { id: "CSCW", name: "Computer-Supported Cooperative Work" },
  { id: "UIST", name: "User Interface Software and Technology" },
  { id: "CVPR", name: "Computer Vision and Pattern Recognition" },
  { id: "ICCV", name: "International Conference on Computer Vision" },
  { id: "KDD", name: "Knowledge Discovery and Data Mining" },
  { id: "SIGIR", name: "Research and Development in Information Retrieval" },
  { id: "WWW", name: "The Web Conference" },
  { id: "ICRA", name: "International Conference on Robotics and Automation" },
  { id: "IROS", name: "Intelligent Robots and Systems" },
  { id: "INFOCOM", name: "Computer Communications" },
  { id: "CCS", name: "Computer and Communications Security" },
];

export interface AcceptedPapers {
  titles: string[];
  /** Where a person can read the same list. */
  url: string;
}

type Get = (url: string) => Promise<Response>;

const maxPageBytes = 8 * 1024 * 1024;
/** Fewer than this is a program that is still being filled in. */
export const minProgram = 15;

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, name: string) => {
      if (name[0] !== "#") return entities[name.toLowerCase()] ?? entity;
      const code = /^#x/i.test(name)
        ? Number.parseInt(name.slice(2), 16)
        : Number.parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** The page of the main track, among the ones a conference's home links to. */
export function researchTrack(html: string, edition: string): string | null {
  const found = new Set(
    [...html.matchAll(/conf\.researchr\.org\/track\/([\w.-]+)\/([\w.-]+)/g)]
      .filter(([, folder]) => folder.toLowerCase() === edition.toLowerCase())
      .map(([, folder, track]) => `${folder}/${track}`),
  );
  const name = (track: string) => track.split("/")[1].slice(edition.length + 1);
  const wanted = [
    /^(?:popl-)?research(?:-(?:track|papers))?$/i,
    /^technical-(?:track|papers|research)$/i,
    /^(?:\w+---)?(?:technical|research)-(?:track|papers)$/i,
    /^papers$/i,
  ];
  for (const pattern of wanted) {
    const track = [...found].find((entry) => pattern.test(name(entry)));
    if (track) return `https://conf.researchr.org/track/${track}`;
  }
  return null;
}

/** The titles under "Accepted Papers"; none before a conference shows them. */
export function acceptedTitles(html: string): string[] {
  const start = html.indexOf('id="event-overview"');
  if (start < 0) return [];
  const end = html.indexOf("</table>", start);
  const list = html.slice(start, end < 0 ? undefined : end);
  return [
    ...new Set(
      [...list.matchAll(/<a\b[^>]*\bdata-event-modal="[^"]*"[^>]*>([^<]+)/g)]
        .map(([, title]) => plainText(title))
        .filter(Boolean),
    ),
  ];
}

async function page(get: Get, url: string): Promise<string> {
  const response = await get(url);
  if (response.status === 404) return "";
  if (!response.ok) throw new Error(`The conference site answered ${response.status}.`);
  const text = await response.text();
  if (text.length > maxPageBytes) throw new Error("The conference page is too large.");
  return text;
}

async function fromSite(
  get: Get,
  venue: Venue,
  year: number,
): Promise<AcceptedPapers | null> {
  if (!venue.site) return null;
  const edition = `${venue.site}-${year}`;
  const home = await page(get, `https://conf.researchr.org/home/${edition}`);
  const url = researchTrack(home, edition);
  if (!url) return null;
  const titles = acceptedTitles(await page(get, url));
  return titles.length >= minProgram ? { titles, url } : null;
}

const pageSize = 1000;
/** The largest conferences print about 4,000 papers. */
const maxPages = 6;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Crossref asks for a pause between searches, and says so with a 429. */
async function patiently(get: Get, url: string): Promise<Response> {
  for (let attempt = 1; ; attempt += 1) {
    const response = await get(url);
    if (response.status !== 429 || attempt === 3) return response;
    await wait(2_000 * attempt);
  }
}

async function fromProceedings(
  get: Get,
  venue: Venue,
  year: number,
): Promise<AcceptedPapers | null> {
  // Other conferences share the initials: the full name has to be there, too.
  const words = venue.name.toLowerCase().match(/[a-z]{4,}/g) ?? [];
  const titles = new Set<string>();
  for (let index = 0; index < maxPages; index += 1) {
    const url = new URL("https://api.crossref.org/works");
    url.search = new URLSearchParams({
      "query.container-title": `${venue.id} ${year} ${venue.name}`,
      filter: `type:proceedings-article,from-pub-date:${year}-01,until-pub-date:${year}-12`,
      select: "title,container-title",
      rows: String(pageSize),
      offset: String(index * pageSize),
    }).toString();
    const response = await patiently(get, url.href);
    if (!response.ok) throw new Error(`Crossref answered ${response.status}.`);
    const body = (await response.json()) as {
      message?: { items?: { title?: string[]; "container-title"?: string[] }[] };
    };
    const items = body.message?.items ?? [];
    let own = 0;
    for (const item of items) {
      const container = plainText(item["container-title"]?.[0] ?? "").toLowerCase();
      if (!words.every((word) => container.includes(word))) continue;
      own += 1;
      const title = plainText(item.title?.[0] ?? "");
      if (title) titles.add(title);
    }
    // The best matches come first: once they run out, that was all of them.
    if (items.length < pageSize || own < pageSize / 2) {
      return titles.size >= minProgram
        ? {
            titles: [...titles],
            url: `https://search.crossref.org/?q=${encodeURIComponent(`${venue.id} ${year}`)}`,
          }
        : null;
    }
    await wait(1_000);
  }
  // Part of a list would make an accepted paper look turned down.
  throw new Error("The list of this conference is too long to read.");
}

/** Null while the conference has not said which papers it accepted. */
export async function fetchAcceptedPapers(
  id: string,
  year: number,
  userAgent: string,
): Promise<AcceptedPapers | null> {
  const venue = venues.find((entry) => entry.id === id);
  if (!venue || !Number.isInteger(year) || year < 1990 || year > 2100)
    throw new Error("That conference is not one LatexDo can follow.");
  const get: Get = (url) =>
    fetch(url, {
      headers: { "User-Agent": userAgent },
      signal: AbortSignal.timeout(30_000),
    });
  let problem: unknown = null;
  for (const source of [fromSite, fromProceedings]) {
    try {
      const found = await source(get, venue, year);
      if (found) return found;
    } catch (error) {
      problem = error;
    }
  }
  // Unknown is not the same as not out yet.
  if (problem) throw problem;
  return null;
}
