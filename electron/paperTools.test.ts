// @vitest-environment node
import { expect, it } from "vitest";
import { Http } from "./library/http.js";
import { checkLinks, htmlToText, publicUrl, readWebText } from "./paperTools.js";

const web = (pages: Record<string, unknown>) =>
  new Http({
    userAgent: "test",
    fetch: (async (input: string | URL | Request) => {
      const url = String(input);
      if (!(url in pages)) return new Response("{}", { status: 404 });
      const page = pages[url];
      return typeof page === "number"
        ? new Response("", { status: page })
        : new Response(typeof page === "string" ? page : JSON.stringify(page));
    }) as typeof fetch,
  });

it("refuses addresses that are not on the public web", () => {
  for (const url of [
    "http://localhost/a",
    "http://127.0.0.1/",
    "http://[::1]/",
    "http://2130706433/",
    "http://printer/",
    "http://nas.local/",
    "file:///etc/passwd",
    "https://me:secret@example.org/",
  ])
    expect(publicUrl(url), url).toBeNull();
  expect(publicUrl("https://example.org/cfp")).toBe("https://example.org/cfp");
});

it("reads a call for papers as text", async () => {
  expect(
    htmlToText(
      "<head><title>x</title></head><header>Top</header><script>if (a < b) {}</script><ul><li>At most 10&nbsp;pages &amp; more</li></ul>",
    ),
  ).toBe("Top\n\n- At most 10 pages & more");
  const http = web({
    "https://a.org/cfp": `<p>${"Submit at most ten pages. ".repeat(20)}</p>`,
    "https://a.org/app": "<div id=root></div>",
  });
  expect((await readWebText(http, "https://a.org/cfp")).text).toContain("ten pages");
  await expect(readWebText(http, "https://a.org/app")).rejects.toThrow("Paste");
  await expect(readWebText(http, "nonsense")).rejects.toThrow("web address");
});

it("looks behind data and code links", async () => {
  const github = "https://api.github.com/repos";
  const reports = await checkLinks(
    web({
      [`${github}/me/good`]: {
        license: { spdx_id: "MIT" },
        pushed_at: "2026-01-02T00:00:00Z",
      },
      [`${github}/me/good/contents/`]: [
        { name: "README.md" },
        { name: "requirements.txt" },
      ],
      [`${github}/me/bare`]: { license: null },
      [`${github}/me/bare/contents/`]: [{ name: "run.py" }],
      [`${github}/me/empty`]: {},
      [`${github}/me/busy`]: 403,
      "https://zenodo.org/api/records/12": {
        files: [{}],
        metadata: { access_right: "open", license: { id: "cc-by-4.0" } },
      },
      "https://zenodo.org/api/records/13": {
        files: [],
        metadata: { access_right: "restricted" },
      },
      "https://lab.example.org/data": "x",
    }),
    [
      "https://github.com/me/good.git",
      "https://github.com/me/bare/tree/main",
      "https://github.com/me/empty",
      "https://github.com/me/gone",
      "https://github.com/me/busy",
      "https://doi.org/10.5281/zenodo.12",
      "https://zenodo.org/records/13",
      "https://lab.example.org/data",
      "http://192.168.0.1/data",
    ],
  );
  expect(reports.map(({ kind, state }) => `${kind} ${state}`)).toEqual([
    "repository ok",
    "repository ok",
    "repository empty",
    "repository missing",
    "repository unknown",
    "archive ok",
    "archive ok",
    "page ok",
    "page unknown",
  ]);
  expect(reports[0]!.found).toEqual([
    "README",
    "MIT license",
    "requirements.txt",
    "last changed 2026-01-02",
  ]);
  expect(reports[1]!.problems.join(" ")).toMatch(/README.*license.*dependencies/);
  expect(reports[6]!.summary).toContain("restricted");
});
