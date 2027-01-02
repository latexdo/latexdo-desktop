// The night's work. The assistant reads and proposes; a card is only made when
// - a quoted passage is really in the cited text,
// - a second reading of the whole cited paper agrees with the first,
// - that passage, read alone, proves the sentence wrong,
// - a corrected sentence passes `rewriteProblem` and is then itself checked,
// - a paper exists in a scholarly index.
// Everything else is reported as a gap, never as a result.

import type { LinkedResultsRunOutcome } from "../../../electron/linkedResultsRun";
import type { PaperSource } from "../../checks/paperSource";
import { paperLineOrigin } from "../../checks/paperSource";
import { viewPaper } from "../../checks/paperView";
import type { CitationEntry } from "../../latex/latexIndex";
import {
  citationVerificationLabel,
  type CitationVerification,
} from "../citations/citationVerification";
import {
  AgentStopped,
  askForJson,
  realQuote,
  field,
  untrusted,
  type AgentRun,
} from "../paperAgents/agentTools";
import {
  checkClaims,
  collectClaims,
  type CheckedClaim,
  type CitationClaim,
  type CitedSource,
} from "../paperAgents/claimCheck";
import { describePaper, findReferences } from "../paperAgents/referenceFinder";
import { titleSimilarity } from "../scholarly/scholarlyMatching";
import type { ScholarlyPaper } from "../scholarly/scholarlyTypes";
import {
  lineOfQuote,
  replaceOnce,
  rewriteProblem,
  unknownNumbers,
  withDoi,
  withKeys,
} from "./guards";
import type { Night, NightCard, NightTask, NightTaskState } from "./night";

type NewCard = NightCard extends infer Card
  ? Card extends NightCard
    ? Omit<Card, "id">
    : never
  : never;

export interface NightTools extends AgentRun {
  /** False without an assistant: what needs none is still done. */
  hasAi: boolean;
  /** Scripts can disturb each other with a model on this computer. */
  aiIsLocal: boolean;
  source: PaperSource;
  bibliography: readonly CitationEntry[];
  /** Most characters of a cited paper sent at once. */
  sourceLimit: number;
  thisYear: number;
  /** Ends early when the night is stopped. */
  wait(milliseconds: number): Promise<void>;
  verify(entry: CitationEntry): Promise<CitationVerification>;
  readSource(entry: CitationEntry): Promise<CitedSource>;
  search(query: string): Promise<ScholarlyPaper[]>;
  /** A file of the project as it is now. */
  readFile(path: string): Promise<string | null>;
  /** Asks for permission, then runs the scripts of these results. */
  runResults(names: string[]): Promise<LinkedResultsRunOutcome>;
  update(change: (night: Night) => Night): void;
}

const message = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']*': (?:\w*Error: )?/,
    "",
  );

/** Nights are long: an assistant that does not answer is asked again later. */
const pauses = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000];
/** Waiting does not help with these. */
const hopeless =
  /\b(?:401|402|403|404)\b|api key|unauthori[sz]ed|forbidden|credit|billing|insufficient|not (?:configured|found|installed)/i;
/** A scholarly index that refuses is left alone for ten minutes. */
const indexPause = 11 * 60_000;
const indexRounds = 3;
/** A very long work, a book, would take a local model days. */
const maxParts = 14;
/** Passages that are weighed before a sentence is called wrong. */
const maxProofs = 4;

class AssistantDown extends Error {}

function patientRun(tools: NightTools): AgentRun {
  let down: AssistantDown | null = null;
  return {
    isStopped: tools.isStopped,
    async ask(messages, options) {
      for (let attempt = 0; ; attempt += 1) {
        if (tools.isStopped()) throw new AgentStopped();
        if (down) throw down;
        try {
          return await tools.ask(messages, options);
        } catch (error) {
          if (tools.isStopped()) throw new AgentStopped();
          const pause = pauses[attempt];
          if (pause === undefined || hopeless.test(message(error))) {
            down = new AssistantDown(`The assistant did not answer: ${message(error)}`);
            throw down;
          }
          await tools.wait(pause);
        }
      }
    },
  };
}

