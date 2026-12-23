// @vitest-environment node
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hotcrpPid, hotcrpSite, readMessages } from "./hotcrp.js";
import { registerPaperToolsIpc } from "./paperToolsIpc.js";

const { showMessageBox, secrets } = vi.hoisted(() => ({
  showMessageBox: vi.fn(),
  secrets: new Map<string, string>(),
}));
vi.mock("electron", () => ({
  BrowserWindow: { fromWebContents: () => null },
  dialog: { showMessageBox },
}));
vi.mock("./ai/secretStorage.js", () => ({
  getCredential: async (id: string) => secrets.get(id) ?? null,
  hasCredential: async (id: string) => secrets.has(id),
  setCredential: async (id: string, value: string) => void secrets.set(id, value),
  deleteCredential: async (id: string) => void secrets.delete(id),
}));

/** Answers as https://hotcrp.com/devel/api describes. */
let server: Server;
let stored: { title: string; modified_at: number; pdf: string };
let calls: string[];
let redirect: boolean;
const site = "https://conf.example.org/icse27";
const pdf = new TextEncoder().encode("%PDF-1.7 new");
const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
const invoke = (channel: string, ...args: unknown[]) =>
  handlers.get(channel)!({ sender: {} }, ...args);

beforeEach(async () => {
  secrets.clear();
  calls = [];
  redirect = false;
  showMessageBox.mockReset();
  stored = { title: "My Paper", modified_at: 100, pdf: "old" };
  server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString()));
    request.on("end", () => {
      const url = new URL(request.url!, "http://x");
      const dry = url.searchParams.get("dry_run") === "1";
      calls.push(`${request.method}${dry ? " dry" : ""}`);
      const answer = (status: number, value: object) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(value));
      };
      if (redirect) {
        response.writeHead(302, { location: "/elsewhere" });
        return response.end();
      }
      if (request.headers.authorization !== "bearer hct_goodtoken")
        return answer(401, { ok: false });
      if (url.pathname !== "/icse27/api/paper" || url.searchParams.get("p") !== "42")
        return answer(404, {
          ok: false,
          message_list: [{ status: 2, message: "<0>Submission #7 does not exist" }],
        });
      if (request.method === "GET")
        return answer(200, {
          ok: true,
          paper: { object: "paper", pid: 42, status: "submitted", ...stored },
        });
      const sent = JSON.parse(body) as {
        if_unmodified_since: number;
        submission: { content_base64: string };
      };
      if (sent.if_unmodified_since < stored.modified_at)
        return answer(200, { ok: true, valid: false, conflict: true });
      if (!dry) {
        stored.pdf = Buffer.from(sent.submission.content_base64, "base64").toString();
        stored.modified_at += 1;
      }
      answer(200, {
        ok: true,
        valid: true,
        message_list: [{ status: 1, message: "<5>Too <b>many</b> pages" }],
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  registerPaperToolsIpc({
    ipcMain: {
      handle: (channel: string, handler: unknown) =>
        void handlers.set(channel, handler as never),
    },
    appVersion: "1",
    fetch: ((url: string, init: RequestInit) =>
      fetch(url.replace("https://conf.example.org", origin), init)) as typeof fetch,
  });
});
afterEach(() => new Promise<void>((resolve) => void server.close(() => resolve())));

it("reads site addresses, numbers and messages", () => {
  expect(hotcrpSite("conf.example.org/icse27/paper/42?x=1")).toBe(site);
  expect(hotcrpSite("https://a.hotcrp.com/")).toBe("https://a.hotcrp.com");
  for (const bad of ["", "http://a.hotcrp.com", "https://localhost", "ftp://a.org"])
    expect(() => hotcrpSite(bad), bad).toThrow("address");
  expect(hotcrpPid("#42")).toBe(42);
  for (const bad of ["", "new", "-1", "1.5", "1&dry_run=0"])
    expect(() => hotcrpPid(bad), bad).toThrow("number");
  expect(readMessages([{ status: 2, message: "<0>a < b" }, { status: 2 }, 3])).toEqual([
    { level: "error", text: "a < b" },
  ]);
});

it("changes nothing on the site until the person agrees", async () => {
  await expect(invoke("hotcrp:check", site, "42", "submission", pdf)).rejects.toThrow(
    "token",
  );
  await invoke("hotcrp:save-token", site, "hct_goodtoken");
  expect(await invoke("hotcrp:check", site, "42", "submission", pdf)).toMatchObject({
    accepted: true,
    paper: { pid: 42, title: "My Paper" },
    messages: [{ level: "warning", text: "Too many pages" }],
  });
  showMessageBox.mockResolvedValueOnce({ response: 1 });
  expect(await invoke("hotcrp:upload", site, "42", "submission", pdf)).toEqual({
    status: "cancelled",
  });
  expect(stored.pdf).toBe("old");
  expect(calls).not.toContain("POST");

  showMessageBox.mockResolvedValueOnce({ response: 0 });
  expect(await invoke("hotcrp:upload", site, "42", "submission", pdf)).toMatchObject({
    status: "uploaded",
  });
  expect(stored.pdf).toBe("%PDF-1.7 new");
  const shown = showMessageBox.mock.lastCall![0];
  expect(shown.message).toContain("#42");
  expect(shown.detail).toMatch(/My Paper[\s\S]*Too many pages/);
});

it("does not overwrite an edit made while the question was open", async () => {
  await invoke("hotcrp:save-token", site, "hct_goodtoken");
  showMessageBox.mockImplementationOnce(async () => {
    stored.modified_at += 5;
    return { response: 0 };
  });
  expect(await invoke("hotcrp:upload", site, "42", "submission", pdf)).toMatchObject({
    status: "refused",
    messages: [{ text: expect.stringContaining("changed on the site") }],
  });
  expect(stored.pdf).toBe("old");
});

it("explains a wrong token, number, PDF or address", async () => {
  await invoke("hotcrp:save-token", site, "hct_wrongtoken");
  const check = (pid: string, data: Uint8Array = pdf) =>
    invoke("hotcrp:check", site, pid, "submission", data);
  await expect(check("42")).rejects.toThrow("refused the API token");
  await invoke("hotcrp:save-token", site, "hct_goodtoken");
  await expect(check("7")).rejects.toThrow("Submission #7 does not exist");
  await expect(check("42", new Uint8Array([1, 2]))).rejects.toThrow("Compile");
  await expect(invoke("hotcrp:check", site, "42", "title", pdf)).rejects.toThrow(
    "valid",
  );
  redirect = true;
  await expect(check("42")).rejects.toThrow("could not be reached");
  await expect(invoke("hotcrp:save-token", site, "a b")).rejects.toThrow("token");
  await invoke("hotcrp:save-token", site, null);
  expect(await invoke("hotcrp:has-token", site)).toBe(false);
});
