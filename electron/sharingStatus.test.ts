import { describe, expect, it, vi } from "vitest";
import { fetchSharingStatus, readSharingStatus } from "./sharingStatus.js";

const page = (server: string, live: string, web: string) => ({
  components: [
    { id: "live", state: live },
    { id: "server", state: server },
    { id: "web", state: web },
  ],
});

describe("sharing status", () => {
  it("tells sharing itself from joining in a browser", () => {
    expect(readSharingStatus(page("up", "up", "up"))).toBe("up");
    expect(readSharingStatus(page("up", "down", "up"))).toBe("down");
    expect(readSharingStatus(page("down", "up", "down"))).toBe("down");
    expect(readSharingStatus(page("up", "up", "down"))).toBe("browser");
    expect(readSharingStatus(page("unknown", "up", "up"))).toBe("unknown");
    expect(readSharingStatus({ components: [null] })).toBe("unknown");
    expect(readSharingStatus(null)).toBe("unknown");
  });

  it("claims nothing when the page cannot be read", async () => {
    const ask = (answer: () => Promise<Response>) => fetchSharingStatus(vi.fn(answer));
    expect(await ask(async () => Response.json(page("down", "up", "up")))).toBe("down");
    expect(await ask(async () => new Response("", { status: 500 }))).toBe("unknown");
    expect(await ask(async () => new Response("<html>"))).toBe("unknown");
    expect(await ask(async () => new Response("1".repeat(200_001)))).toBe("unknown");
    expect(await ask(() => Promise.reject(new Error("offline")))).toBe("unknown");
  });
});