interface Desk {
  tools: NightTools;
  run: AgentRun;
  task: NightTask;
  card(card: NewCard): void;
  gap(what: string, why: string): void;
  right(count?: number): void;
  note(text: string): void;
}

function openDesk(tools: NightTools, run: AgentRun, task: NightTask): Desk {
  // What was found before a stop stays; nothing is added after one.
  const update = (change: (night: Night) => Night) => {
    if (!tools.isStopped()) tools.update(change);
  };
  const own = (change: (state: NightTaskState) => Partial<NightTaskState>) =>
    update((night) => {
      const state = night.tasks[task]!;
      return {
        ...night,
        tasks: { ...night.tasks, [task]: { ...state, ...change(state) } },
      };
    });
  return {
    tools,
    run,
    task,
    card: (card) =>
      update((night) => ({
        ...night,
        cards: [...night.cards, { ...card, id: `${task}-${night.cards.length}` }],
      })),
    gap: (what, why) =>
      update((night) => ({ ...night, gaps: [...night.gaps, { what, why }] })),
    right: (count = 1) => own(({ right }) => ({ right: right + count })),
    note: (note) => own(() => ({ note })),
  };
}

// --- Results ---------------------------------------------------------------

async function checkResults(desk: Desk, names: string[]): Promise<"done" | "skipped"> {
  desk.note("Running your scripts");
  const outcome = await desk.tools.runResults(names);
  if (outcome.status === "cancelled") return "skipped";
  if (outcome.status === "failed") {
    desk.card({
      kind: "look",
      title: "Your scripts did not finish",
      text: `${outcome.message} No value was changed.`,
      ...(outcome.output.trim()
        ? {
            quote: outcome.output.trim().slice(-900),
            origin: "the script's last lines",
          }
        : {}),
    });
    throw new Error("The scripts did not finish.");
  }
  const known = outcome.proposals.flatMap(({ name, oldValue, newValue }) =>
    oldValue === undefined ? [] : [{ name, before: oldValue, after: newValue }],
  );
  const values = known.filter(({ before, after }) => before !== after);
  const same = known.filter(({ before, after }) => before === after);
  desk.right(same.length);
  if (values.length)
    desk.card({
      kind: "results",
      title:
        values.length === 1
          ? "A result came out differently"
          : `${values.length} results came out differently`,
      text: "These values come from your own scripts, not from AI.",
      runId: outcome.runId,
      values,
      same: same.map(({ name }) => name),
    });
  return "done";
}

// --- Citations: does the record exist? --------------------------------------

/** Whether somebody could say what this reference is. */
const isAnswered = ({ status, checks }: CitationVerification) =>
  status !== "error" && checks.doi !== "unavailable";

async function reportRecord(desk: Desk, found: CitationVerification): Promise<void> {
  const { entry, status, issue } = found;
  const note = found.note ?? "";
  const name = entry.title ?? entry.key;
  if (status === "verified") return desk.right();
  if (status === "error" || (status === "probable" && !isAnswered(found)))
    return desk.gap(
      name,
      note || found.error || "The scholarly indexes did not answer.",
    );
  if (status === "probable") return desk.gap(name, `It exists. ${note}`);

  // A better DOI is only offered when the record behind it is this very entry.
  if (issue === "wrong-doi" || issue === "unknown-doi") {
    const doi = found.matches[0]?.doi;
    if (doi && doi.toLowerCase() !== entry.doi?.toLowerCase()) {
      const proof = await desk.tools.verify({ ...entry, doi });
      const content = await desk.tools.readFile(entry.sourceFile);
      const change = content === null ? null : withDoi(content, entry.key, doi);
      if (proof.status === "verified" && proof.checks.doi === "matched" && change) {
        const record = proof.matches[0];
        return desk.card({
          kind: "edit",
          title: "This DOI is wrong",
          text: note,
          file: entry.sourceFile,
          ...change,
          quote: [record?.title, record?.authors.slice(0, 4).join(", "), record?.year]
            .filter(Boolean)
            .join(" · "),
          origin: `${record?.provider ?? "the index"}, for ${doi}`,
          url: `https://doi.org/${doi}`,
        });
      }
    }
  }
  desk.card({
    kind: "look",
    title: `${citationVerificationLabel(found)}: ${name}`,
    text: note,
    ...(found.matches[0]?.url ? { url: found.matches[0].url } : {}),
  });
}

