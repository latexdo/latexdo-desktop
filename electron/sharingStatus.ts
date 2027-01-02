/*
 * Whether sharing works, as the public status page sees it
 * (https://status.latexdo.org). Only asked while a project is shared or the
 * Share window is open, and nothing about the person or the project is sent.
 */

export const statusPageUrl = "https://status.latexdo.org/";

/**
 * "browser": only people who join in a web browser are affected.
 * "unknown": the page cannot be reached or does not know, which says nothing
 * about sharing itself.
 */
export type SharingStatus = "up" | "down" | "browser" | "unknown";

const maxBytes = 200_000;

export function readSharingStatus(value: unknown): SharingStatus {
  const components = (value as { components?: unknown } | null)?.components;
  if (!Array.isArray(components)) return "unknown";
  const state = (id: string): unknown =>
    components.find((item: { id?: unknown } | null) => item?.id === id)?.state;
  if (state("server") === "down" || state("live") === "down") return "down";
  if (state("web") === "down") return "browser";
  return state("server") === "up" && state("live") === "up" ? "up" : "unknown";
}

export async function fetchSharingStatus(
  request: typeof fetch,
): Promise<SharingStatus> {
  try {
    const response = await request(new URL("api/status", statusPageUrl).href, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return "unknown";
    const text = await response.text();
    return text.length > maxBytes ? "unknown" : readSharingStatus(JSON.parse(text));
  } catch {
    return "unknown";
  }
}
