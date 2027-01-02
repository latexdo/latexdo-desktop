// @vitest-environment node
// The sharing server's limits, with real sockets and small limits.
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import * as encoding from "lib0/encoding";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as sync from "y-protocols/sync";
import * as Y from "yjs";

const captured = vi.hoisted(() => ({ server: null }));
vi.mock("node:http", async (original) => {
  const actual = await original();
  const createServer = (...args) =>
    (captured.server = actual.default.createServer(...args));
  return { ...actual, default: { ...actual.default, createServer } };
});

let directory, port;
const timers = [];
const sockets = new Set();
const key = "host-secret";
let nextAddress = 1;
/** Everyone comes from an address of their own, except where a test shares one. */
const address = () => `10.0.0.${nextAddress++}`;
const person = (name) => ({ session: `${name}-private-session`, client: `${name}-id` });
const ada = person("ada");

function call(route, { as = ada, method = "GET", body, ip = address(), headers } = {}) {
  return fetch(`http://127.0.0.1:${port}${route}`, {
    method,
    headers: {
      "content-type": "application/json",
      "x-latexdo-session": as.session,
      "x-latexdo-client": as.client,
      "x-latexdo-client-name": "Ada",
      "x-latexdo-host-key": key,
      "x-forwarded-for": ip,
      ...headers,
    },
    body: body && JSON.stringify(body),
  });
}
async function project(ip) {
  const response = await call("/api/projects", {
    method: "POST",
    body: { name: "P" },
    ip,
  });
  expect(response.status).toBe(200);
  return (await response.json()).id;
}

/** A WebSocket client that can send what a browser's own cannot. */
async function connect(id, { file = "main.tex", ip = address(), route, origin } = {}) {
  const query = new URLSearchParams({
    session: ada.session,
    clientId: ada.client,
    path: file,
  });
  const socket = net.connect(port, "127.0.0.1");
  sockets.add(socket);
  await once(socket, "connect");
  socket.write(
    [
      `GET ${route ?? `/api/projects/${id}/files/collaborate`}?${query} HTTP/1.1`,
      "Host: localhost",
      "Upgrade: websocket",
      "Connection: Upgrade",
      "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
      `X-Forwarded-For: ${ip}`,
      ...(origin ? [`Origin: ${origin}`] : []),
      "\r\n",
    ].join("\r\n"),
  );
  const client = {
    socket,
    status: 0,
    pongs: [],
    pings: 0,
    closed: null,
    ended: once(socket, "close"),
  };
  let buffer = Buffer.alloc(0);
  const head = Promise.withResolvers();
  socket.on("error", () => undefined);
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    if (!client.status) {
      const end = buffer.indexOf("\r\n\r\n");
      if (end < 0) return;
      client.status = Number(buffer.toString("latin1").split(" ")[1]);
      buffer = buffer.subarray(end + 4);
      head.resolve();
    }
    while (buffer.length >= 2) {
      let length = buffer[1] & 127;
      let start = 2;
      if (length === 126) [length, start] = [buffer.readUInt16BE(2), 4];
      else if (length === 127) [length, start] = [buffer.readUInt32BE(6), 10];
      if (buffer.length < start + length) return;
      const payload = buffer.subarray(start, start + length);
      const opcode = buffer[0] & 15;
      if (opcode === 8) client.closed = payload.readUInt16BE(0);
      if (opcode === 9) client.pings += 1;
      if (opcode === 10) client.pongs.push(payload.toString());
      buffer = buffer.subarray(start + length);
    }
  });
  await head.promise;
  client.send = (payload, { opcode = 2, fin = true } = {}) => {
    const data = Buffer.from(payload);
    const header =
      data.length < 126
        ? Buffer.from([0, 0x80 | data.length])
        : data.length < 65536
          ? Buffer.from([0, 0x80 | 126, data.length >> 8, data.length & 255])
          : Buffer.concat([Buffer.from([0, 0x80 | 127, 0, 0, 0, 0]), Buffer.alloc(4)]);
    if (data.length >= 65536) header.writeUInt32BE(data.length, 6);
    header[0] = (fin ? 0x80 : 0) | opcode;
    // An empty mask leaves the bytes as they are.
    socket.write(Buffer.concat([header, Buffer.alloc(4), data]));
  };
  return client;
}
/** The message that types this text into an empty document. */
function typing(text) {
  const doc = new Y.Doc();
  doc.getText("content").insert(0, text);
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 0);
  sync.writeUpdate(encoder, Y.encodeStateAsUpdate(doc));
  return encoding.toUint8Array(encoder);
}
const saved = (id, file = "main.tex") =>
  readFile(path.join(directory, "projects", id, "files", file), "utf8").catch(() => "");

