import { describe, expect, it } from "vitest";
import { snippetPreviewText } from "./components/ExtensionPreview";
import { fallbackExtensionCatalog, validateExtensionCatalog } from "./extensions";
import { researchExtensions, retiredExtensionIds } from "./researchExtensions";

describe("research extensions", () => {
  it("passes the rules of the store, whole", () => {
    const valid = validateExtensionCatalog(fallbackExtensionCatalog)!.extensions;
    for (const { id, contributes } of researchExtensions)
      expect(valid.find((extension) => extension.id === id)?.contributes).toEqual(
        contributes,
      );
  });

  it("gives snippets that fill in to balanced LaTeX, each under its own name", () => {
    const all = fallbackExtensionCatalog.extensions.flatMap(
      ({ contributes }) => contributes.snippets ?? [],
    );
    expect(new Set(all.map(({ label }) => label)).size).toBe(all.length);
    for (const { contributes } of researchExtensions)
      for (const { insertText } of contributes.snippets ?? []) {
        const latex = snippetPreviewText(insertText);
        expect(latex).not.toMatch(/<<\d|>>|\$\{\d/);
        expect(latex.match(/\{/g)?.length).toBe(latex.match(/\}/g)?.length);
        expect(latex.match(/\\begin\{/g)?.length).toBe(latex.match(/\\end\{/g)?.length);
      }
  });

  it("keeps the numbers between dollar signs", () => {
    const { insertText } = researchExtensions[0]!.contributes.snippets!.find(
      ({ label }) => label === "samplesize",
    )!;
    expect(snippetPreviewText(insertText)).toMatch(
      /^An a priori .* \$64\$ participants/,
    );
  });

  it("only retires extensions that exist", () => {
    const ids = fallbackExtensionCatalog.extensions.map(({ id }) => id);
    for (const id of retiredExtensionIds) expect(ids).toContain(id);
  });
});
