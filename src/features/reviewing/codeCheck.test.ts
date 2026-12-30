import { expect, it, vi } from "vitest";
import { AgentStopped } from "../paperAgents/agentTools";
import { compareWithCode, readFindings, realCode, type CodeTools } from "./codeCheck";

const paper =
  "We train with a learning rate of 0.001 for ten epochs. We report the mean of five random seeds.";
const train = {
  path: "train.py",
  text: "lr = 0.01\nfor seed in range(5):\n    run(seed)\n",
};

function tools(replies: unknown[], stopped = () => false) {
  const ask = vi.fn(async (_: unknown) => JSON.stringify(replies.shift()));
  return {
    ask,
    isStopped: stopped,
    fetchCode: vi.fn(async () => ({
      commit: "abcdef123",
      files: [{ path: "train.py", size: 1 }],
      truncated: false,
      documents: [{ path: "README.md", text: "Run train.py" }],
      platform: "linux/arm64",
    })),
    readFiles: vi.fn(async () => [train]),
  };
}
const plan = {
  claims: [
    { claim: "Learning rate", quote: "a learning rate of 0.001 for ten epochs" },
    { claim: "Five seeds", quote: "the mean of five random seeds" },
    { claim: "Invented", quote: "we use a transformer with nine layers" },
  ],
  read: ["train.py", "../secret", "gone.py"],
};

it("compares what the paper says with lines that are really in the code", async () => {
  const given = tools([
    plan,
    {
      findings: [
        {
          number: 2,
          verdict: "matches",
          file: "train.py",
          code: "for seed in range(5):",
          note: "Five.",
        },
        {
          number: 1,
          verdict: "differs",
          file: "train.py",
          code: "lr  =  0.01",
          note: "0.001 and 0.01.",
        },
      ],
    },
  ]);
  const steps: string[] = [];
  const check = await compareWithCode(
    paper,
    "https://github.com/a/b",
    given as unknown as CodeTools,
    9000,
    (name, state, note) => steps.push(`${name} ${state} ${note ?? ""}`),
  );
  expect(given.readFiles).toHaveBeenCalledWith(["train.py"]);
  expect(check.findings.map(({ claim, verdict }) => [claim, verdict])).toEqual([
    ["Learning rate", "differs"],
    ["Five seeds", "matches"],
  ]);
  expect(steps.at(-1)).toBe("Compare done 1 different · 1 the same");
});

it("never calls it different on a line that is not in the file", () => {
  const claims = [{ claim: "Rate", quote: "q" }];
  const verdict = (answer: object) =>
    readFindings([{ number: 1, verdict: "differs", ...answer }], claims, [train])[0]!;
  expect(verdict({ file: "train.py", code: "lr = 0.5" }).verdict).toBe("unclear");
  expect(verdict({ file: "other.py", code: "lr = 0.01" }).verdict).toBe("unclear");
  expect(
    verdict({ file: "train.py", code: "lr = 0.5", note: "Wrong!" }).note,
  ).not.toContain("Wrong");
  expect(readFindings(null, claims, [train])[0]!.verdict).toBe("unclear");
  expect(realCode("}", "}")).toBe("");
  expect(realCode("0.01 01", "0.01 01")).toBe("");
});

it("says so when nothing can be checked, and stops when asked", async () => {
  await expect(
    compareWithCode(
      paper,
      "x",
      tools([{ claims: [] }]) as unknown as CodeTools,
      9000,
      vi.fn(),
    ),
  ).rejects.toThrow("found nothing");
  const stopped = tools([], () => true);
  await expect(
    compareWithCode(paper, "x", stopped as unknown as CodeTools, 9000, vi.fn()),
  ).rejects.toBeInstanceOf(AgentStopped);
  expect(stopped.ask).not.toHaveBeenCalled();
});
