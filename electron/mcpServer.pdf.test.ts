// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { samplePdf } from "./__tests__/samplePdf.js";
import { LinkedResultsMcp } from "./mcpServer.js";

let root: string;
let server: LinkedResultsMcp;
let sent: any[];
async function request(method: string, params: object = {}) {
  await server.receive(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }));
  return sent.pop();
}
async function problem(name: string, args: object) {
  const { result } = await request("tools/call", { name, arguments: args });
  expect(result.isError).toBe(true);
  return result.content[0].text as string;
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(os.tmpdir(), "latexdo-mcp-pdf-")));
  sent = [];
  server = new LinkedResultsMcp(root, (message) => sent.push(message), {});
});
afterEach(async () => {
  await server.close();
  await rm(root, { recursive: true, force: true });
});

it("answers a ping", async () => {
  expect((await request("ping")).result).toEqual({});
});

it("explains why another paper's PDF cannot be used", async () => {
  await writeFile(path.join(root, "plain.pdf"), samplePdf(["Nothing linked here."]));
  await mkdir(path.join(root, "folder.pdf"));
  expect(await problem("read_pdf_results", { pdf: "folder.pdf" })).toContain(
    "smaller than 128 MB",
  );
  const none = await problem("read_pdf_results", { pdf: "plain.pdf" });
  expect(none).toMatch(/result/i);
  expect(await problem("add_baseline", { pdf: "plain.pdf", result: "acc" })).toBe(none);
  expect(await problem("read_pdf_results", { pdf: "../outside.pdf" })).not.toBe(none);
});

it("refuses arguments of the wrong kind", async () => {
  expect(await problem("read_pdf_results", { pdf: 5 })).toBe('"pdf" must be text.');
  expect(await problem("read_pdf_results", { pdf: "" })).toBe('"pdf" must be text.');
});
