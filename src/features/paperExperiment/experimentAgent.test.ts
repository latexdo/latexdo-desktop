import { describe, expect, it, vi } from "vitest";
import type { ExperimentRun } from "../../../electron/paperExperiment";
import {
  compareWithPaper,
  ExperimentCancelled,
  parseReply,
  readPlan,
  readValues,
  runPaperExperiment,
  shortenOutput,
  type ExperimentTools,
} from "./experimentAgent";

const paper = { text: "We reach an accuracy of 94.2% on the test set." };
const plan = (command: string) =>
  JSON.stringify({
    plan: {
      summary: "Evaluates the model.",
      scope: "full",
      dockerfile: "FROM python:3.12-slim\nCOPY . /app",
      command,
      checks: [
        { name: "accuracy", reported: "94.2%" },
        { name: "invented", reported: "99.9%" },
      ],
    },
  });

function setup(replies: string[], runs: ExperimentRun[]) {
  const steps: string[] = [];
  const tools = {
    ask: vi.fn(async () => replies.shift()!),
    fetchCode: vi.fn(async () => ({
      commit: "c",
      files: [{ path: "eval.py", size: 3 }],
      truncated: false,
      documents: [{ path: "README.md", text: "run eval.py" }],
      platform: "linux/arm64",
    })),
    readFiles: vi.fn(async (paths: string[]) =>
      paths.map((path) => ({ path, text: "code" })),
    ),
    run: vi.fn(async () => runs.shift()!),
  } satisfies ExperimentTools;
  let cancelled = false;
  return {
    steps,
    tools,
    cancel: () => (cancelled = true),
    start: () =>
      runPaperExperiment(paper, "https://github.com/a/b", tools, {
        onStep: (step) => steps.push(step),
        onPlan: () => {},
        isCancelled: () => cancelled,
      }),
  };
}

it("reads files, corrects a failed plan and compares grounded values", async () => {
  const h = setup(
    [
      '{"read": ["eval.py"]}',
      plan("python evil.py"),
      `\`\`\`json\n${plan("python eval.py")}\n\`\`\``,
      '{"values": [{"name": "accuracy", "value": "0.942", "line": "test acc: 0.942"}]}',
    ],
    [
      { status: "failed", phase: "run", message: "It stopped.", output: "no evil.py" },
      { status: "done", output: "loading\ntest acc: 0.942\n" },
    ],
  );
  const { values } = await h.start();
  expect(values).toEqual([
    {
      name: "accuracy",
      reported: "94.2%",
      measured: "0.942",
      evidence: "test acc: 0.942",
      verdict: "same",
    },
  ]);
  expect(h.tools.readFiles).toHaveBeenCalledWith(["eval.py"]);
  expect(h.tools.run.mock.calls.map((call: unknown[]) => call[1])).toEqual([
    false,
    true,
  ]);
  expect(h.steps).toEqual([
    "code",
    "plan",
    "plan",
    "docker",
    "plan",
    "docker",
    "compare",
  ]);
});

it("says why an experiment cannot be run, and does not try", async () => {
  const h = setup(['{"impossible": "The data is private."}'], []);
  await expect(h.start()).rejects.toThrow("The data is private.");
  expect(h.tools.run).not.toHaveBeenCalled();
});

it("gives up on useless replies, repeated failures and Docker itself", async () => {
  await expect(setup(Array(6).fill("Sure!"), []).start()).rejects.toThrow(
    "usable plan",
  );
  const failed: ExperimentRun = {
    status: "failed",
    phase: "build",
    message: "No build.",
    output: "",
  };
  const h = setup(Array(4).fill(plan("a")), Array(4).fill(failed));
  await expect(h.start()).rejects.toThrow("No build. The assistant tried 4 plans.");
  const noDocker = setup([plan("a")], [{ ...failed, phase: "docker" }]);
  await expect(noDocker.start()).rejects.toThrow("No build.");
  expect(noDocker.tools.ask).toHaveBeenCalledTimes(1);
});

it("stops when the person declines or cancels", async () => {
  const declined = setup([plan("a")], [{ status: "cancelled" }]);
  await expect(declined.start()).rejects.toBeInstanceOf(ExperimentCancelled);
  const h = setup([plan("a")], []);
  h.tools.fetchCode.mockImplementationOnce(async () => {
    h.cancel();
    throw new ExperimentCancelled();
  });
  await expect(h.start()).rejects.toBeInstanceOf(ExperimentCancelled);
});

it("never shows a value the log does not have", () => {
  const checks = [{ name: "a", reported: "94.2" }];
  const read = (value: string, line: string) =>
    readValues(
      { values: [{ name: "a", value, line }] },
      checks,
      "acc 194.2\nacc 91.0",
    )[0]!.verdict;
  expect(read("94.2", "acc 94.2")).toBe("missing");
  expect(read("94.2", "acc 194.2")).toBe("missing");
  expect(read("91.0", "acc 91.0")).toBe("different");
  expect(readValues(null, checks, "x")[0]!.verdict).toBe("missing");
});

it("treats an unclear scope as reduced and refuses unusable plans", () => {
  const good = { dockerfile: "FROM a", command: "b" };
  expect(readPlan(good, "")).toMatchObject({ scope: "reduced", checks: [] });
  expect(readPlan(null, "")).toContain("object");
  expect(readPlan({ ...good, dockerfile: "RUN x" }, "")).toContain("FROM");
  expect(readPlan({ ...good, command: "a\nb" }, "")).toContain("one line");
});

it.each([
  ["94.2%", "0.942", "same"],
  ["94.2%", "94.2", "same"],
  ["28.4", "0.2839", "same"],
  ["81.0%", "81.02%", "same"],
  ["71.9%", "71.84%", "close"],
  ["28.4", "0.2825", "close"],
  ["0.942", "94.2", "same"],
  ["94.2%", "0.8", "different"],
  ["12 ms", "12 s", "different"],
] as const)("compares %s with %s", (reported, measured, verdict) => {
  expect(compareWithPaper(reported, measured)).toBe(verdict);
});

it("reads replies and shortens logs", () => {
  expect(parseReply("no")).toBeNull();
  expect(parseReply("{bad}")).toBeNull();
  expect(parseReply('Here: {"a": 1}')).toEqual({ a: 1 });
  expect(shortenOutput("10%\r50%\r100%\r\ndone")).toBe("100%\ndone");
  expect(shortenOutput("a".repeat(100), 50)).toContain("cut");
});

describe("a reply about a paper", () => {
  it("is read with a PDF's invisible characters and single backslashes", () => {
    expect(parseReply('Here: {"quote": "0.999 and \u0008 = 1"}')).toEqual({
      quote: "0.999 and   = 1",
    });
    expect(
      parseReply(String.raw`{"s": "See~\cite{a}, 5\% \\textbf{b} \u00e9 \url{c}"}`),
    ).toEqual({
      s: String.raw`See~\cite{a}, 5\% \textbf{b} é \url{c}`,
    });
    expect(parseReply('{"s": "open')).toBeNull();
    expect(parseReply("[1, 2]")).toBeNull();
  });
});
