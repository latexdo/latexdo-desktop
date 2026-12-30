import type * as Monaco from "monaco-editor";
import { emitProductEvent } from "../features/onboarding/core/ProductEvents";
import { formatCitation } from "../latex/citationStyle";
import type { CitationInsertionPlan } from "../latex/citationInsertion";

export interface GraphCitation {
  path: string;
  content: string;
  key: string;
  plan: CitationInsertionPlan;
}

/** Writes a citation chosen in the graph; returns what to tell the person. */
export function insertGraphCitation(
  editor: Monaco.editor.IStandaloneCodeEditor,
  { content, plan, key }: GraphCitation,
  readOnly: boolean,
): string {
  const model = editor.getModel();
  if (!model || model.getValue() !== content || readOnly)
    return "The source changed or is read-only. Return to the graph and try the citation again.";
  const start = model.getPositionAt(plan.rangeStartOffset);
  const end = model.getPositionAt(plan.rangeEndOffset);
  editor.pushUndoStop();
  editor.executeEdits("knowledge-graph", [
    {
      range: {
        startLineNumber: start.lineNumber,
        startColumn: start.column,
        endLineNumber: end.lineNumber,
        endColumn: end.column,
      },
      text: plan.text,
      forceMoveMarkers: true,
    },
  ]);
  editor.pushUndoStop();
  emitProductEvent({ type: "citation:inserted", key });
  return `Inserted ${formatCitation(plan.command, plan.keys)}.`;
}
