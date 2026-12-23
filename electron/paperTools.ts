// What the paper checks need from the web: the text of a cited paper, a call
// for papers, and what is really behind the paper's data and code links.

import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { isIP } from "node:net";
import os from "node:os";
import path from "node:path";
import { decodeEntities } from "./library/text.js";
import { HttpError, webUrl, type Http } from "./library/http.js";
import { readPaper } from "./paperExperiment.js";

const maxPageText = 400_000;
export const maxCheckedLinks = 30;

export interface WebText {
  url: string;
  text: string;
}

export type LinkState =
  /** It opens. */
  | "ok"
  /** The address leads nowhere, or to nothing public. */
  | "missing"
  /** It opens and holds nothing. */
  | "empty"
  /** Nobody could tell: the site was busy or refuses programs. */
  | "unknown";

export interface LinkReport {
  url: string;
  kind: "repository" | "archive" | "page";
  state: LinkState;
  /** One plain sentence. */
  summary: string;
  /** What someone who wants to reuse it would miss. */
  problems: string[];
  /** What is there: "MIT license", "README", ... */
  found: string[];
}

/** Public web addresses only: a paper must not make LatexDo probe a local network. */
export function publicUrl(value: unknown): string | null {
  const url = webUrl(value);
  if (!url) return null;
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isIP(host) || !host.includes(".")) return null;
  return /(?:^|\.)(?:localhost|local|internal|lan|home|arpa)$/i.test(host) ? null : url;
}

