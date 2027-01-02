export interface PdfProcessingState {
  status: "idle" | "rendering" | "extracting" | "indexed" | "needs-ocr" | "failed";
  progress?: number;
  message?: string;
}

export interface ResearchDocument {
  id: string;
  projectId?: string;
  name: string;
  source: {
    type: "uploaded" | "project-file" | "remote";
    fileId: string;
    relativePath?: string;
  };
  metadata: {
    title?: string;
    authors?: string[];
    year?: number;
    doi?: string;
  };
  processing: PdfProcessingState;
  permissions: {
    canAnnotate: boolean;
    canExport: boolean;
  };
}

const localPdfScheme = "local-pdf://";

export function researchDocumentId(
  projectId: string | undefined,
  fileId: string,
): string {
  // A PDF from outside the project is the same document whichever project is open.
  const owner = fileId.startsWith(localPdfScheme) ? "local" : (projectId ?? "local");
  return `pdf:${owner}:${fileId}`;
}

/**
 * Names a PDF opened from outside the project after its contents, so its
 * highlights and notes are found again the next time it is opened.
 */
export async function localPdfPath(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${localPdfScheme}${hash}`;
}
