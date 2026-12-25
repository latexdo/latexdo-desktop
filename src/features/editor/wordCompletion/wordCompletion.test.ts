import { describe, expect, it } from "vitest";
import { isProseWordContext, matchTypedCase } from "./wordCompletion";

describe("isProseWordContext", () => {
  const at = (line: string) => isProseWordContext(line, line.length + 1);
  it("accepts prose, including the prose arguments of formatting commands", () => {
    expect(at("We show that the resu")).toBe(true);
    expect(at(String.raw`\textbf{signific`)).toBe(true);
    expect(at(String.raw`\section{Introduc`)).toBe(true);
    expect(at(String.raw`as \cite{a} shows, the mod`)).toBe(true);
    expect(at("the cost is $x$ and the res")).toBe(true);
  });
  it("rejects command names, key arguments and inline math", () => {
    expect(at(String.raw`\sect`)).toBe(false);
    expect(at(String.raw`\cite{smi`)).toBe(false);
    expect(at(String.raw`\citep[p.~2]{smi`)).toBe(false);
    expect(at(String.raw`see \ref{sec:resu`)).toBe(false);
    expect(at(String.raw`\begin{equa`)).toBe(false);
    expect(at(String.raw`\usepackage{amsm`)).toBe(false);
    expect(at("where $x + alph")).toBe(false);
    expect(at(String.raw`where \(x + alph`)).toBe(false);
    expect(at(String.raw`cost \$5 and the res`)).toBe(true);
  });
});

describe("matchTypedCase", () => {
  it("follows the typed case but keeps words with their own capitals", () => {
    expect(matchTypedCase("result", "re")).toBe("result");
    expect(matchTypedCase("result", "Re")).toBe("Result");
    expect(matchTypedCase("result", "RE")).toBe("RESULT");
    expect(matchTypedCase("LaTeX", "la")).toBe("LaTeX");
  });
});
