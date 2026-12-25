/*
 * What happened during a compile, for the Developer panel: each run of LaTeX
 * and the bibliography tool, how long it took and why it was needed, and which
 * packages the paper loaded. Read from what latexmk and TeX write anyway.
 */

export interface CompilePass {
  /** The tool, e.g. "pdflatex" or "bibtex". */
  tool: string;
  ms: number;
  /** Why latexmk ran it, when it says so. */
  reason?: string;
}

export interface TexPackage {
  name: string;
  date: string;
  version: string;
}

export interface CompileLogFacts {
  /** e.g. "pdfTeX 1.40.26 (TeX Live 2024)". */
  engine: string;
  documentClass: TexPackage | null;
  packages: TexPackage[];
  pages: number | null;
  bytes: number | null;
  /** Lines that stick out into the margin. */
  overfull: number;
  /** References and citations printed as ??. */
  unresolved: number;
}

export interface CompileInsight extends CompileLogFacts {
  id: number;
  at: number;
  file: string;
  ok: boolean;
  ms: number;
  passes: CompilePass[];
}

/** Times each tool from the moment latexmk announces it. */
export function createPassRecorder(startedAt: number) {
  const passes: (CompilePass & { from: number })[] = [];
  let rest = "";
  let changed = false;
  let bibliographies = 0;

  const read = (line: string, now: number) => {
    if (/^Latexmk: References changed/.test(line)) changed = true;
    const run = /^Run number \d+ of rule '([^']+)'/.exec(line);
    if (!run) return;
    const last = passes.at(-1);
    if (last) last.ms = now - last.from;
    // "bibtex out/main": the tool is what matters.
    const tool = run[1].split(" ")[0];
    if (/^(?:\w*bibtex\w*|biber)$/.test(tool)) {
      bibliographies += 1;
      passes.push({ tool, ms: 0, from: now });
      return;
    }
    const reason =
      last && /bib/.test(last.tool) && bibliographies === 1
        ? "Adds the bibliography"
        : last && changed
          ? "References changed"
          : undefined;
    changed = false;
    passes.push({ tool, ms: 0, from: now, ...(reason ? { reason } : {}) });
  };

  return {
    feed(chunk: string, now: number): void {
      const lines = (rest + chunk).split(/\r?\n/);
      rest = lines.pop() ?? "";
      for (const line of lines) read(line, now);
    },
    finish(now: number): CompilePass[] {
      const last = passes.at(-1);
      if (last) last.ms = now - last.from;
      const before = passes[0] ? passes[0].from - startedAt : 0;
      const timed = passes.map(({ tool, ms, reason }) => ({
        tool,
        ms: Math.round(ms),
        ...(reason ? { reason } : {}),
      }));
      // Worth a line only when the wait before LaTeX is noticeable.
      return before >= 100
        ? [{ tool: "Getting ready", ms: Math.round(before) }, ...timed]
        : timed;
    },
  };
}

function packageLine(line: string): TexPackage | null {
  const match =
    /^(?:Package|Document Class): (\S+)\s+(\d{4}[/-]\d{2}[/-]\d{2})?\s*(?:ver\.?\s+)?(v?\d[\w.]*)?/.exec(
      line,
    );
  if (!match) return null;
  return {
    name: match[1],
    date: (match[2] ?? "").replaceAll("/", "-"),
    version: (match[3] ?? "").replace(/^v/, ""),
  };
}

/** Reads TeX's log file, or what it printed when there is no log. */
export function readCompileLog(log: string): CompileLogFacts {
  const packages = new Map<string, TexPackage>();
  let documentClass: TexPackage | null = null;
  let engine = "";
  let pages: number | null = null;
  let bytes: number | null = null;
  let overfull = 0;
  const unresolved = new Set<string>();
  for (const line of log.split(/\r?\n/)) {
    const banner =
      /^This is (\S+TeX), Version (\S+)(?: \((TeX Live[^)]*|MiKTeX[^)]*)\))?/.exec(
        line,
      );
    if (banner && !/^BibTeX/i.test(banner[1])) {
      // pdfTeX's version starts with TeX's own: 3.14159-2.6-1.40.26.
      const version = banner[2].split("-").at(-1);
      engine = `${banner[1]} ${version}${banner[3] ? ` (${banner[3]})` : ""}`;
    } else if (line.startsWith("Package: ")) {
      const found = packageLine(line);
      if (found) packages.set(found.name, found);
    } else if (line.startsWith("Document Class: ")) {
      documentClass = packageLine(line);
    } else if (line.startsWith("Overfull \\hbox")) {
      overfull += 1;
    } else {
      const missing = /Warning: (Reference|Citation) [`']([^']+)'.* undefined/.exec(
        line,
      );
      if (missing) unresolved.add(`${missing[1]} ${missing[2]}`);
      const output = /^Output written on .*\((\d+) pages?(?:, (\d+) bytes)?/.exec(line);
      if (output) {
        pages = Number(output[1]);
        bytes = output[2] ? Number(output[2]) : null;
      }
    }
  }
  return {
    engine,
    documentClass,
    packages: [...packages.values()].sort((a, b) => a.name.localeCompare(b.name)),
    pages,
    bytes,
    overfull,
    unresolved: unresolved.size,
  };
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

/** The TeX setup, to put in a bug report or a paper's reproducibility notes. */
export function describeSetup(compile: CompileInsight): string {
  const line = ({ name, version, date }: TexPackage) =>
    [name, version, date && `(${date})`].filter(Boolean).join(" ");
  return [
    compile.engine || "TeX engine unknown",
    ...(compile.documentClass ? [`Class: ${line(compile.documentClass)}`] : []),
    ...(compile.packages.length
      ? [
          `Packages (${compile.packages.length}):`,
          ...compile.packages.map((item) => `  ${line(item)}`),
        ]
      : []),
  ].join("\n");
}

export function describeCompile(compile: CompileInsight): string {
  return [
    `${compile.ok ? "Compiled" : "Failed"} in ${seconds(compile.ms)}`,
    ...compile.passes.map(
      ({ tool, ms, reason }) =>
        `  ${tool}: ${seconds(ms)}${reason ? ` (${reason})` : ""}`,
    ),
    ...(compile.pages === null ? [] : [`Pages: ${compile.pages}`]),
    `Lines too wide: ${compile.overfull}`,
    `Unresolved references: ${compile.unresolved}`,
    describeSetup(compile),
  ].join("\n");
}

/** The same compile from a terminal, in the folder of the paper. */
export function describeCommand(compile: CompileInsight): string {
  const flags: Record<string, string> = { xelatex: "-xelatex", lualatex: "-lualatex" };
  const engine = compile.passes.map(({ tool }) => flags[tool]).find(Boolean) ?? "-pdf";
  const file = compile.file.split(/[\\/]/).pop()!;
  // Quoted for the shell: a paper can be called "Ada's paper.tex".
  const quoted = /^[\w.-]+$/.test(file) ? file : `'${file.replaceAll("'", "'\\''")}'`;
  return `latexmk ${engine} -g -synctex=1 -interaction=nonstopmode -file-line-error -halt-on-error ${quoted}`;
}
