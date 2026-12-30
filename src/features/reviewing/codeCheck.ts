/*
 * Does the code do what the paper says? The assistant names what can be
 * checked, reads the files that decide it, and compares. Every quote is looked
 * for in the paper and in the file it is said to be from: what cannot be found
 * there is never shown as a match or as a difference.
 */
import type { ExperimentCode, ExperimentFile } from "../../../electron/paperExperiment";
import {
  AgentStopped,
  askForJson,
  field,
  realQuote,
  records,
  relevantParts,
  untrusted,
  type AgentRun,
} from "../paperAgents/agentTools";

export type CodeVerdict = "matches" | "differs" | "unclear";

export interface CodeFinding {
  claim: string;
  /** From the paper, word for word. */
  quote: string;
  verdict: CodeVerdict;
  note: string;
  file?: string;
  /** From that file, word for word. */
  code?: string;
}

export interface CodeCheck {
  at: number;
  repository: string;
  commit: string;
  /** The files the assistant read. */
  read: string[];
  findings: CodeFinding[];
}

export interface CodeTools extends AgentRun {
  fetchCode(repository: string): Promise<ExperimentCode>;
  readFiles(paths: string[]): Promise<ExperimentFile[]>;
}

const maxClaims = 10;
const maxFiles = 8;
const maxListed = 500;
const wanted =
  "code implementation method algorithm model architecture dataset split training parameters learning rate batch size epochs seed baseline metric evaluation accuracy results";

const planPrompt = `You help a peer reviewer check whether the published code does what a paper says. ${untrusted}

From the paper, choose up to ${maxClaims} statements that code can confirm or contradict: the method's steps, architecture, parameters, datasets and their splits, baselines, metrics, number of runs, seeds. Leave out opinions and results that only running would show. Then choose up to ${maxFiles} files of the repository that decide them.

Answer with ONE JSON object and nothing else:
{"claims": [{"claim": "in a few plain words", "quote": "copied word for word from the paper"}], "read": ["path/in/repo.py"]}`;

const comparePrompt = `You compare statements of a paper with its code, for a peer reviewer. ${untrusted}

For each statement answer:
- "matches": a line of the code shows it is so.
- "differs": a line of the code shows it is otherwise, such as another value, dataset, loss or metric.
- "unclear": the files given do not show it. Use this whenever you are not sure. Something missing from these files may be elsewhere.

Copy "code" word for word from the file: the one to three lines that decide it. "note" is one plain sentence with both values, for example "The paper says 0.001, the code uses 0.01."

Answer with ONE JSON object and nothing else:
{"findings": [{"number": 1, "verdict": "matches", "file": "path/in/repo.py", "code": "lr = 0.001", "note": "..."}]}`;

const squeezed = (text: string) => text.replace(/\s+/g, "");

/** The lines as the assistant copied them, when the file really has them. */
export function realCode(value: unknown, source: string): string {
  if (typeof value !== "string") return "";
  const code = value.trim().slice(0, 600);
  const letters = squeezed(code);
  // A bracket or a lone number is in every file.
  if (letters.length < 5 || !/[\p{L}_]/u.test(letters)) return "";
  return squeezed(source).includes(letters) ? code : "";
}

export function readFindings(
  value: unknown,
  claims: readonly { claim: string; quote: string }[],
  files: readonly ExperimentFile[],
): CodeFinding[] {
  const answers = records(value, 40);
  return claims.map(({ claim, quote }, index) => {
    const answer = answers.find(({ number }) => Number(number) === index + 1);
    const note = field(answer?.note, 400);
    const file = files.find(({ path }) => path === answer?.file);
    const code = file ? realCode(answer?.code, file.text) : "";
    const said = answer?.verdict;
    if (file && code && (said === "matches" || said === "differs"))
      return { claim, quote, verdict: said, note, file: file.path, code };
    return {
      claim,
      quote,
      verdict: "unclear",
      // A claim about the code that its own quote does not support is dropped.
      note:
        said === "unclear" && note ? note : "The files that were read do not show it.",
    };
  });
}

