import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

// Use the same runtime and bundler as the installed Wrangler, without starting
// a deployed service or adding test hooks to the production Worker.
const requireWrangler = createRequire(import.meta.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = requireWrangler("miniflare");
const { build } = requireWrangler("esbuild");
const year = 365 * 24 * 60 * 60 * 1000;
let mf;
before(async () => {
  const built = await build({
    entryPoints: [fileURLToPath(new URL("./retention.worker.js", import.meta.url))],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    external: ["cloudflare:workers"],
  });
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: built.outputFiles[0].text,
      compatibilityDate: "2026-08-11",
      durableObjects: {
        PROJECTS: { className: "TestProjectRoom", useSQLite: true },
        OWNERS: { className: "TestOwnerIndex", useSQLite: true },
        USAGE: { className: "UsageMeter", useSQLite: true },
      },
    }),
  );
});
after(async () => {
  await mf?.dispose();
});

async function project() {
  const session = randomUUID();
  const headers = {
    "x-latexdo-session": session,
    "x-latexdo-client": randomUUID(),
    "content-type": "application/json",
  };
  const request = (path, init = {}) =>
    mf.dispatchFetch(`http://localhost${path}`, {
      ...init,
      headers: { ...headers, ...init.headers },
    });
  const created = await request("/api/projects", {
    method: "POST",
    body: JSON.stringify({ name: "enc1:test" }),
  });
  assert.equal(created.status, 200);
  const { id } = await created.json();
  const namespace = await mf.getDurableObjectNamespace("PROJECTS");
  const room = namespace.get(namespace.idFromName(id));
  const age = (createdAt) =>
    room.fetch("http://room/test/age", {
      method: "POST",
      body: JSON.stringify({ createdAt }),
    });
  return { id, session, request, room, age };
}

test("recent activity cannot extend retention; expired HTTP access deletes storage", async () => {
  const p = await project();
  const deadline = Date.now() + 60_000;
  await p.age(deadline - year);
  assert.equal((await p.request(`/api/projects/${p.id}/files`)).status, 200);
  const alarm = await (await p.room.fetch("http://room/test/alarm")).json();
  assert.equal(alarm.alarm, deadline);
  await p.age(Date.now() - year);
  const expired = await p.request(`/api/projects/${p.id}/files`);
  assert.equal(expired.status, 404);
  assert.equal((await expired.json()).code, "project-expired");
  assert.deepEqual(await (await p.room.fetch("http://room/test/storage")).json(), []);
  // Repeated access and alarm delivery must not query a deleted SQL schema.
  assert.equal((await p.request(`/api/projects/${p.id}/files`)).status, 404);
  await p.room.fetch("http://room/test/alarm");
});

test("cleanup expires active projects without a user request", async () => {
  const p = await project();
  await p.age(Date.now() - year);
  await p.room.fetch("http://room/test/alarm");
  assert.deepEqual(await (await p.room.fetch("http://room/test/storage")).json(), []);
  assert.deepEqual((await (await p.request("/api/projects")).json()).projects, []);
  assert.equal((await p.request(`/api/projects/${p.id}/files`)).status, 404);
});

test("an already connected editor is cut off at expiry", async () => {
  const p = await project();
  const connected = await p.request(
    `/api/projects/${p.id}/files/collaborate?path=main.tex`,
    {
      headers: { upgrade: "websocket" },
    },
  );
  assert.equal(connected.status, 101);
  const socket = connected.webSocket;
  socket.accept();
  const closed = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Expired socket remained open")),
      5000,
    );
    socket.addEventListener("close", (event) => {
      clearTimeout(timer);
      resolve(event);
    });
  });
  await p.age(Date.now() - year);
  socket.send(new Uint8Array([12, 0]));
  assert.equal((await closed).code, 1008);
  assert.deepEqual(await (await p.room.fetch("http://room/test/storage")).json(), []);
});

test("owner lists are private and omit expired projects", async () => {
  const p = await project();
  const other = await mf.dispatchFetch("http://localhost/api/projects", {
    headers: { "x-latexdo-session": randomUUID(), "x-latexdo-client": randomUUID() },
  });
  assert.deepEqual((await other.json()).projects, []);
  assert.equal((await (await p.request("/api/projects")).json()).projects.length, 1);
  const owners = await mf.getDurableObjectNamespace("OWNERS");
  const owner = owners.get(
    owners.idFromName(`owner:${createHash("sha256").update(p.session).digest("hex")}`),
  );
  await owner.fetch("http://owner/test/age", {
    method: "POST",
    body: JSON.stringify({ id: p.id, created: Date.now() - year }),
  });
  assert.deepEqual((await (await p.request("/api/projects")).json()).projects, []);
});

test("only the owner can delete a project, even an invited admin cannot", async () => {
  const p = await project();
  const base = `/api/projects/${p.id}`;
  const stranger = {
    "x-latexdo-session": randomUUID(),
    "x-latexdo-client": randomUUID(),
  };
  assert.equal(
    (await p.request(base, { method: "DELETE", headers: stranger })).status,
    403,
  );
  const { token } = await (await p.request(`${base}/share`, { method: "POST" })).json();
  const guestClient = randomUUID();
  const guest = { "x-latexdo-session": randomUUID(), "x-latexdo-client": guestClient };
  assert.equal(
    (
      await p.request(`/api/shares/${token}/open`, {
        method: "POST",
        headers: guest,
        body: JSON.stringify({ askToJoin: true }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await p.request(`/api/shares/${token}/pending/${guestClient}`, {
        method: "POST",
        body: JSON.stringify({ action: "approve", role: "admin" }),
      })
    ).status,
    200,
  );
  const permissions = await p.request(`/api/shares/${token}/permissions`, {
    headers: guest,
  });
  assert.equal((await permissions.json()).currentUserRole, "admin");
  const refused = await p.request(base, { method: "DELETE", headers: guest });
  assert.equal(refused.status, 403);
  assert.match((await refused.json()).error, /Only the owner/);
  assert.equal((await p.request(`${base}/files`)).status, 200);
  assert.equal((await (await p.request("/api/projects")).json()).projects.length, 1);
  assert.equal((await p.request(base, { method: "DELETE" })).status, 200);
  assert.equal((await p.request(`${base}/files`)).status, 404);
  assert.deepEqual((await (await p.request("/api/projects")).json()).projects, []);
});