// --- Citations: does the paper say that? ------------------------------------

/** One reading of one claim. `text` is all the assistant may judge from. */
async function readOnce(
  desk: Desk,
  claims: readonly CitationClaim[],
  entry: CitationEntry,
  source: CitedSource,
): Promise<CheckedClaim[]> {
  const checked: CheckedClaim[] = [];
  await checkClaims(claims, [entry], {
    ...desk.run,
    readSource: async () => source,
    sourceLimit: desk.tools.sourceLimit,
    onProgress: () => undefined,
    onChecked: (some) => checked.push(...some),
  });
  return checked;
}

/** A reading of every page, for one claim: null when the work is too long. */
async function readWhole(
  desk: Desk,
  claim: CitationClaim,
  entry: CitationEntry,
  source: CitedSource,
): Promise<CheckedClaim[] | null> {
  const size = desk.tools.sourceLimit;
  const step = size - 600;
  const parts: string[] = [];
  for (let at = 0; at === 0 || at + 600 < source.text.length; at += step)
    parts.push(source.text.slice(at, at + size));
  if (parts.length > maxParts) return null;
  const readings: CheckedClaim[] = [];
  for (const text of parts)
    readings.push(...(await readOnce(desk, [claim], entry, { ...source, text })));
  return readings;
}

const isWrong = ({ verdict }: CheckedClaim) =>
  verdict === "contradicted" || verdict === "partly";

const proofPrompt = `You get ONE sentence of a scientific paper and ONE passage from the work it cites. Decide whether the passage alone proves that the sentence describes the work wrongly.
Answer with ONE JSON object and nothing else: {"sameSubject": true | false, "provesWrong": true | false}
- "sameSubject": the passage is about the very thing the sentence claims, such as the same result, setting, method or comparison.
- "provesWrong": the passage says something that cannot be true together with the sentence, or shows that the sentence claims more than the work does.
- A passage about something else proves nothing. When you are not sure, answer false.
- ${untrusted}`;

/** The first reading whose passage proves the sentence wrong by itself. */
async function proven(
  desk: Desk,
  claim: CitationClaim,
  readings: readonly CheckedClaim[],
): Promise<CheckedClaim | null> {
  const quotes = new Set<string>();
  for (const reading of readings) {
    if (quotes.has(reading.quote) || quotes.size >= maxProofs) continue;
    quotes.add(reading.quote);
    const answer = await askForJson(
      desk.run,
      proofPrompt,
      `Sentence:\n${claim.text}\n\nPassage from the cited work:\n"${reading.quote}"`,
    );
    if (answer.sameSubject === true && answer.provesWrong === true) return reading;
  }
  return null;
}

const rewritePrompt = `You correct ONE sentence of a scientific paper so that it says what the work it cites really says.
Answer with ONE JSON object and nothing else: {"sentence": "..."}
- You get the sentence in LaTeX. Give it back in LaTeX, complete, with the smallest change that makes it true.
- Keep every LaTeX command and every citation exactly as it is and in place. Keep the author's style and language.
- Use only the numbers and names in the sentence or in the quoted passage. Add nothing else.
- When you cannot do that, answer {"sentence": ""}.
- ${untrusted}`;

