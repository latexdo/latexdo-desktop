// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  codeTools,
  commentBody,
  githubClient,
  marker,
  modelClient,
  readConfig,
  triage,
} from "./triage-issue.mjs";

const call = (name, input) => ({
  tool_calls: [
    {
      id: "1",
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});
const submit = call("submit_triage", {
  comment: "Likely in a.ts, ping @someone",
  labels: ["bug", "made-up", "invalid"],
});

function fakeGithub({ permission = "write", comments = [], issue = {} } = {}) {
  return vi.fn(async (method, route) => {
    if (method === "POST") return { html_url: "https://example.test/c" };
    if (route.includes("/permission")) return { permission };
    if (route.includes("/comments")) return comments;
    if (route.startsWith("/labels")) return [{ name: "bug" }, { name: "invalid" }];
    return { number: 7, title: "Crash", body: "", user: { login: "omar" }, ...issue };
  });
}
const posts = (github) => github.mock.calls.filter(([method]) => method === "POST");

describe("triage", () => {
  it("reads code, then posts one comment and existing labels only", async () => {
    const github = fakeGithub();
    const read_file = vi.fn(() => "1: code");
    const ask = vi
      .fn()
      .mockResolvedValueOnce({ content: "Let me look." })
      .mockResolvedValueOnce(call("read_file", { path: "a.ts" }))
      .mockResolvedValueOnce(call("constructor", {}))
      .mockResolvedValueOnce(call("submit_triage", { comment: " " }))
      .mockResolvedValueOnce(submit);
    await triage({ number: 7, github, ask, code: { read_file } });
    expect(read_file).toHaveBeenCalledWith({ path: "a.ts" });
    expect(posts(github)).toEqual([
      ["POST", "/issues/7/comments", { body: expect.stringContaining(marker) }],
      ["POST", "/issues/7/labels", { labels: ["bug"] }],
    ]);
    expect(posts(github)[0][2].body).not.toContain("@someone");
  });

  it.each([
    ["authors without write access", { permission: "read" }, false],
    ["pull requests", { issue: { pull_request: {} } }, true],
    [
      "issues it already triaged",
      { comments: [{ user: { type: "Bot" }, body: marker }] },
      true,
    ],
  ])("skips %s without calling the model", async (_name, options, manual) => {
    const github = fakeGithub(options);
    const ask = vi.fn();
    await triage({ number: 7, manual, github, ask, code: {} });
    expect(ask).not.toHaveBeenCalled();
    expect(posts(github)).toEqual([]);
  });

  it("triages a stranger's issue when run by hand, and posts nothing in a dry run", async () => {
    const github = fakeGithub({ permission: "read" });
    const summary = await triage({
      number: 7,
      manual: true,
      dryRun: true,
      github,
      ask: async () => submit,
      code: {},
    });
    expect(summary).toContain("Likely in a.ts");
    expect(posts(github)).toEqual([]);
  });

  it("forces an answer on the last turn, then fails rather than post nothing", async () => {
    const ask = vi.fn(async () => ({ content: "Hmm" }));
    await expect(
      triage({ number: 7, github: fakeGithub(), ask, code: {} }),
    ).rejects.toThrow("no triage");
    expect(ask.mock.calls.at(-1)[1]).toBe(true);
    expect(ask.mock.calls[0][1]).toBe(false);
  });

  it("bounds the comment", () => {
    expect(commentBody("x".repeat(20_000)).length).toBeLessThan(6_500);
  });
});

describe("codeTools", () => {
  let root;
  let code;
  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), "triage-"));
    writeFileSync(path.join(root, "a.ts"), "one\nTwo\n");
    symlinkSync("/etc/hosts", path.join(root, "link"));
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["add", "."], { cwd: root });
    writeFileSync(path.join(root, "secret.env"), "KEY=two");
    code = codeTools(root);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("lists, searches and reads tracked files", () => {
    expect(code.list_files({ folder: "" })).toBe("a.ts");
    expect(code.search_code({ query: "two" })).toContain("a.ts:2:Two");
    expect(code.search_code({ query: "absent" })).toBe("No match.");
    expect(code.search_code({ query: "" })).toContain("Give a text");
    expect(code.read_file({ path: "a.ts", start_line: 2 })).toContain("2: Two");
  });

  it("refuses symlinks, untracked files and paths outside the repository", () => {
    for (const file of ["link", "secret.env", "../a.ts", "/etc/hosts", ".git/config"])
      expect(code.read_file({ path: file })).toBe("That is not a tracked file.");
  });
});

describe("clients", () => {
  const options = { baseUrl: "https://llm.test/v1/", model: "m", wait: 0 };

  it("retries a busy model server", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({ choices: [{ message: { content: "ok" } }] }),
      );
    await expect(modelClient({ ...options, fetcher })([], true)).resolves.toEqual({
      content: "ok",
    });
    expect(fetcher.mock.calls[0][0]).toBe("https://llm.test/v1/chat/completions");
  });

  it("offers only submit_triage when an answer is due", async () => {
    const fetcher = vi.fn(async () => Response.json({ choices: [{ message: {} }] }));
    const ask = modelClient({ ...options, fetcher });
    await ask([], false);
    await ask([], true);
    const offered = fetcher.mock.calls.map(([, request]) =>
      JSON.parse(request.body).tools.map((entry) => entry.function.name),
    );
    expect(offered[0]).toContain("read_file");
    expect(offered[1]).toEqual(["submit_triage"]);
  });

  it("reports other model and GitHub errors", async () => {
    const fetcher = async () => new Response("bad", { status: 400 });
    await expect(modelClient({ ...options, fetcher })([], false)).rejects.toThrow(
      "400: bad",
    );
    await expect(githubClient("o/r", "t", fetcher)("GET", "/labels")).rejects.toThrow(
      "GitHub GET /labels failed: 400",
    );
  });

  it("sends GitHub requests to the repository", async () => {
    const fetcher = vi.fn(async () => Response.json({ ok: 1 }));
    await githubClient("o/r", "t", fetcher)("POST", "/issues/1/labels", { labels: [] });
    expect(fetcher).toHaveBeenCalledWith(
      "https://api.github.com/repos/o/r/issues/1/labels",
      expect.objectContaining({ method: "POST", body: '{"labels":[]}' }),
    );
  });
});

it("reads its configuration from the environment", () => {
  const env = {
    ISSUE_NUMBER: "7",
    GITHUB_REPOSITORY: "o/r",
    GH_TOKEN: "t",
    TRIAGE_BASE_URL: "u",
    TRIAGE_MODEL: "m",
    GITHUB_EVENT_NAME: "workflow_dispatch",
  };
  expect(readConfig(env)).toMatchObject({ number: 7, manual: true, dryRun: false });
  expect(() => readConfig({ ...env, TRIAGE_MODEL: "" })).toThrow("TRIAGE_MODEL");
  expect(() => readConfig({ ...env, ISSUE_NUMBER: "x" })).toThrow("issue number");
});
