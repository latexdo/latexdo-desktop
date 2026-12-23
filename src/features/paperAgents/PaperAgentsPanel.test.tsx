import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadPaperSource } from "../../checks/paperSource";
import { defaultAiConfig } from "../ai/aiConfig";
import { askAssistant } from "../paperExperiment/askAssistant";
import { PaperAgentsPanel, type PaperAgentTab } from "./PaperAgentsPanel";
import type { PaperAgentsHost } from "./panelParts";

vi.mock("../paperExperiment/askAssistant", () => ({
  askAssistant: vi.fn(),
  newExperimentRequestId: () => "id",
}));
vi.mock("./citedSource", () => ({
  readCitedSource: async () => ({
    coverage: "full",
    text: "In our tests we reach 94.2% accuracy.",
    origin: "arxiv.org",
  }),
}));
vi.mock("./pdfText", () => ({
  readPdfText: async () => ({
    pages: ["words ".repeat(50), "words ".repeat(50)],
    info: {},
    size: { width: 210, height: 297 },
  }),
}));

const api = {
  library: { snapshot: vi.fn(async () => ({ items: [] })) },
  getGitRepositoryInfo: vi.fn(async () => ({ remotes: ["origin"] })),
  listPaperVersions: vi.fn(async (): Promise<unknown[]> => []),
  runGitAction: vi.fn(async () => ({ message: "Saved." })),
  hasHotcrpToken: vi.fn(async () => false),
  saveHotcrpToken: vi.fn(async () => undefined),
  checkHotcrpUpload: vi.fn(),
  uploadToHotcrp: vi.fn(),
  checkArtifactLinks: vi.fn(),
};
const pdf = new Uint8Array([1]);
const host = {
  projectId: "p",
  aiConfig: { ...defaultAiConfig, provider: "cloud" as const },
  aiProblem: null as string | null,
  bibliography: [{ key: "a", type: "article", title: "A", sourceFile: "x.bib" }],
  knownNames: "Ada Lovelace",
  readSource: () =>
    loadPaperSource("main.tex", async (file) =>
      file === "main.tex"
        ? "\\documentclass{article}\\begin{document}Smith reaches 97\\% accuracy there \\cite{a}. Our code is at https://github.com/me/x.\\end{document}"
        : null,
    ),
  buildPdf: vi.fn(async () => pdf),
  saveAll: vi.fn(async () => undefined),
  openPlace: vi.fn(),
  addReference: vi.fn(),
  openAiSettings: vi.fn(),
  runExperiment: vi.fn(),
  comparePdf: vi.fn(),
} satisfies PaperAgentsHost;

function Panel({ first, with: changes }: { first: PaperAgentTab; with?: object }) {
  const [tab, setTab] = useState(first);
  return (
    <PaperAgentsPanel
      tab={tab}
      onTab={setTab}
      host={{ ...host, ...changes }}
      onClose={() => {}}
    />
  );
}
const click = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  window.latexdo = api as unknown as typeof window.latexdo;
});
afterEach(cleanup);

it("shows what a cited paper really says, and looks for a better one", async () => {
  vi.mocked(askAssistant).mockResolvedValueOnce(
    JSON.stringify({
      claims: [
        {
          id: 1,
          verdict: "contradicted",
          quote: "we reach 94.2% accuracy",
          explanation: "It is 94.2%.",
        },
      ],
    }),
  );
  render(<Panel first="claims" />);
  await click("Check Citations");
  expect(await screen.findByText("Paper says otherwise")).toBeTruthy();
  expect(screen.getByText("we reach 94.2% accuracy")).toBeTruthy();
  await click("Show in Text");
  expect(host.openPlace).toHaveBeenCalledWith("main.tex", 1);
  await click("Find a Better Reference");
  expect(
    screen.getByLabelText<HTMLTextAreaElement>("Look for something in particular")
      .value,
  ).toContain("Smith reaches 97");
  // The first tab keeps its results.
  fireEvent.click(screen.getByRole("tab", { name: "Citations" }));
  expect(screen.getByText("Paper says otherwise")).toBeTruthy();
});

it("needs the assistant only where it is used", async () => {
  render(<Panel first="claims" with={{ aiProblem: "This needs the AI assistant." }} />);
  expect(
    screen.getByRole<HTMLButtonElement>("button", { name: "Check Citations" }).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("tab", { name: "Rules" }));
  await click("Enter Them Myself");
  type("Page limit", "1");
  await click("Check My Paper");
  expect(await screen.findByText("1 page over the limit of 1")).toBeTruthy();
  expect(askAssistant).not.toHaveBeenCalled();
});

it("says what is behind the paper's own link", async () => {
  api.checkArtifactLinks.mockResolvedValue([
    {
      url: "https://github.com/me/x",
      kind: "repository",
      state: "missing",
      summary: "Not found.",
      problems: ["Readers cannot open this link."],
      found: [],
    },
  ]);
  render(<Panel first="artifacts" />);
  await click("Check Links");
  expect(await screen.findByText("Not available")).toBeTruthy();
  expect(screen.getByText("Readers cannot open this link.")).toBeTruthy();
});

it("saves everything, then names a version", async () => {
  api.listPaperVersions.mockResolvedValue([
    {
      name: "submitted",
      commit: "abcdef1234",
      title: "Submitted",
      notes: "First try",
      createdAt: "2026-12-01T10:00:00Z",
      author: "Ada",
    },
  ]);
  render(<Panel first="versions" />);
  await screen.findByText("First try");
  type("Name", "After rebuttal");
  await click("Save This Version");
  expect(host.saveAll).toHaveBeenCalled();
  expect(api.runGitAction).toHaveBeenCalledWith("p", {
    kind: "create-version",
    tag: "after-rebuttal",
    title: "After rebuttal",
    notes: "",
  });
  await click("Compare PDF with Now");
  expect(host.comparePdf).toHaveBeenCalledWith("abcdef1234", "Submitted");
});

it("uploads only after a check, and the very PDF that was checked", async () => {
  api.checkHotcrpUpload.mockResolvedValue({
    accepted: true,
    messages: [{ level: "warning", text: "Margins look small" }],
    paper: { pid: 42, title: "My Paper", status: "submitted", modifiedAt: 1 },
  });
  api.uploadToHotcrp.mockResolvedValue({ status: "uploaded", messages: [] });
  render(<Panel first="hotcrp" />);
  expect(screen.queryByRole("button", { name: "Upload…" })).toBeNull();
  type("Conference site", "https://conf.hotcrp.com");
  type("Submission number", "42");
  type("API token", "hct_12345678");
  await click("Check Without Uploading");
  expect(api.saveHotcrpToken).toHaveBeenCalledWith(
    "https://conf.hotcrp.com",
    "hct_12345678",
  );
  expect(await screen.findByText("Margins look small")).toBeTruthy();
  await click("Upload…");
  expect(api.uploadToHotcrp).toHaveBeenCalledWith(
    "https://conf.hotcrp.com",
    "42",
    "submission",
    pdf,
  );
  expect(host.buildPdf).toHaveBeenCalledTimes(1);
  expect(await screen.findByText(/^Uploaded\./)).toBeTruthy();
});
