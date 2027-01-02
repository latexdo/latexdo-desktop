/*
 * The first page a template makes, typeset by LaTeX with its own packages and
 * layout. Only the words are an example: the template itself says what to write.
 */
import article from "./templates/article.webp";
import research from "./templates/research.webp";
import notes from "./templates/notes.webp";
import beamer from "./templates/beamer.webp";
import letter from "./templates/letter.webp";
import response from "./templates/response.webp";
import businessProposal from "./templates/business-proposal.webp";
import boardReport from "./templates/board-report.webp";
import policyDocument from "./templates/policy-document.webp";
import technicalBrief from "./templates/technical-brief.webp";

const pages: Record<string, string> = {
  article,
  research,
  notes,
  beamer,
  letter,
  response,
  "business-proposal": businessProposal,
  "board-report": boardReport,
  "policy-document": policyDocument,
  "technical-brief": technicalBrief,
};

export function TemplateThumbnail({ templateId }: { templateId: string }) {
  return (
    <span className="template-thumbnail">
      <img
        src={pages[templateId] ?? article}
        alt=""
        loading="lazy"
        draggable={false}
        data-slide={templateId === "beamer" || undefined}
      />
    </span>
  );
}
