import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkedResultsRunOutcome } from "../../../electron/linkedResultsRun";
import { loadPaperSource } from "../../checks/paperSource";
import type { CitationEntry } from "../../latex/latexIndex";
import type { CitationVerification } from "../citations/citationVerification";
import type { CitedSource } from "../paperAgents/claimCheck";
import type { ScholarlyPaper } from "../scholarly/scholarlyTypes";
import { startNight, type Night, type NightTask } from "./night";
import { runNightShift, type NightTools } from "./runNightShift";

const sentence = "Smith~\\cite{smith} reaches $97\\%$ accuracy on ImageNet.";
const cited: CitedSource = {
  coverage: "full",
  text: "A study of vision models. In our tests we reach 94.2% accuracy on ImageNet with one model.",
  origin: "arxiv.org",
};
const smith: CitationEntry = {
  key: "smith",
  type: "article",
  title: "A study of vision models",
  author: "Smith, Jane",
  year: "2020",
  doi: "10.1000/old",
  sourceFile: "refs.bib",
};
const verified = (
  entry: CitationEntry,
  changes: Partial<CitationVerification> = {},
): CitationVerification => ({
  status: "verified",
  entry,
  matches: [],
  checks: { doi: "matched", title: 1, author: 1, year: "matched" },
  providers: ["Crossref"],
  verifiedAt: 0,
  ...changes,
});
const claim = (verdict: string, quote = "", explanation = "It is 94.2%.") => ({
  claims: [{ id: 1, verdict, quote, explanation }],
});
const proof = { sameSubject: true, provesWrong: true };
const real = "we reach 94.2% accuracy on ImageNet";

interface Setup extends Partial<NightTools> {
  body?: string;
  replies?: unknown[];
  results?: string[];
}
async function shift(tasks: NightTask[], setup: Setup = {}) {
  const { body = sentence, replies = [], results = [], ...changes } = setup;
  const files: Record<string, string> = {
    "main.tex": `\\documentclass{article}\n\\title{Our paper}\n\\begin{document}\n${body}\n\\end{document}\n`,
    "refs.bib": "@article{smith,\n  title = {A study},\n  doi = {10.1000/old}\n}\n",
  };
  let night: Night = startNight(tasks, 1);
  const ask = vi.fn(async (messages: { content: string }[]) => {
    void messages;
    if (!replies.length) throw new Error("401 no more replies");
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return typeof reply === "string" ? reply : JSON.stringify(reply);
  });
  const wait = vi.fn(async () => undefined);
  await runNightShift(tasks, results, {
    ask,
    isStopped: () => false,
    hasAi: true,
    aiIsLocal: false,
    source: await loadPaperSource("main.tex", async (file) => files[file] ?? null),
    bibliography: [smith],
    sourceLimit: 60_000,
    thisYear: 2027,
    wait,
    verify: async (entry) => verified(entry),
    readSource: async () => cited,
    search: async () => [],
    readFile: async (file) => files[file] ?? null,
    runResults: async () => ({ status: "cancelled" }),
    update: (change) => {
      night = change(night);
    },
    ...changes,
  });
  return { night, ask, wait, cards: night.cards, gaps: night.gaps };
}
beforeEach(() => vi.clearAllMocks());