export async function compareWithCode(
  paper: string,
  repository: string,
  tools: CodeTools,
  /** How much text fits in one question. */
  limit: number,
  onStep: (name: string, state: "asking" | "done", note?: string) => void,
): Promise<CodeCheck> {
  const stopIfAsked = () => {
    if (tools.isStopped()) throw new AgentStopped();
  };
  onStep("Download the code", "asking");
  const code = await tools.fetchCode(repository);
  stopIfAsked();
  onStep(
    "Download the code",
    "done",
    `${code.files.length}${code.truncated ? "+" : ""} files`,
  );

  onStep("Read the paper", "asking");
  const paths = code.files.map(({ path }) => path);
  const list = paths
    .slice(0, maxListed)
    .join("\n")
    .slice(0, Math.floor(limit / 4));
  const documents = code.documents
    .map(({ path, text }) => `=== ${path} ===\n${text}`)
    .join("\n\n")
    .slice(0, Math.floor(limit / 4));
  const plan = await askForJson(
    tools,
    planPrompt,
    `Files of the repository:\n${list}\n\nWhat it says of itself:\n${documents}\n\nPaper:\n${relevantParts(paper, wanted, Math.floor(limit / 2))}`,
  );
  const claims = records(plan.claims, maxClaims).flatMap((entry) => {
    const claim = field(entry.claim, 200);
    const quote = realQuote(entry.quote, paper);
    return claim && quote ? [{ claim, quote }] : [];
  });
  if (!claims.length)
    throw new Error(
      "The assistant found nothing in the paper that code could confirm. A more capable model may help.",
    );
  onStep(
    "Read the paper",
    "done",
    `${claims.length} ${claims.length === 1 ? "statement" : "statements"}`,
  );

  onStep("Read the code", "asking");
  const known = new Set(paths);
  const read = (Array.isArray(plan.read) ? plan.read : [])
    .filter((path): path is string => typeof path === "string" && known.has(path))
    .slice(0, maxFiles);
  const files = read.length ? await tools.readFiles(read) : code.documents;
  stopIfAsked();
  if (!files.length) throw new Error("The repository has no file that can be read.");
  onStep(
    "Read the code",
    "done",
    files.map(({ path }) => path.split("/").at(-1)).join(", "),
  );

  onStep("Compare", "asking");
  const share = Math.floor((limit * 0.8) / files.length);
  const about = claims.map(({ claim, quote }) => `${claim} ${quote}`).join(" ");
  // The check of the quotes uses what the assistant was given, no more.
  const given = files.map(({ path, text }) => ({
    path,
    text: relevantParts(text, about, share),
  }));
  const answer = await askForJson(
    tools,
    comparePrompt,
    `Statements:\n${claims
      .map(({ claim, quote }, index) => `${index + 1}. ${claim}\n   Paper: "${quote}"`)
      .join("\n")}\n\nCode:\n${given
      .map(({ path, text }) => `=== ${path} ===\n${text}`)
      .join("\n\n")}`,
  );
  const findings = readFindings(answer.findings, claims, files);
  onStep("Compare", "done", summaryOf(findings));
  const order: CodeVerdict[] = ["differs", "matches", "unclear"];
  return {
    at: Date.now(),
    repository,
    commit: code.commit,
    read: files.map(({ path }) => path),
    findings: findings.sort(
      (a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict),
    ),
  };
}

export function summaryOf(findings: readonly CodeFinding[]): string {
  const count = (verdict: CodeVerdict) =>
    findings.filter((finding) => finding.verdict === verdict).length;
  return [
    count("differs") ? `${count("differs")} different` : "",
    count("matches") ? `${count("matches")} the same` : "",
    count("unclear") ? `${count("unclear")} not shown` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
