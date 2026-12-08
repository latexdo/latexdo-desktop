// Test-only entry point, bundled in memory. Never included in a deployment.
import worker, { OwnerIndex } from "../src/index.ts";
import { ProjectRoom } from "../src/room.ts";
export { UsageMeter } from "../src/usage.ts";
export default worker;

export class TestOwnerIndex extends OwnerIndex {
  async fetch(request) {
    const { id, created } = await request.json();
    this.ctx.storage.sql.exec(
      "UPDATE projects SET created = ? WHERE id = ?",
      created,
      id,
    );
    return new Response("ok");
  }
}

export class TestProjectRoom extends ProjectRoom {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/test/age") {
      const { createdAt } = await request.json();
      const row = this.ctx.storage.sql
        .exec("SELECT value FROM kv WHERE key = 'meta'")
        .one();
      const meta = JSON.parse(row.value);
      meta.createdAt = createdAt;
      meta.lastActiveAt = Date.now(); // Recent use must not keep the project alive.
      this.ctx.storage.sql.exec(
        "UPDATE kv SET value = ? WHERE key = 'meta'",
        JSON.stringify(meta),
      );
      this.meta = null;
      return new Response("ok");
    }
    if (path === "/test/alarm") {
      await this.alarm();
      return Response.json({ alarm: await this.ctx.storage.getAlarm() });
    }
    if (path === "/test/storage") {
      return Response.json(
        this.ctx.storage.sql
          .exec(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '_cf_%'",
          )
          .toArray(),
      );
    }
    return super.fetch(request);
  }
}
