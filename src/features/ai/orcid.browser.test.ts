import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fetchOrcidProfile } from "./orcid";

const id = "0000-0002-1825-0097";
const reply = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status });
const answers = (details: Response, works: Response) =>
  vi.fn(async (url: string) => (url.endsWith("/works") ? works : details));

beforeEach(() => {
  delete (window as { latexdo?: unknown }).latexdo;
});
afterEach(() => vi.unstubAllGlobals());

it("reads a public record without the desktop app", async () => {
  const fetch = answers(
    reply(200, {
      name: { "given-names": { value: "Ada" }, "family-name": { value: "L" } },
    }),
    reply(200, { group: [] }),
  );
  vi.stubGlobal("fetch", fetch);
  await expect(fetchOrcidProfile(`https://orcid.org/${id}`)).resolves.toEqual({
    name: "Ada L",
    papers: [],
  });
  expect(fetch.mock.calls.every(([url]) => url.includes(`/${id}/`))).toBe(true);
});

it("still lists the papers when the name is private", async () => {
  vi.stubGlobal("fetch", answers(reply(403), reply(200, { group: [] })));
  await expect(fetchOrcidProfile(id)).resolves.toEqual({ name: "", papers: [] });
});

it("explains a wrong iD, an unknown iD and a server problem", async () => {
  const fetch = answers(reply(404), reply(404));
  vi.stubGlobal("fetch", fetch);
  await expect(fetchOrcidProfile("me")).rejects.toThrow("valid ORCID iD");
  expect(fetch).not.toHaveBeenCalled();
  await expect(fetchOrcidProfile(id)).rejects.toThrow("No public ORCID record");
  vi.stubGlobal("fetch", answers(reply(200), reply(500)));
  await expect(fetchOrcidProfile(id)).rejects.toThrow("500");
});
