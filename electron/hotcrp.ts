// Uploads a new version of a paper to a HotCRP site through HotCRP's own API
// (https://hotcrp.com/devel/api). Every upload is first tried with "dry_run",
// which changes nothing, and refuses to overwrite an edit made meanwhile.

import { publicUrl } from "./paperTools.js";

const maxPdfBytes = 60 * 1024 * 1024;

export type HotcrpField = "submission" | "final";

export interface HotcrpPaper {
  pid: number;
  title: string;
  status: string;
  modifiedAt: number | null;
}

export interface HotcrpResult {
  accepted: boolean;
  /** What the site said, in plain text. */
  messages: Array<{ level: "error" | "warning" | "note"; text: string }>;
}

/** The conference's address, from any page of its site. */
export function hotcrpSite(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  const safe = publicUrl(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
  if (!safe || !safe.startsWith("https:")) {
    throw new Error("Enter the site's address, such as https://conf26.hotcrp.com.");
  }
  const url = new URL(safe);
  const parts = url.pathname.split("/").filter(Boolean);
  const page = parts.findIndex((part) =>
    /^(?:index|paper|review|search|profile|settings|doc|help|deadlines|users|signin|api|u)(?:\.php)?$/i.test(
      part,
    ),
  );
  const folder = (page < 0 ? parts : parts.slice(0, page)).join("/");
  return `${url.origin}${folder ? `/${folder}` : ""}`;
}

export function hotcrpPid(value: unknown): number {
  const pid = Number(String(value ?? "").replace(/^#/, ""));
  if (!Number.isSafeInteger(pid) || pid < 1) {
    throw new Error("Enter the submission's number, such as 42.");
  }
  return pid;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

/** HotCRP marks the format of a message: <0> plain, <1> Markdown, <5> HTML. */
export function readMessages(value: unknown): HotcrpResult["messages"] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).flatMap((entry) => {
    const { status, message } = record(entry);
    if (typeof message !== "string") return [];
    const format = /^<(\d)>/.exec(message)?.[1];
    let text = message.replace(/^<\d>/, "");
    if (format === "5") {
      // Removing one tag can join the halves of another.
      for (let before = ""; before !== text; ) {
        before = text;
        text = text.replace(/<[^>]*>/g, "");
      }
    }
    text = text.trim().slice(0, 600);
    if (!text) return [];
    const level =
      typeof status === "number" && status >= 2
        ? ("error" as const)
        : status === 1
          ? ("warning" as const)
          : ("note" as const);
    return [{ level, text }];
  });
}

async function call(
  fetcher: typeof fetch,
  address: string,
  token: string,
  body?: string,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetcher(address, {
      method: body === undefined ? "GET" : "POST",
      // The token must never follow a redirect to another site.
      redirect: "error",
      headers: {
        accept: "application/json",
        authorization: `bearer ${token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body }),
      signal: AbortSignal.timeout(body === undefined ? 20_000 : 180_000),
    });
  } catch {
    throw new Error(
      body === undefined
        ? "The site could not be reached. Check its address."
        : "The site did not answer. Look at your submission there before you try again.",
    );
  }
  if (response.status === 401) {
    throw new Error("The site refused the API token. Create a new one and try again.");
  }
  const answer = record(await response.json().catch(() => null));
  if (typeof answer.ok !== "boolean") {
    throw new Error(
      `That address did not answer like a HotCRP site (HTTP ${response.status}).`,
    );
  }
  return answer;
}

const refusal = (answer: Record<string, unknown>, otherwise: string) =>
  readMessages(answer.message_list)
    .map(({ text }) => text)
    .join(" ") || otherwise;

export async function readHotcrpPaper(
  fetcher: typeof fetch,
  site: string,
  pid: number,
  token: string,
): Promise<HotcrpPaper> {
  const answer = await call(fetcher, `${site}/api/paper?p=${pid}`, token);
  const paper = record(answer.paper);
  if (answer.ok !== true || paper.pid !== pid) {
    throw new Error(refusal(answer, `Submission #${pid} was not found.`));
  }
  return {
    pid,
    title: typeof paper.title === "string" ? paper.title.slice(0, 500) : "",
    status: typeof paper.status === "string" ? paper.status.slice(0, 60) : "",
    modifiedAt: typeof paper.modified_at === "number" ? paper.modified_at : null,
  };
}

export async function uploadHotcrpPdf(
  fetcher: typeof fetch,
  site: string,
  token: string,
  paper: HotcrpPaper,
  field: HotcrpField,
  pdf: Uint8Array,
  dryRun: boolean,
): Promise<HotcrpResult> {
  if (Buffer.from(pdf.subarray(0, 5)).toString("latin1") !== "%PDF-") {
    throw new Error("Compile the paper first: there is no PDF to upload.");
  }
  if (pdf.byteLength > maxPdfBytes) throw new Error("The PDF is larger than 60 MB.");
  const answer = await call(
    fetcher,
    `${site}/api/paper?p=${paper.pid}${dryRun ? "&dry_run=1" : ""}`,
    token,
    JSON.stringify({
      object: "paper",
      pid: paper.pid,
      ...(paper.modifiedAt === null ? {} : { if_unmodified_since: paper.modifiedAt }),
      // Only the document: every other field stays as it is on the site.
      [field]: {
        mimetype: "application/pdf",
        filename: "paper.pdf",
        content_base64: Buffer.from(pdf).toString("base64"),
      },
    }),
  );
  const messages = readMessages(answer.message_list);
  const accepted = answer.ok === true && answer.valid === true;
  if (!accepted && !messages.length) {
    messages.push({
      level: "error",
      text:
        answer.conflict === true
          ? "The submission was changed on the site meanwhile. Check it again."
          : "The site did not accept this version.",
    });
  }
  return { accepted, messages };
}