/** A corrected sentence that was checked like the author's own, or null. */
async function correct(
  desk: Desk,
  claim: CitationClaim,
  evidence: CheckedClaim,
  entry: CitationEntry,
  source: CitedSource,
): Promise<string | null> {
  // With several sources in one sentence, each has its own part of it.
  if (claim.keys.length !== 1 || !claim.file) return null;
  const content = await desk.tools.readFile(claim.file);
  if (content === null || !replaceOnce(content, claim.latex, "")) return null;
  const reply = await askForJson(
    desk.run,
    rewritePrompt,
    `Sentence:\n${claim.latex}\n\nPassage from the cited work:\n"${evidence.quote}"\n\nWhat is wrong: ${evidence.explanation}`,
  );
  const sentence = typeof reply.sentence === "string" ? reply.sentence.trim() : "";
  if (rewriteProblem(claim.latex, sentence, evidence.quote)) return null;
  const text = withKeys(sentence);
  const again = await readOnce(
    desk,
    [{ ...claim, text: `${text}`, latex: sentence }],
    entry,
    // The passage first: a long paper is shortened before it is read.
    { ...source, text: `${evidence.quote}\n\n${source.text}` },
  );
  return again[0]?.verdict === "supported" && realQuote(again[0].quote, source.text)
    ? sentence
    : null;
}

async function judge(
  desk: Desk,
  answer: CheckedClaim,
  entry: CitationEntry,
  source: CitedSource,
): Promise<void> {
  // No usable answer among many sentences: this one is asked about alone.
  const first =
    answer.verdict === "unchecked"
      ? ((await readOnce(desk, [answer], entry, source))[0] ?? answer)
      : answer;
  const unsure = (why: string) => desk.gap(`${first.key}: ${first.text}`, why);
  if (first.verdict === "unchecked") return unsure(first.explanation);
  if (first.verdict === "supported") {
    const numbers =
      first.keys.length === 1
        ? unknownNumbers(first.text.replace(/\[[^\]]*\]/g, " "), source.text)
        : [];
    return numbers.length
      ? unsure(`The text that could be read does not have the number ${numbers[0]}.`)
      : desk.right();
  }
  // An abstract leaves things out. That proves nothing against a sentence.
  if (source.coverage !== "full")
    return unsure("Only the abstract could be read, and it does not settle this.");

  const second = await readWhole(desk, first, entry, source);
  if (!second) return unsure("The cited work is too long to read completely.");
  if (second.some(({ verdict }) => verdict === "supported"))
    return first.verdict === "not-found"
      ? desk.right()
      : unsure("Two readings of the cited paper disagree.");
  if (second.some(({ verdict }) => verdict === "unchecked"))
    return unsure("The second reading gave no answer that could be trusted.");
  const wrong = second.filter(isWrong);
  const place = { file: first.file, line: first.line, origin: source.origin };
  if (first.verdict === "not-found") {
    // "It says something else" also means "it does not say this", when the
    // reader had the whole paper in view and not one part of it.
    const other = wrong[0];
    if (other && (second.length > 1 || other.verdict !== "contradicted"))
      return unsure("One reading did not find this, another found it only in part.");
    return desk.card({
      kind: "look",
      title: "Not in the cited paper",
      text: `“${first.text}” Two readings of ${entry.title ?? entry.key} did not find this.${other ? ` ${other.explanation}` : ""}`,
      ...(other ? { quote: other.quote } : {}),
      ...place,
    });
  }
  if (!wrong.length) return unsure("Two readings of the cited paper disagree.");

  const agrees = ({ verdict }: CheckedClaim) => verdict === first.verdict;
  const evidence = await proven(desk, first, [
    ...wrong.filter(agrees),
    first,
    ...wrong.filter((reading) => !agrees(reading)),
  ]);
  if (!evidence)
    return unsure("It may be wrong, but no passage of the cited paper proves it.");
  const sentence = await correct(desk, first, evidence, entry, source);
  const shared = {
    title:
      first.verdict === "contradicted" && evidence.verdict === "contradicted"
        ? "The cited paper says otherwise"
        : "Only partly right",
    quote: evidence.quote,
    ...place,
  };
  desk.card(
    sentence
      ? {
          ...shared,
          kind: "edit",
          text: evidence.explanation,
          before: first.latex,
          after: sentence,
        }
      : { ...shared, kind: "look", text: `“${first.text}” ${evidence.explanation}` },
  );
}

