// Reads the linked results a PDF carries and compares them with a paper folder.
// Everything in the PDF is untrusted: it is shown, and its commands never run.

import {
  hashInputs,
  isRecord,
  linkedResultsFile,
  parseLinkedResults,
  readLinkedResults,
} from "./linkedResults.js";
import { repositoryUrl } from "./linkedResultsReproduce.js";

const maxAttachmentBytes = 5 * 1024 * 1024;

/** How one recorded input compares with the same path in the open folder. */
export type PdfInputMatch = "same" | "different" | "missing" | "unrecorded";

export interface PdfResult {
  name: string;
  value: string;
  command?: string;
  recordedAt?: string;
  commit?: string;
  uncommittedChanges?: boolean;
  /** The value was edited after it was recorded. */
  changedAfterRecording: boolean;
  inputs: Array<{ path: string; match: PdfInputMatch }>;
}

export interface PdfResultsReport {
  /** The code can be fetched and run again. */
  reproducible: boolean;
  /** Where the authors say the code is. */
  repository?: string;
  results: PdfResult[];
  /** The open paper's own results, to compare with. */
  local: Array<{ name: string; value: string }>;
  problems: string[];
}

interface PdfDocument {
  getAttachments(): Promise<Record<
    string,
    { filename?: unknown; content?: Uint8Array }
  > | null>;
}

/** The results file inside a PDF, as its authors wrote it. */
export async function readPdfResults(data: Uint8Array): Promise<string> {
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as {
    getDocument(parameters: Record<string, unknown>): {
      promise: Promise<PdfDocument>;
      destroy(): Promise<void>;
    };
  };
  const task = pdfjs.getDocument({
    data,
    useSystemFonts: false,
    isEvalSupported: false,
    disableFontFace: true,
    useWorkerFetch: false,
    verbosity: 0,
  });
  try {
    const attachments = await (await task.promise).getAttachments();
    const content = Object.values(attachments ?? {}).find(
      (attachment) => attachment.filename === linkedResultsFile,
    )?.content;
    if (!content) {
      throw new Error(
        `This PDF carries no linked results. Its authors can add them with "embed": true in ${linkedResultsFile}. To run its code anyway, choose Tools > Run a Paper's Experiment with AI.`,
      );
    }
    if (content.byteLength > maxAttachmentBytes) {
      throw new Error("The linked results in this PDF are too large to read.");
    }
    return new TextDecoder().decode(content);
  } finally {
    await task.destroy();
  }
}

export async function compareWithFolder(
  text: string,
  /** Null when no paper is open. */
  projectPath: string | null,
): Promise<PdfResultsReport> {
  const { document, results, problems } = parseLinkedResults(text);
  const own = projectPath ? (await readLinkedResults(projectPath)).results : [];
  const hashes = projectPath
    ? await hashInputs(projectPath, results)
    : new Map<string, string | null>();
  const { repository } = document;
  return {
    reproducible:
      repositoryUrl(repository) !== null &&
      results.some((result) => result.command && result.inputs.length),
    ...(typeof repository === "string" && isRecord(document.results)
      ? { repository: repository.slice(0, 500) }
      : {}),
    problems,
    local: own
      .filter((result) => result.status !== "cited")
      .map(({ name, value }) => ({ name, value })),
    results: results.map(({ name, value, command, inputs, recorded }) => ({
      name,
      value,
      command,
      recordedAt: recorded?.recordedAt,
      commit: recorded?.commit,
      uncommittedChanges: recorded?.uncommittedChanges,
      changedAfterRecording: recorded !== undefined && recorded.value !== value,
      inputs: inputs.map((input) => {
        const expected = recorded?.inputs[input];
        const actual = hashes.get(input);
        return {
          path: input,
          match: !expected
            ? "unrecorded"
            : !actual
              ? "missing"
              : actual === expected
                ? "same"
                : "different",
        };
      }),
    })),
  };
}