export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(
        /<(?:br|\/?(?:p|div|h[1-6]|tr|ul|ol|table|section|article))\b[^>]*>/gi,
        "\n",
      )
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function pdfText(http: Http, url: string): Promise<string> {
  const folder = await mkdtemp(path.join(os.tmpdir(), "latexdo-paper-"));
  try {
    const target = path.join(folder, `${randomUUID()}.pdf`);
    await http.downloadPdf(url, target);
    return (await readPaper(new Uint8Array(await readFile(target)))).text;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** The text of the first address that serves a readable PDF; null when none does. */
export async function readPaperText(
  http: Http,
  urls: readonly string[],
): Promise<WebText | null> {
  for (const raw of urls) {
    const url = publicUrl(raw);
    if (!url) continue;
    try {
      return { url, text: await pdfText(http, url) };
    } catch {
      // Login pages, scans, dead links: the next address may work.
    }
  }
  return null;
}

/** A web page (or a PDF) as plain text, such as a call for papers. */
export async function readWebText(http: Http, raw: unknown): Promise<WebText> {
  const url = publicUrl(raw);
  if (!url) throw new Error("Enter a web address, such as https://conference.org/cfp.");
  if (/\.pdf(?:$|[?#])/i.test(url)) {
    return { url, text: (await pdfText(http, url)).slice(0, maxPageText) };
  }
  const page = await http.text(url);
  if (/application\/pdf/i.test(page.contentType)) {
    return { url, text: (await pdfText(http, url)).slice(0, maxPageText) };
  }
  const text = htmlToText(page.body).slice(0, maxPageText);
  if (text.replace(/\s/g, "").length < 200) {
    throw new Error(
      "That page has almost no text without a browser. Paste the rules instead.",
    );
  }
  return { url: page.url, text };
}

function failure(url: string, kind: LinkReport["kind"], error: unknown): LinkReport {
  const status = error instanceof HttpError ? error.status : null;
  const missing = status === 404 || status === 410;
  return {
    url,
    kind,
    state: missing ? "missing" : "unknown",
    summary: missing
      ? kind === "repository"
        ? "Not found. The repository is private, renamed or deleted."
        : "Not found. Readers get an error page."
      : `Could not be checked: ${error instanceof Error ? error.message : "no answer"}`,
    problems: missing ? ["Readers cannot open this link."] : [],
    found: [],
  };
}

const setupFile =
  /^(?:requirements[\w.-]*\.txt|environment\.ya?ml|pyproject\.toml|setup\.(?:py|cfg)|pipfile|poetry\.lock|uv\.lock|package\.json|dockerfile|makefile|cmakelists\.txt|cargo\.toml|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|project\.toml|description|renv\.lock|gemfile|flake\.nix)$/i;

function repositoryReport(
  url: string,
  names: readonly string[],
  options: { license: string | null; archived?: boolean; pushedAt?: string },
): LinkReport {
  const problems: string[] = [];
  const found: string[] = [];
  const readme = names.some((name) => /^readme(?:\.|$)/i.test(name));
  const license =
    options.license ??
    (names.some((name) => /^(?:licen[cs]e|copying)(?:[.-]|$)/i.test(name))
      ? "License file"
      : null);
  const setup = names.filter((name) => setupFile.test(name));
  if (readme) found.push("README");
  else problems.push("No README says what it is or how to run it.");
  if (license) found.push(license);
  else problems.push("No license, so others may not reuse it.");
  if (setup.length) found.push(setup.slice(0, 3).join(", "));
  else
    problems.push("No list of dependencies or build file was found at its top level.");
  if (options.pushedAt) found.push(`last changed ${options.pushedAt.slice(0, 10)}`);
  if (options.archived) found.push("read-only");
  problems.push(
    "A repository can change or disappear. Archive the version you used, for example on Zenodo, and cite its DOI.",
  );
  return {
    url,
    kind: "repository",
    state: "ok",
    summary: "Public and has files.",
    problems,
    found,
  };
}

const emptyRepository = (url: string): LinkReport => ({
  url,
  kind: "repository",
  state: "empty",
  summary: "The repository is public but empty.",
  problems: ["There is no code or data in it yet."],
  found: [],
});

async function checkGithub(
  http: Http,
  url: string,
  owner: string,
  name: string,
): Promise<LinkReport> {
  const api = `https://api.github.com/repos/${owner}/${name}`;
  const repository = await http.json<{
    license?: { spdx_id?: string } | null;
    archived?: boolean;
    pushed_at?: string;
  }>(api);
  let files: Array<{ name?: string }>;
  try {
    files = await http.json<Array<{ name?: string }>>(`${api}/contents/`);
  } catch (error) {
    // GitHub answers 404 for the files of a repository without any.
    if (error instanceof HttpError && error.status === 404) return emptyRepository(url);
    throw error;
  }
  const names = Array.isArray(files) ? files.map((file) => file.name ?? "") : [];
  if (!names.length) return emptyRepository(url);
  const spdx = repository.license?.spdx_id;
  return repositoryReport(url, names, {
    license: spdx && spdx !== "NOASSERTION" ? `${spdx} license` : null,
    archived: repository.archived,
    pushedAt: repository.pushed_at,
  });
}

async function checkGitlab(
  http: Http,
  url: string,
  project: string,
): Promise<LinkReport> {
  const api = `https://gitlab.com/api/v4/projects/${encodeURIComponent(project)}`;
  const { last_activity_at: pushedAt } = await http.json<{ last_activity_at?: string }>(
    api,
  );
  let files: Array<{ name?: string }>;
  try {
    files = await http.json<Array<{ name?: string }>>(
      `${api}/repository/tree?per_page=100`,
    );
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return emptyRepository(url);
    throw error;
  }
  if (!files.length) return emptyRepository(url);
  return repositoryReport(
    url,
    files.map((file) => file.name ?? ""),
    { license: null, pushedAt },
  );
}

async function checkZenodo(
  http: Http,
  url: string,
  record: string,
): Promise<LinkReport> {
  const answer = await http.json<{
    files?: unknown[];
    metadata?: { access_right?: string; license?: { id?: string } };
  }>(`https://zenodo.org/api/records/${record}`);
  const access = answer.metadata?.access_right ?? "open";
  const license = answer.metadata?.license?.id;
  const files = Array.isArray(answer.files) ? answer.files.length : 0;
  const open = access === "open";
  return {
    url,
    kind: "archive",
    state: open && !files ? "empty" : "ok",
    summary: !open
      ? `The record exists, but its files are ${access}.`
      : files
        ? `Archived with ${files} ${files === 1 ? "file" : "files"}.`
        : "The record has no files.",
    problems: [
      ...(open ? [] : ["Readers cannot download the files without asking."]),
      ...(open && !files ? ["There is nothing to download."] : []),
      ...(license ? [] : ["No license, so others may not reuse it."]),
    ],
    found: [...(license ? [`${license} license`] : []), "permanent DOI"],
  };
}

const archiveHost =
  /(?:^|\.)(?:zenodo\.org|figshare\.com|osf\.io|datadryad\.org|dataverse\.\w+|softwareheritage\.org|doi\.org)$/i;

async function checkPage(http: Http, url: string): Promise<LinkReport> {
  const response = await http.request(url, { timeoutMs: 15_000 });
  void response.body?.cancel().catch(() => undefined);
  const kind = archiveHost.test(new URL(url).hostname) ? "archive" : "page";
  if (!response.ok) {
    return failure(
      url,
      kind,
      new HttpError(
        `${new URL(url).hostname} answered HTTP ${response.status}.`,
        response.status,
      ),
    );
  }
  return {
    url,
    kind,
    state: "ok",
    summary: "The page opens. Look at it yourself to see that the files are there.",
    problems:
      kind === "page"
        ? ["A web page can disappear. An archive such as Zenodo or OSF keeps a DOI."]
        : [],
    found: [],
  };
}

export async function checkLink(http: Http, raw: string): Promise<LinkReport> {
  const url = publicUrl(raw);
  if (!url) {
    return {
      url: String(raw).slice(0, 300),
      kind: "page",
      state: "unknown",
      summary: "This is not a public web address.",
      problems: ["Readers cannot open this link."],
      found: [],
    };
  }
  const { hostname, pathname } = new URL(url);
  const host = hostname.replace(/^www\./, "");
  const parts = pathname
    .split("/")
    .filter(Boolean)
    .map((part) => part.replace(/\.git$/, ""));
  const plain = (part: string | undefined) => part && /^[\w.-]+$/.test(part);
  let kind: LinkReport["kind"] = "page";
  try {
    if (host === "github.com" && plain(parts[0]) && plain(parts[1])) {
      kind = "repository";
      return await checkGithub(http, url, parts[0]!, parts[1]!);
    }
    if (host === "gitlab.com" && parts.length >= 2) {
      kind = "repository";
      const end = parts.indexOf("-");
      return await checkGitlab(
        http,
        url,
        parts.slice(0, end < 0 ? undefined : end).join("/"),
      );
    }
    const record =
      /^\/records?\/(\d+)/.exec(host === "zenodo.org" ? pathname : "")?.[1] ??
      /^\/10\.5281\/zenodo\.(\d+)/i.exec(host === "doi.org" ? pathname : "")?.[1];
    if (record) {
      kind = "archive";
      return await checkZenodo(http, url, record);
    }
    return await checkPage(http, url);
  } catch (error) {
    return failure(url, kind, error);
  }
}

export async function checkLinks(
  http: Http,
  urls: readonly string[],
): Promise<LinkReport[]> {
  const waiting = urls.slice(0, maxCheckedLinks).map((url, index) => ({ url, index }));
  const reports: LinkReport[] = [];
  const work = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift())
      reports[next.index] = await checkLink(http, next.url);
  };
  await Promise.all(Array.from({ length: 4 }, work));
  return reports;
}