async function checkCitations(desk: Desk): Promise<void> {
  const { tools } = desk;
  const view = viewPaper(tools.source.text);
  const cited = new Set(view.citations.flatMap(({ keys }) => keys));
  const everything = cited.has("*");
  cited.delete("*");
  const entries = tools.bibliography.filter(({ key }) => everything || cited.has(key));
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  for (const key of cited)
    if (!byKey.has(key)) desk.gap(key, "This key is not in the bibliography.");

  const lookUp = async (some: readonly CitationEntry[], last: boolean) => {
    const unanswered: CitationEntry[] = [];
    for (const [index, entry] of some.entries()) {
      if (tools.isStopped()) return [];
      desk.note(`Looking up reference ${index + 1} of ${some.length}`);
      const found = await tools.verify(entry);
      if (isAnswered(found) || last) await reportRecord(desk, found);
      else unanswered.push(entry);
    }
    return unanswered;
  };
  let waiting = await lookUp([...byKey.values()], false);

  const claims = collectClaims(tools.source)
    .filter(({ key }) => byKey.has(key))
    // Math is part of what a sentence claims.
    .map((claim) => ({ ...claim, text: withKeys(claim.latex).slice(0, 1200) }));
  const works = [...new Set(claims.map(({ key }) => key))];
  let problem: AssistantDown | null = null;
  if (!tools.hasAi && works.length)
    desk.gap(
      `${claims.length} ${claims.length === 1 ? "sentence" : "sentences"} with a citation`,
      "Comparing them with the cited papers needs the AI assistant.",
    );
  for (const [index, key] of (tools.hasAi ? works : []).entries()) {
    if (tools.isStopped()) return;
    const own = claims.filter((claim) => claim.key === key);
    const entry = byKey.get(key)!;
    const name = entry.title ?? key;
    desk.note(`Reading cited paper ${index + 1} of ${works.length}: ${name}`);
    const settled = new Set<string>();
    try {
      const source = await tools.readSource(entry);
      if (source.coverage === "none") {
        desk.gap(name, "No open text was found. Add its PDF to your library.");
        continue;
      }
      for (const first of await readOnce(desk, own, entry, source)) {
        await judge(desk, first, entry, source);
        settled.add(first.id);
      }
    } catch (error) {
      if (error instanceof AgentStopped) throw error;
      const left = own.filter(({ id }) => !settled.has(id)).length;
      desk.gap(
        name,
        `${left} of its sentences could not be checked. ${message(error)}`,
      );
      if (error instanceof AssistantDown) {
        problem = error;
        const rest = works.length - index - 1;
        if (rest) desk.gap(`${rest} more cited papers`, "Not read.");
        break;
      }
    }
  }

  for (let round = 1; waiting.length && round <= indexRounds; round += 1) {
    desk.note("Waiting for the scholarly indexes");
    await tools.wait(indexPause);
    waiting = await lookUp(waiting, round === indexRounds);
  }
  if (problem) throw problem;
}

// --- Missing papers ---------------------------------------------------------

const relevancePrompt = `You decide whether a scientific paper should cite a certain other work. Be strict: most works are only loosely related.
Answer with ONE JSON object and nothing else: {"cite": true | false, "why": "...", "passage": "...", "quote": "..."}
- "cite" is true only when the work treats the same problem, or is the source of a method, dataset or finding this paper relies on.
- "passage": copied word for word from the author's paper, at most 30 words: the place the work belongs to.
- "quote": copied word for word from the work's abstract, at most 40 words: what makes it relevant.
- "why": one plain sentence that says only what these two passages show.
- Never use your own knowledge of the work. ${untrusted}`;

