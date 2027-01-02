import type { Diagnostic, NotationManagerSettings, NotedSymbol } from "../types";
import { finding, readGroup, viewPaper, type PaperView } from "./paperView";

const mathPattern =
  /\\begin\s*\{(equation|align|alignat|flalign|gather|multline|eqnarray|displaymath|math)(\*?)\}[\s\S]*?\\end\s*\{\1\2\}|(?<!\\)\$\$[\s\S]*?\$\$|(?<!\\)\$(?:\\.|[^$\\])+\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g;

const greek =
  /^(?:alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|omicron|pi|varpi|rho|varrho|sigma|varsigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega)$/;
const alphabets =
  /^(?:mathcal|mathbf|mathbb|mathsf|mathtt|mathscr|mathfrak|boldsymbol|bm)$/;
// Their arguments are words or keys, not symbols.
const wordCommands =
  /^(?:text\w*|mathrm|mathit|operatorname|mbox|label|tag|ref|eqref|cref|cite\w*|begin|end|hspace|vspace|color|textcolor)$/;

function symbolsIn(math: string): Set<string> {
  const symbols = new Set<string>();
  const add = (base: string, after: number) => {
    // A subscript letter or word is part of the name; an index range is not.
    const subscript =
      /^\s*_\s*(?:([A-Za-z0-9])|\{\s*(?:\\(?:text\w*|mathrm)\s*\{)?\s*([A-Za-z0-9]+)\s*\}{1,2})/.exec(
        math.slice(after, after + 40),
      );
    symbols.add(subscript ? `${base}_${subscript[1] ?? subscript[2]}` : base);
  };
  const token = /\\([A-Za-z]+)\*?|(?<![A-Za-z\\])([A-Za-z])(?![A-Za-z])/g;
  let match: RegExpExecArray | null;
  while ((match = token.exec(math)) !== null) {
    const after = match.index + match[0].length;
    const command = match[1];
    if (!command) {
      const before = math.slice(0, match.index).trimEnd();
      // The i of x_i was read with its x.
      if (!/_\{?$/.test(before)) add(match[2]!, after);
    } else if (greek.test(command)) {
      add(`\\${command}`, after);
    } else if (alphabets.test(command)) {
      const group = readGroup(math, after);
      const letter = group && math.slice(group.start, group.end).trim();
      if (group && letter && /^\\?[A-Za-z]+$/.test(letter)) {
        add(`\\${command}{${letter}}`, group.next);
        token.lastIndex = group.next;
      }
    } else if (wordCommands.test(command)) {
      const group = readGroup(math, after);
      if (group) token.lastIndex = group.next;
    }
  }
  return symbols;
}

// Two printed forms of one letter: mixing them is nearly always a slip.
const variants: [string, string][] = [
  ["\\epsilon", "\\varepsilon"],
  ["\\phi", "\\varphi"],
  ["\\theta", "\\vartheta"],
  ["\\rho", "\\varrho"],
  ["\\sigma", "\\varsigma"],
  ["\\pi", "\\varpi"],
];

function similar(a: string, b: string): boolean {
  return variants.some(([first, second]) => {
    const swap = (symbol: string) => symbol.replace(second, first);
    return a !== b && swap(a) === swap(b) && swap(a).startsWith(first);
  });
}

// Wording that introduces a symbol near its first uses.
const introduces =
  /\b(?:let|where|denot\w*|defin\w*|represent\w*|stands?\s+for|call(?:ed)?|given|set\s+of|number\s+of|is|are|be|with|for\s+(?:each|every|all|any|some)|probability|size|length|threshold|parameter|constant|vector|matrix|function)\b/i;

export function analyzeNotation(content: string): NotedSymbol[] {
  return analyze(viewPaper(content));
}

function analyze(view: PaperView): NotedSymbol[] {
  const symbols = new Map<string, NotedSymbol>();
  for (const match of view.body.matchAll(mathPattern)) {
    const start = match.index;
    const end = start + match[0].length;
    const near = view.prose.slice(Math.max(0, start - 120), end + 160);
    for (const symbol of symbolsIn(match[0])) {
      const at = Math.max(0, match[0].indexOf(symbol.split("_")[0]!));
      const line = view.lineAt(start + at);
      const assigned = match[0].slice(at + symbol.length, at + symbol.length + 12);
      const defined =
        introduces.test(near) || /^\W{0,3}(?::=|=|\\in\b|\\triangleq)/.test(assigned);
      const known = symbols.get(symbol);
      if (known) {
        known.usageCount += 1;
        if (defined && !known.defined) {
          known.defined = true;
          known.definitionLine = line;
        }
        continue;
      }
      const section = view.sections.filter((item) => item.start < start).at(-1);
      symbols.set(symbol, {
        symbol,
        latex: symbol,
        firstUseLine: line,
        firstUseSection: section?.title ?? "(preamble)",
        defined,
        definitionLine: defined ? line : null,
        usageCount: 1,
        environments: ["math"],
        similarSymbols: [],
      });
    }
  }
  const all = [...symbols.values()];
  for (const symbol of all)
    symbol.similarSymbols = all
      .filter((other) => similar(symbol.symbol, other.symbol))
      .map((other) => other.symbol);
  return all.sort((a, b) => a.firstUseLine - b.firstUseLine);
}

const smallWords = /^(?:the|a|an|our|its|their|this|that|of|in|for|and|all|total)$/;

/**
 * "$x$ denotes the time" and, further on, "$x$ denotes the number of people".
 * Only this wording counts: "let $x$ be a point" is said anew in every proof.
 */
function secondMeanings(view: PaperView): Diagnostic[] {
  const first = new Map<string, { words: string[]; text: string }>();
  const told = new Set<string>();
  const found: Diagnostic[] = [];
  for (const match of view.body.matchAll(
    /(?<!\\)\$\s*((?:\\[A-Za-z]+|[A-Za-z])(?:_(?:\w|\{[^{}$]*\}))?)\s*\$\s+denotes?\s+([^.;:,$\\]{3,80})/g,
  )) {
    const symbol = match[1]!;
    const text = match[2]!.replace(/\s+/g, " ").trim();
    const words = text
      .toLowerCase()
      .split(/[^\p{L}\d]+/u)
      .filter((word) => word && !smallWords.test(word))
      .map((word) => word.replace(/s$/, ""));
    const earlier = first.get(symbol);
    if (!earlier) {
      first.set(symbol, { words, text });
      continue;
    }
    // Said again in other words is still the same thing.
    if (told.has(symbol) || words.some((word) => earlier.words.includes(word)))
      continue;
    told.add(symbol);
    found.push(
      finding(
        "latex",
        view.lineAt(match.index),
        `$${symbol}$ stands for two different things`,
        `Earlier it denotes "${earlier.text}"; here it denotes "${text}".`,
        "Use another symbol for one of them.",
      ),
    );
  }
  return found;
}

export function runNotationChecks(
  content: string,
  settings: NotationManagerSettings,
): { diagnostics: Diagnostic[]; symbols: NotedSymbol[] } {
  if (!settings.enabled || !content) return { diagnostics: [], symbols: [] };
  const symbols = analyzeNotation(content);
  const diagnostics: Diagnostic[] = [];
  if (settings.detectUndefinedNotation) {
    for (const symbol of symbols) {
      if (symbol.defined || symbol.usageCount < 2) continue;
      diagnostics.push(
        finding(
          "latex",
          symbol.firstUseLine,
          `$${symbol.symbol}$ may never be introduced`,
          `It is used ${symbol.usageCount} times, and LatexDo found no "let", "where", "denotes" or similar wording near any of them.`,
          `Say what it means where it first appears, e.g. "where $${symbol.symbol}$ is …".`,
        ),
      );
    }
  }
  if (settings.detectConflicts) {
    diagnostics.push(...secondMeanings(viewPaper(content)));
    const reported = new Set<string>();
    for (const symbol of symbols) {
      const others = symbol.similarSymbols.filter((other) => !reported.has(other));
      reported.add(symbol.symbol);
      if (!symbol.similarSymbols.length || others.length < symbol.similarSymbols.length)
        continue;
      const other = symbols.find((item) => item.symbol === others[0])!;
      diagnostics.push(
        finding(
          "latex",
          other.firstUseLine,
          `Both $${symbol.symbol}$ and $${other.symbol}$ are used`,
          "They are two shapes of the same letter, so readers may take them for one symbol.",
          "Use one shape everywhere, unless they really mean different things.",
        ),
      );
    }
  }
  return { diagnostics, symbols };
}