beforeAll(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "latexdo-limits-"));
  for (const [name, value] of Object.entries({
    HOST: "127.0.0.1",
    PORT: "0",
    DATA_DIR: directory,
    ALLOWED_ORIGINS: "https://collab.example.org",
    ACCESS_LOG: "no",
    TRUST_PROXY: "yes",
    CREATE_KEY: key,
    RATE_MAX: "8",
    CREATE_RATE_MAX: "2",
    RATE_WINDOW_MS: "300",
    MAX_PROJECT_FILES: "5",
    MAX_FILE_BYTES: "300000",
    MAX_PROJECT_BYTES: "400000",
    MAX_WS_FRAME_BYTES: "250000",
    MAX_DOC_CHARS: "200000",
    MAX_ROOMS: "3",
    MAX_ROOM_CONNECTIONS: "2",
    MAX_CONNECTIONS: "4",
    WS_IDLE_MS: "400",
    WS_HEARTBEAT_MS: "50",
    ROOM_PERSIST_DELAY_MS: "10",
    ROOM_EVICTION_MS: "60000",
  }))
    vi.stubEnv(`LATEXDO_COLLAB_${name}`, value);
  const real = setInterval;
  vi.spyOn(globalThis, "setInterval").mockImplementation((...args) => {
    const timer = real(...args);
    timers.push(timer);
    return timer;
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
  await import("./server.mjs");
  if (!captured.server.listening) await once(captured.server, "listening");
  port = captured.server.address().port;
});
afterEach(async () => {
  const open = [...sockets].filter((socket) => !socket.destroyed);
  for (const socket of open) socket.destroy();
  sockets.clear();
  await new Promise((resolve) => setTimeout(resolve, 30));
});
afterAll(async () => {
  for (const timer of timers) clearInterval(timer);
  captured.server.closeAllConnections();
  if (captured.server.listening)
    await new Promise((resolve) => captured.server.close(resolve));
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

describe("large edits from the desktop app", () => {
  const text = "\\bibitem{a} Gardens.\n".repeat(8000);

  it("joins a message that arrives in several frames, and answers a ping between them", async () => {
    const id = await project();
    const client = await connect(id);
    const message = typing(text);
    // As Chromium does it: parts of 131,000 bytes, the last one marked.
    client.send(message.subarray(0, 131_000), { fin: false });
    client.send("still there?", { opcode: 9 });
    client.send(message.subarray(131_000), { opcode: 0 });
    await vi.waitFor(async () => expect(await saved(id)).toBe(text));
    expect(client.pongs).toEqual(["still there?"]);
    expect(client.closed).toBeNull();
    // The connection goes on as before.
    client.send("again?", { opcode: 9 });
    await vi.waitFor(() => expect(client.pongs).toHaveLength(2));
  });

  it.each([
    ["a part without a beginning", [["x", { opcode: 0 }]], 1003],
    [
      "a new message inside another",
      [
        ["x", { fin: false }],
        ["y", {}],
      ],
      1003,
    ],
    ["a ping in parts", [["x", { opcode: 9, fin: false }]], 1003],
    [
      "parts that are too large together",
      [
        [Buffer.alloc(200_000), { fin: false }],
        [Buffer.alloc(100_000), { opcode: 0, fin: false }],
      ],
      1009,
    ],
    [
      "endless small parts",
      [
        ["", { fin: false }],
        ...Array.from({ length: 1100 }, () => ["", { opcode: 0, fin: false }]),
      ],
      1009,
    ],
    ["a document that is too large", [[typing("x".repeat(210_000)), {}]], 1009],
  ])("closes the connection for %s", async (_name, messages, code) => {
    const client = await connect(await project());
    for (const [payload, options] of messages) client.send(payload, options);
    await vi.waitFor(() => expect(client.closed).toBe(code));
    await client.ended;
  });
});

describe("limits", () => {
  it("lets only the host create and list projects", async () => {
    for (const wrong of ["", "guess"]) {
      const headers = { "x-latexdo-host-key": wrong };
      const list = await call("/api/projects", { headers });
      const made = await call("/api/projects", { method: "POST", body: {}, headers });
      expect([list.status, made.status]).toEqual([403, 403]);
    }
  });

  it("slows down one address, not the others, and forgives it later", async () => {
    const ip = address();
    const health = (from) =>
      call("/api/health", { ip: from }).then(({ status }) => status);
    for (let count = 0; count < 8; count += 1) expect(await health(ip)).toBe(200);
    expect(await health(`${ip}, 192.168.0.1`)).toBe(429);
    expect(await health(address())).toBe(200);
    expect((await connect("any", { ip })).status).toBe(429);
    await vi.waitFor(async () => expect(await health(ip)).toBe(200), {
      timeout: 2000,
      interval: 350,
    });
  });

  it("limits how fast one address creates projects", async () => {
    const ip = address();
    await project(ip);
    await project(ip);
    for (const route of ["/api/projects", "/api/projects/open"]) {
      const as = person(`new-${route.length}`);
      const response = await call(route, { method: "POST", body: {}, ip, as });
      expect(response.status).toBe(429);
    }
  });

  it("limits how many files and folders a project has", async () => {
    const id = await project();
    const add = (name, type) =>
      call(`/api/projects/${id}/files`, {
        method: "POST",
        body: { relativePath: name, type },
      });
    const results = [];
    for (let n = 0; n < 6; n += 1)
      results.push((await add(`f${n}.tex`, "file")).status);
    expect(results.at(-1)).toBe(413);
    expect((await add("folder", "directory")).status).toBe(413);
  });

  it("limits the people in a document and on the server", async () => {
    const id = await project();
    const statuses = [];
    for (let n = 0; n < 3; n += 1) statuses.push((await connect(id)).status);
    expect(statuses).toEqual([101, 101, 503]);
    for (const file of ["b.tex", "b.tex"])
      statuses.push((await connect(id, { file })).status);
    expect(statuses.slice(3)).toEqual([101, 101]);
    expect((await connect(id, { file: "c.tex" })).status).toBe(503);
  });

  it("releases documents nobody has open, and keeps their text, when it needs the room", async () => {
    const id = await project();
    const first = await connect(id, { file: "one.tex" });
    expect([first.status, first.closed]).toEqual([101, null]);
    first.send(typing("First"));
    await vi.waitFor(async () => expect(await saved(id, "one.tex")).toBe("First"));
    first.socket.destroy();
    await new Promise((resolve) => setTimeout(resolve, 30));
    const kept = [];
    for (const file of ["two.tex", "three.tex", "four.tex"])
      kept.push(await connect(id, { file }));
    expect(kept.map(({ status }) => status)).toEqual([101, 101, 101]);
    // Three are open now, which is all there is room for.
    expect((await connect(id, { file: "one.tex" })).status).toBe(503);
    expect(await saved(id, "one.tex")).toBe("First");
  });

  it("pings, and lets go of a connection that stays silent", async () => {
    const client = await connect(await project());
    await vi.waitFor(() => expect(client.pings).toBeGreaterThan(1));
    await client.ended;
    expect(client.closed).toBe(1001);
  });

  it("refuses live editing from another site or on another address", async () => {
    const id = await project();
    expect((await connect(id, { origin: "https://evil.example" })).status).toBe(403);
    expect((await connect(id, { route: "/api/other" })).status).toBe(404);
  });
});

it("takes the last edit of someone who drops off, then lets them go at once", async () => {
  const id = await project();
  const [leaving, staying] = [await connect(id), await connect(id)];
  leaving.send(typing("Typed on the train"));
  leaving.socket.end();
  await vi.waitFor(async () => expect(await saved(id)).toBe("Typed on the train"));
  // Two is the limit here, so there is only room if the first one is gone.
  await leaving.ended;
  expect((await connect(id)).status).toBe(101);
  expect(staying.closed).toBeNull();
});

it("saves what was just typed before it stops", async () => {
  const id = await project();
  const client = await connect(id);
  const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined);
  // Its last resort, a forced stop after five seconds, is not waited for.
  const later = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation((run, delay, ...rest) =>
    later(delay === 5_000 ? () => {} : run, delay, ...rest),
  );
  const close = vi.spyOn(captured.server, "close").mockImplementation((done) => done());
  client.send(typing("Last words"));
  client.send("?", { opcode: 9 });
  await vi.waitFor(() => expect(client.pongs).toHaveLength(1));
  process.listeners("SIGTERM").at(-1)("SIGTERM");
  await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
  expect(await saved(id)).toBe("Last words");
  close.mockRestore();
});
