import { afterEach, describe, expect, it, vi } from "vitest";
import { acceptedTitles, fetchAcceptedPapers, researchTrack } from "./venues.js";

const list = (titles: string[]) =>
  `<div id="event-overview"><table>${titles
    .map((title) => `<tr><a href="#" data-event-modal="x">${title}</a></tr>`)
    .join("")}</table></div><a data-event-modal="y">Keynote</a>`;
const many = Array.from({ length: 20 }, (_, index) => `Paper number ${index}`);

afterEach(() => vi.unstubAllGlobals());

describe("the lists of accepted papers", () => {
  it("finds the research track and not a side event", () => {
    const html = ["icse-2026-demos", "icse-2026-research-track", "icse-2026-posters"]
      .map((track) => `<a href="https://conf.researchr.org/track/icse-2026/${track}">`)
      .join("");
    expect(researchTrack(html, "icse-2026")).toBe(
      "https://conf.researchr.org/track/icse-2026/icse-2026-research-track",
    );
    expect(researchTrack("", "icse-2026")).toBeNull();
  });

  it("reads only the titles of the list, as plain text", () => {
    expect(acceptedTitles(list(["Q &amp; A", "Q &amp; A", "Two"]))).toEqual([
      "Q & A",
      "Two",
    ]);
    expect(acceptedTitles("<p>Soon</p>")).toEqual([]);
  });

  it("asks for the conference and never for a paper", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      asked.push(url);
      return Promise.resolve(
        new Response(
          url.includes("/home/")
            ? "https://conf.researchr.org/track/icse-2026/icse-2026-research-track"
            : list(many),
        ),
      );
    });
    expect((await fetchAcceptedPapers("ICSE", 2026, "test"))?.titles).toHaveLength(20);
    expect(asked).toHaveLength(2);
  });

  it("says that it is not out yet, and does not mistake an outage for that", async () => {
    vi.stubGlobal("fetch", (url: string) =>
      Promise.resolve(
        url.includes("crossref")
          ? Response.json({ message: { items: [] } })
          : new Response("", { status: 404 }),
      ),
    );
    expect(await fetchAcceptedPapers("ICSE", 2027, "test")).toBeNull();
    vi.stubGlobal("fetch", () => Promise.resolve(new Response("", { status: 503 })));
    await expect(fetchAcceptedPapers("ICSE", 2027, "test")).rejects.toThrow("503");
    await expect(fetchAcceptedPapers("NOPE", 2027, "test")).rejects.toThrow();
  });
});
