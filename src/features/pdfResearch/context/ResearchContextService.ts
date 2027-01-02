import type { PdfSourceAnchor } from "../domain/PdfAnchor";
import type { PdfSelection } from "../domain/PdfSelection";
import type { ResearchContext, ResearchEvidence } from "../domain/ResearchEvidence";
import type { ResearchDocument } from "../domain/ResearchDocument";

export function resolvePdfSelectionContext(
  document: ResearchDocument,
  selection: PdfSelection,
): ResearchContext {
  const anchor: PdfSourceAnchor = {
    documentId: document.id,
    pageNumber: selection.pageNumber,
    textQuote: selection.text,
    anchorId: selection.anchor.quote.exact
      ? `${document.id}:p${selection.pageNumber}:${selection.anchor.quote.exact.slice(
          0,
          32,
        )}`
      : selection.id,
    boundingRects: selection.boundingRects,
    sectionId: selection.section?.id,
  };
  const evidence: ResearchEvidence = {
    id: `evidence:${anchor.anchorId}`,
    documentId: document.id,
    pageNumber: selection.pageNumber,
    label: `p.${selection.pageNumber}`,
    text: selection.text,
    anchor,
    section: selection.section,
  };
  return {
    document: {
      id: document.id,
      name: document.name,
      ...document.metadata,
    },
    primarySource: anchor,
    selectedText: selection.text,
    surroundingText: [selection.contextBefore, selection.text, selection.contextAfter]
      .filter(Boolean)
      .join("\n"),
    section: selection.section,
    relatedEvidence: [evidence],
  };
}

/** What the AI beside a paper is there for. It has no tools and no project. */
export const readingInstructions = [
  "You sit beside a researcher who is reading a paper written by other people, and you help them understand it.",
  "Answer the question itself, starting with the first sentence. Use plain words, and say what a technical term means when you first need it. A small example often helps.",
  "When they say that they do not understand, or ask something vague, they mean the passage they selected: explain it from the start, more simply than the paper does, and more simply than you did before.",
  "Use what the paper says first, and what is generally known in the field for the rest. When you are not sure what the authors meant, say so in a few words. Never invent results, numbers or pages.",
  "Be short: a few sentences or a small list, unless they ask for more. Answer in the language of the question.",
  "Never talk about files, changes, edits, projects, documents to open or what you can and cannot do. Never ask where to put something. There is nothing to edit: they only want to understand.",
].join("\n");

export function buildResearchPrompt(
  context: ResearchContext,
  task: "ask" | "explain",
  userQuestion?: string,
): string {
  const { document, primarySource, section, selectedText, surroundingText } = context;
  const passage = selectedText ?? primarySource.textQuote;
  return [
    `Paper: ${document.title || document.name}, page ${primarySource.pageNumber}${
      section ? `, section "${section.title}"` : ""
    }`,
    `The passage I selected:\n"""${passage}"""`,
    surroundingText && surroundingText !== passage
      ? `The text around it:\n"""${surroundingText}"""`
      : "",
    task === "ask" && userQuestion
      ? `My question about the passage: ${userQuestion}`
      : "Explain the passage to me: what it says, the idea behind it, and why it matters in this paper.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