describe("sentences with a citation", () => {
  it("offers a correction only after it was checked itself", async () => {
    const fixed = sentence.replace("97", "94.2");
    const { cards, ask, night } = await shift(["citations"], {
      replies: [
        claim("contradicted", real),
        claim("contradicted", real),
        proof,
        { sentence: fixed },
        claim("supported", real),
      ],
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      kind: "edit",
      file: "main.tex",
      line: 4,
      before: sentence,
      after: fixed,
      quote: real,
    });
    // The number in math is part of the claim.
    expect(ask.mock.calls[0]![0][1]!.content).toContain("97");
    expect(night.tasks.citations!.state).toBe("done");
  });

  it.each([
    ["has an invented number", { sentence: sentence.replace("97", "95.5") }, null],
    [
      "is not confirmed",
      { sentence: sentence.replace("97", "94.2") },
      claim("partly", real),
    ],
    [
      "is confirmed with an invented quote",
      { sentence: sentence.replace("97", "94.2") },
      claim("supported", "94.2 is what everybody knows about it"),
    ],
  ])(
    "shows the problem without a correction that %s",
    async (_what, rewrite, again) => {
      const { cards } = await shift(["citations"], {
        replies: [
          claim("contradicted", real),
          claim("contradicted", real),
          proof,
          rewrite,
          again,
        ],
      });
      expect(cards).toHaveLength(1);
      expect(cards[0]!.kind).toBe("look");
      expect(cards[0]!.quote).toBe(real);
    },
  );

  it.each([
    [
      "invented quotes",
      [
        claim("contradicted", "we only reach 12% accuracy there"),
        claim("contradicted", "we only reach 13% accuracy there"),
      ],
    ],
    [
      "two readings that disagree",
      [claim("contradicted", real), claim("supported", real)],
    ],
    [
      "a second reading without proof",
      [claim("partly", real), claim("partly", "made up words here")],
    ],
    [
      "a second reading that finds nothing",
      [claim("partly", real), claim("not-found")],
    ],
    [
      "a real passage about something else",
      [
        claim("contradicted", "A study of vision models"),
        claim("contradicted", "A study of vision models"),
        { sameSubject: false, provesWrong: true },
      ],
    ],
    [
      "a passage that proves nothing",
      [
        claim("partly", real),
        claim("partly", real),
        { sameSubject: true, provesWrong: false },
      ],
    ],
  ])("never accuses the author on %s", async (_what, replies) => {
    const { cards, gaps, night } = await shift(["citations"], { replies });
    expect(cards).toEqual([]);
    expect(gaps).toHaveLength(1);
    // Only the record itself was right.
    expect(night.tasks.citations!.right).toBe(1);
  });

  it("does not call a sentence right when its number is nowhere in the source", async () => {
    const { cards, gaps } = await shift(["citations"], {
      replies: [claim("supported", real)],
    });
    expect(cards).toEqual([]);
    expect(gaps[0]!.why).toContain("97");
  });

  it("reads every page before it says that something is missing", async () => {
    const text = `${cited.text} ${"Nothing else of interest. ".repeat(900)} The end says: we reach 97% accuracy on ImageNet too.`;
    const found = await shift(["citations"], {
      sourceLimit: 9000,
      readSource: async () => ({ ...cited, text }),
      replies: [
        claim("not-found"),
        claim("not-found"),
        claim("not-found"),
        claim("supported", "we reach 97% accuracy on ImageNet too"),
      ],
    });
    expect(found.cards).toEqual([]);
    expect(found.night.tasks.citations!.right).toBe(2);
    const missing = await shift(["citations"], {
      replies: [claim("not-found"), claim("not-found")],
    });
    expect(missing.cards[0]).toMatchObject({
      kind: "look",
      title: "Not in the cited paper",
    });
  });

  it("looks for the passage that proves it among all readings", async () => {
    const { cards } = await shift(["citations"], {
      replies: [
        claim("contradicted", real),
        claim("contradicted", "A study of vision models"),
        { sameSubject: false, provesWrong: false },
        proof,
        { sentence: "" },
      ],
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ kind: "look", quote: real });
  });

  it("reports what both readings miss, also when one says what stands there instead", async () => {
    const replies = [claim("not-found"), claim("contradicted", real)];
    const whole = await shift(["citations"], { replies: [...replies] });
    expect(whole.cards[0]).toMatchObject({
      kind: "look",
      title: "Not in the cited paper",
      quote: real,
    });
    // One part of a long paper says less than the paper.
    const part = await shift(["citations"], {
      sourceLimit: 9000,
      readSource: async () => ({
        ...cited,
        text: `${cited.text} ${"Nothing else of interest. ".repeat(500)}`,
      }),
      replies: [...replies, claim("not-found")],
    });
    expect(part.cards).toEqual([]);
    expect(part.gaps).toHaveLength(1);
  });

  it("asks once more about a sentence that got no usable answer", async () => {
    const { cards, gaps, night } = await shift(["citations"], {
      body: sentence.replace("97", "94.2"),
      replies: [claim("supported", "made up words here"), claim("supported", real)],
    });
    expect([...cards, ...gaps]).toEqual([]);
    expect(night.tasks.citations!.right).toBe(2);
  });

  it("holds nothing against a sentence from an abstract alone", async () => {
    const { cards, gaps } = await shift(["citations"], {
      readSource: async () => ({ ...cited, coverage: "abstract" }),
      replies: [claim("contradicted", real)],
    });
    expect(cards).toEqual([]);
    expect(gaps[0]!.why).toContain("abstract");
  });

  it("corrects no sentence that cites several works", async () => {
    const { cards, ask } = await shift(["citations"], {
      body: sentence.replace("{smith}", "{smith,lee}"),
      replies: [claim("contradicted", real), claim("contradicted", real), proof],
    });
    expect(cards[0]!.kind).toBe("look");
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("says what was not read, and still looks up records without an assistant", async () => {
    const closed = await shift(["citations"], {
      readSource: async () => ({ coverage: "none", text: "", origin: "" }),
    });
    expect(closed.gaps[0]).toMatchObject({ what: smith.title });
    const alone = await shift(["citations"], { hasAi: false });
    expect(alone.ask).not.toHaveBeenCalled();
    expect(alone.night.tasks.citations).toMatchObject({ state: "done", right: 1 });
    expect(alone.gaps[0]!.why).toContain("assistant");
  });

  it("asks a busy assistant again, and gives up on one that refuses", async () => {
    const busy = await shift(["citations"], {
      body: sentence.replace("97", "94.2"),
      replies: [new Error("503 overloaded"), claim("supported", real)],
    });
    expect(busy.wait).toHaveBeenCalledTimes(1);
    expect(busy.night.tasks.citations).toMatchObject({ state: "done", right: 2 });
    const refused = await shift(["citations"], { replies: [new Error("401 bad key")] });
    expect(refused.wait).not.toHaveBeenCalled();
    expect(refused.night.tasks.citations!.state).toBe("failed");
    expect(refused.gaps).toHaveLength(1);
  });
});

describe("references", () => {
  const body = "Nothing to compare here. \\nocite{smith}";
  const wrong = (entry: CitationEntry) =>
    verified(entry, {
      status: "mismatch",
      issue: "wrong-doi",
      note: "This DOI belongs to another paper.",
      checks: { doi: "conflict", title: 1, author: 1, year: "matched" },
      matches: [
        {
          provider: "Crossref",
          title: smith.title!,
          authors: ["Jane Smith"],
          year: 2020,
          doi: "10.1000/right",
          score: 1,
        },
      ],
    });

  it("offers another DOI only when its record is this very paper", async () => {
    const good = await shift(["citations"], {
      body,
      verify: async (entry) =>
        entry.doi === "10.1000/right" ? verified(entry) : wrong(entry),
    });
    expect(good.cards[0]).toMatchObject({ kind: "edit", file: "refs.bib" });
    expect(good.cards[0]).toHaveProperty(
      "after",
      expect.stringContaining("doi = {10.1000/right}"),
    );
    const bad = await shift(["citations"], {
      body,
      verify: async (entry) => wrong(entry),
    });
    expect(bad.cards[0]!.kind).toBe("look");
  });

  it("asks an index that did not answer again, and then says so", async () => {
    const error = (entry: CitationEntry) =>
      verified(entry, { status: "error", error: "Crossref: too many requests" });
    const verify = vi
      .fn(async (entry: CitationEntry) => verified(entry))
      .mockImplementationOnce(async (entry) => error(entry));
    const later = await shift(["citations"], { body, verify });
    expect(later.night.tasks.citations!.right).toBe(1);
    expect(later.gaps).toEqual([]);
    const never = await shift(["citations"], {
      body,
      verify: async (entry) => error(entry),
    });
    expect(never.wait).toHaveBeenCalledTimes(3);
    expect(never.gaps).toHaveLength(1);
    expect(never.cards).toEqual([]);
  });

  it("reports a withdrawn paper", async () => {
    const { cards } = await shift(["citations"], {
      body,
      verify: async (entry) =>
        verified(entry, { status: "retracted", note: "This paper was retracted." }),
    });
    expect(cards[0]).toMatchObject({ kind: "look", text: "This paper was retracted." });
  });
});

describe("missing papers", () => {
  const body = "We classify images with sparse attention over patches of the picture.";
  const abstract =
    "We introduce sparse attention for image classification and show that it scales linearly with the number of patches.";
  const paper: ScholarlyPaper = {
    provider: "OpenAlex",
    title: "Sparse attention for images",
    authors: ["Ada Lee"],
    year: 2024,
    doi: "10.1000/sparse",
    abstract,
  };
  const plan = { queries: ["sparse attention images"] };
  const choice = { references: [{ number: 1, why: "x", where: "y" }] };
  const answer = {
    cite: true,
    why: "Both use sparse attention.",
    passage: "classify images with sparse attention",
    quote: "sparse attention for image classification",
  };
  const search = async () => [paper];

  it("proposes a real paper with a passage from both sides", async () => {
    const { cards } = await shift(["related"], {
      body,
      search,
      replies: [plan, choice, answer],
    });
    expect(cards[0]).toMatchObject({
      kind: "reference",
      paper: { doi: paper.doi },
      file: "main.tex",
      line: 4,
    });
  });

  it.each([
    ["an invented quote", { ...answer, quote: "the best attention ever published" }],
    ["an invented passage", { ...answer, passage: "we rely on the method of Lee" }],
    ["a no", { ...answer, cite: false }],
    ["a vague yes", { ...answer, cite: "true" }],
  ])("proposes nothing on %s", async (_what, reply) => {
    const { cards } = await shift(["related"], {
      body,
      search,
      replies: [plan, choice, reply],
    });
    expect(cards).toEqual([]);
  });

  it("proposes no paper that cannot be confirmed, is this one, or is cited", async () => {
    const replies = () => [plan, choice, answer];
    const unconfirmed = await shift(["related"], {
      body,
      search,
      replies: replies(),
      verify: async (entry) => verified(entry, { status: "probable" }),
    });
    expect(unconfirmed.cards).toEqual([]);
    expect(unconfirmed.gaps).toHaveLength(1);
    const own = await shift(["related"], {
      body,
      search: async () => [{ ...paper, title: "Our paper" }],
      replies: replies(),
    });
    expect(own.cards).toEqual([]);
    const known = await shift(["related"], {
      body,
      search: async () => [{ ...paper, title: "A Study of Vision-Models" }],
      replies: replies(),
    });
    expect(known.cards).toEqual([]);
  });
});

describe("results", () => {
  const review: LinkedResultsRunOutcome = {
    status: "review",
    runId: "r",
    proposals: [
      { name: "acc", oldValue: "87.3", newValue: "88.1" },
      { name: "f1", oldValue: "80", newValue: "80" },
      { name: "extra", newValue: "1" },
    ],
    ignored: [],
  };

  it("shows the values that came out differently", async () => {
    const { cards, night } = await shift(["results"], {
      results: ["acc", "f1"],
      runResults: async () => review,
    });
    expect(cards[0]).toMatchObject({
      kind: "results",
      runId: "r",
      values: [{ name: "acc", before: "87.3", after: "88.1" }],
      same: ["f1"],
    });
    expect(night.tasks.results).toMatchObject({ state: "done", right: 1 });
  });

  it("goes on with the rest when scripts fail or are not allowed", async () => {
    const failed = await shift(["results", "citations"], {
      hasAi: false,
      runResults: async () => ({
        status: "failed",
        message: "Exit 7.",
        output: "boom",
      }),
    });
    expect(failed.night.tasks).toMatchObject({
      results: { state: "failed" },
      citations: { state: "done" },
    });
    expect(failed.cards[0]!.quote).toBe("boom");
    const refused = await shift(["results"]);
    expect(refused.night.tasks.results!.state).toBe("skipped");
  });

  it("leaves the computer to the scripts when the model runs there too", async () => {
    const order: string[] = [];
    await shift(["results", "citations"], {
      hasAi: false,
      aiIsLocal: true,
      runResults: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push("scripts");
        return review;
      },
      verify: async (entry) => {
        order.push("record");
        return verified(entry);
      },
    });
    expect(order).toEqual(["scripts", "record"]);
  });
});

it("adds nothing after it was stopped", async () => {
  let stopped = false;
  const { cards, night } = await shift(["citations"], {
    isStopped: () => stopped,
    verify: async (entry) => {
      stopped = true;
      return verified(entry, { status: "retracted" });
    },
  });
  expect(cards).toEqual([]);
  expect(night.tasks.citations!.state).toBe("working");
});
