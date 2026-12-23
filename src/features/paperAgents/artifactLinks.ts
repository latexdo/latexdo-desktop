// The data and code a paper points to, and what it says about them.

import type { LinkReport } from "../../../electron/paperTools";
import { paperLineOrigin, type PaperSource } from "../../checks/paperSource";
import { viewPaper } from "../../checks/paperView";

export interface ArtifactLink {
  url: string;
  file: string;
  line: number;
  /** The paper calls it its own ("our code", "replication package"). */
  own: boolean;
}

export interface ArtifactPromise {
  text: string;
  file: string;
  line: number;
  message: string;
}

const artifactHost =
  /^(?:www\.)?(?:github\.com|gitlab\.[\w.]+|bitbucket\.org|codeberg\.org|zenodo\.org|figshare\.com|osf\.io|datadryad\.org|dataverse\.[\w.]+|huggingface\.co|kaggle\.com|archive\.softwareheritage\.org|anonymous\.4open\.science|sourceforge\.net)$/i;
const artifactDoi = /^\/10\.(?:5281|6084|17605|5061|7910)\//;
const ownWords =
  /\bour\b[^.]{0,60}\b(?:code|data\w*|implementation|tool\w*|scripts?|models?|artifacts?|package|repository|materials?|results|benchmark|website)\b|\bwe (?:\w+ )?(?:release|provide|publish|share|make|made|open-?source|host|archive|deposit)\w*\b|\b(?:replication|reproduction|reproducibility|supplementary|companion) (?:package|materials?|repository|website|artifacts?)\b|\b(?:code|data\w*|materials?|artifacts?|scripts?|implementation|package)\b[^.]{0,60}\b(?:available|availability|found|hosted|archived)\b/i;

export function findArtifacts(source: PaperSource): {
  links: ArtifactLink[];
  promises: ArtifactPromise[];
} {
  const view = viewPaper(source.text);
  const place = (at: number) => {
    const line = view.lineAt(at);
    const origin = paperLineOrigin(source, line);
    return { file: origin?.file ?? "", line: origin?.line ?? line };
  };
  const links = new Map<string, ArtifactLink>();
  for (const match of view.body.matchAll(
    /https?:\/\/[^\s{}"<>|^`]+|(?<![\w/.])(?:github\.com|gitlab\.com|zenodo\.org|osf\.io|doi\.org)\/[^\s{}"<>|^`]+/gi,
  )) {
    const raw = match[0].replace(/\\([_%#&~])/g, "$1").replace(/[.,;:!?)\]\\]+$/, "");
    let url: URL;
    try {
      url = new URL(/^https?:/i.test(raw) ? raw : `https://${raw}`);
    } catch {
      continue;
    }
    const doi =
      /(?:^|\.)doi\.org$/i.test(url.hostname) && artifactDoi.test(url.pathname);
    const before = view.prose.slice(Math.max(0, match.index - 260), match.index);
    const sentence = before.split(/[.!?]\s|\n[ \t]*\n/).pop() ?? "";
    const section = view.sections
      .filter(({ start, end }) => start <= match.index && match.index < end)
      .at(-1);
    const own =
      ownWords.test(sentence) ||
      /availab|artifact|replication|open science/i.test(section?.title ?? "");
    if (!artifactHost.test(url.hostname) && !doi && !own) continue;
    const key = url.toString().replace(/\/$/, "").toLowerCase();
    const known = links.get(key);
    if (known) known.own ||= own;
    else links.set(key, { url: url.toString(), own, ...place(match.index) });
  }

  const promises: ArtifactPromise[] = [];
  const add = (pattern: RegExp, message: string) => {
    for (const match of view.prose.matchAll(pattern))
      promises.push({
        text: match[0].replace(/\s+/g, " ").trim(),
        message,
        ...place(match.index),
      });
  };
  add(
    /\b(?:code|data|dataset|datasets|artifacts?|materials?|implementation|package)\b[^.\n]{0,80}\bwill be (?:\w+ )?(?:made )?(?:\w+ )?(?:available|released|published|shared|open[- ]sourced)\b[^.\n]{0,60}/gi,
    "This is a promise. Reviewers can only check what is there now.",
  );
  add(
    /\b(?:available|provided|shared)\b[^.\n]{0,40}\b(?:up)?on (?:reasonable )?request\b/gi,
    '"On request" often fails in practice. Deposit it, or say why it cannot be shared.',
  );
  return {
    links: [...links.values()].sort((a, b) => Number(b.own) - Number(a.own)),
    promises,
  };
}

export function artifactVerdict(reports: readonly LinkReport[]): string {
  const broken = reports.filter(
    ({ state }) => state === "missing" || state === "empty",
  );
  const unknown = reports.filter(({ state }) => state === "unknown");
  if (broken.length)
    return `${broken.length} of ${reports.length} ${reports.length === 1 ? "link does" : "links do"} not lead to anything usable.`;
  if (unknown.length)
    return `${unknown.length} of ${reports.length} ${reports.length === 1 ? "link" : "links"} could not be checked.`;
  return reports.length === 1
    ? "The link is available."
    : `All ${reports.length} links are available.`;
}
