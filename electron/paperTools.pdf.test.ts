// @vitest-environment node
import { describe, expect, it } from "vitest";
import { samplePdf } from "./__tests__/samplePdf.js";
import { Http } from "./library/http.js";
import { readPaper } from "./paperExperiment.js";
import { checkLink, readPaperText, readWebText } from "./paperTools.js";

const sentence = "We submit at most ten pages about retrieval and its many uses. ";
const web = (pages: Record<string, () => Response>) =>
  new Http({
    userAgent: "test",
    fetch: (async (input: string | URL | Request) =>
      pages[String(input)]?.() ?? new Response("{}", { status: 404 })) as typeof fetch,
  });
const pdf =
  (text: string, type = "application/pdf") =>
  () =>
    new Response(new Uint8Array(samplePdf([text])), {
      headers: { "content-type": type },
    });
const json = (value: unknown) => () => new Response(JSON.stringify(value));

describe("reading papers", () => {
  it("reads every page and finds the code behind its links", async () => {
    const { text, repositories } = await readPaper(
      new Uint8Array(
        samplePdf(
          [sentence.repeat(8), `Second page. ${sentence.repeat(4)}`],
          ["https://github.com/me/linked", "https://github.com/features/actions"],
        ),
      ),
    );
    expect(text).toContain("retrieval");
    expect(text).toContain("Second page.");
    expect(repositories).toEqual(["https://github.com/me/linked"]);
  });

  it("says that a scan has no text", async () => {
    await expect(readPaper(new Uint8Array(samplePdf(["Short."])))).rejects.toThrow(
      "no readable text",
    );
  });
});

describe("web addresses that serve a PDF", () => {
  it("reads them by name or by what the server says", async () => {
    const http = web({
      "https://a.org/cfp.pdf": pdf(sentence.repeat(10)),
      "https://a.org/download": pdf(sentence.repeat(10)),
    });
    for (const url of ["https://a.org/cfp.pdf", "https://a.org/download"]) {
      const answer = await readWebText(http, url);
      expect(answer).toMatchObject({ url });
      expect(answer.text).toContain("at most ten pages");
    }
  });

  it("takes the first address that really holds the paper", async () => {
    const http = web({
      "https://a.org/login.pdf": () => new Response("<html>Log in</html>"),
      "https://a.org/scan.pdf": pdf("Short."),
      "https://a.org/paper.pdf": pdf(sentence.repeat(10)),
    });
    const bad = ["http://localhost/x.pdf", "https://a.org/login.pdf"];
    await expect(
      readPaperText(http, [
        ...bad,
        "https://a.org/scan.pdf",
        "https://a.org/paper.pdf",
      ]),
    ).resolves.toMatchObject({ url: "https://a.org/paper.pdf" });
    await expect(readPaperText(http, bad)).resolves.toBeNull();
  });
});

describe("GitLab links", () => {
  const api = "https://gitlab.com/api/v4/projects/group%2Fsub%2Fcode";
  const tree = `${api}/repository/tree?per_page=100`;
  const check = (pages: Record<string, () => Response>) =>
    checkLink(web(pages), "https://gitlab.com/group/sub/code/-/tree/main");

  it("lists what a repository holds", async () => {
    const report = await check({
      [api]: json({ last_activity_at: "2026-01-02T00:00:00Z" }),
      [tree]: json([{ name: "README.md" }, { name: "LICENSE" }, {}]),
    });
    expect(report).toMatchObject({ kind: "repository", state: "ok" });
    expect(report.found.join(" ")).toMatch(/readme/i);
  });

  it("tells an empty repository from a missing or a broken one", async () => {
    const project = json({ last_activity_at: "2026-01-02T00:00:00Z" });
    expect((await check({ [api]: project })).state).toBe("empty");
    expect((await check({ [api]: project, [tree]: json([]) })).state).toBe("empty");
    const missing = await check({});
    expect(missing.kind).toBe("repository");
    expect(["ok", "empty"]).not.toContain(missing.state);
    const broken = await check({
      [api]: project,
      [tree]: () => new Response("", { status: 403 }),
    });
    expect(["ok", "empty"]).not.toContain(broken.state);
  });
});

it("reports web pages and GitHub answers that fail", async () => {
  const gone = await checkLink(
    web({ "https://a.org/data": () => new Response("", { status: 410 }) }),
    "https://a.org/data",
  );
  expect(["ok", "empty"]).not.toContain(gone.state);
  const repository = "https://api.github.com/repos/me/code";
  const limited = await checkLink(
    web({
      [repository]: json({ license: null }),
      [`${repository}/contents/`]: () => new Response("", { status: 403 }),
    }),
    "https://github.com/me/code",
  );
  expect(["ok", "empty"]).not.toContain(limited.state);
});