async function findRelated(desk: Desk): Promise<void> {
  const { tools } = desk;
  const found = await findReferences(tools.source, tools.bibliography, "", {
    ...desk.run,
    search: tools.search,
    onProgress: desk.note,
    thisYear: tools.thisYear,
  });
  const text = tools.source.text;
  const ownTitle = /\\title\s*(?:\[[^\]]*\])?\s*\{([^{}]+)\}/.exec(text)?.[1] ?? "";
  const described = describePaper(tools.source, Math.min(24_000, tools.sourceLimit));
  const prose = viewPaper(text).prose;
  for (const [index, { paper }] of found.entries()) {
    if (tools.isStopped()) return;
    desk.note(`Checking paper ${index + 1} of ${found.length}`);
    const isKnown = [ownTitle, ...tools.bibliography.map(({ title }) => title)].some(
      (title) => titleSimilarity(title, paper.title) >= 0.9,
    );
    // Its preprint, or this paper itself.
    if (isKnown) continue;
    if (!paper.doi || !paper.abstract || paper.abstract.length < 80) {
      desk.gap(paper.title, "Perhaps related, but its record has no DOI or abstract.");
      continue;
    }
    const record = await tools.verify({
      key: "found",
      type: "article",
      title: paper.title,
      author: paper.authors.join(" and "),
      year: paper.year ? String(paper.year) : undefined,
      doi: paper.doi,
      sourceFile: "",
    });
    if (record.status !== "verified" || record.checks.doi !== "matched") {
      desk.gap(paper.title, "Perhaps related, but its record could not be confirmed.");
      continue;
    }
    const answer = await askForJson(
      desk.run,
      relevancePrompt,
      `The author's paper:\n<<<\n${described}\n>>>\n\nThe other work: ${paper.title}\nAbstract:\n<<<\n${paper.abstract}\n>>>`,
    );
    const quote = realQuote(answer.quote, paper.abstract);
    const passage = realQuote(answer.passage, described);
    if (answer.cite !== true || !quote || !passage) continue;
    const line = lineOfQuote(prose, passage);
    const origin = line ? paperLineOrigin(tools.source, line) : null;
    desk.card({
      kind: "reference",
      title: paper.title,
      text: field(answer.why, 400),
      quote,
      origin: "its abstract",
      url: paper.url ?? `https://doi.org/${paper.doi}`,
      paper,
      passage,
      ...(origin ?? {}),
    });
  }
}

// --- The night --------------------------------------------------------------

export async function runNightShift(
  tasks: readonly NightTask[],
  /** The results to compute again. */
  results: string[],
  tools: NightTools,
): Promise<void> {
  const run = patientRun(tools);
  const set = (task: NightTask, state: Partial<NightTaskState>) => {
    if (!tools.isStopped())
      tools.update((night) => ({
        ...night,
        tasks: { ...night.tasks, [task]: { ...night.tasks[task]!, ...state } },
      }));
  };
  const work: Record<NightTask, (desk: Desk) => Promise<"done" | "skipped" | void>> = {
    results: (desk) => checkResults(desk, results),
    citations: checkCitations,
    related: findRelated,
  };
  const carryOut = async (task: NightTask) => {
    if (!tasks.includes(task) || tools.isStopped()) return;
    set(task, { state: "working" });
    try {
      const state = (await work[task](openDesk(tools, run, task))) ?? "done";
      set(task, {
        state,
        note: state === "skipped" ? "You did not allow the scripts." : "",
      });
    } catch (error) {
      // One task that fails leaves the others their night.
      if (!(error instanceof AgentStopped))
        set(task, { state: "failed", note: message(error) });
    }
  };
  // Scripts come first: they ask for permission while the person is there.
  const scripts = carryOut("results");
  if (tools.aiIsLocal) await scripts;
  await carryOut("citations");
  await carryOut("related");
  await scripts;
}
