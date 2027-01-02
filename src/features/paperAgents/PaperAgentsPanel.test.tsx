import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadPaperSource } from "../../checks/paperSource";
import { defaultAiConfig } from "../ai/aiConfig";
import { askAssistant } from "../paperExperiment/askAssistant";
import { searchCrossref, searchOpenAlex } from "../scholarly/scholarlyClient";
import { PaperAgentsPanel, type PaperAgentTab } from "./PaperAgentsPanel";
import type { PaperAgentsHost } from "./panelParts";
import { emptyRules } from "./submissionRules";

vi.mock("../paperExperiment/askAssistant", () => ({
  askAssistant: vi.fn(),
  newExperimentRequestId: () => "id",
}));
vi.mock("../scholarly/scholarlyClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../scholarly/scholarlyClient")>()),
  searchOpenAlex: vi.fn(),
  searchCrossref: vi.fn(),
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
  checkArtifactLinks: vi.fn(),
  exportPaperVersion: vi.fn(),
  fetchWebText: vi.fn(),
  openExternalUrl: vi.fn(async () => undefined),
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
  buildPaper: vi.fn(async () => ({ data: new Uint8Array(), path: "main.pdf" })),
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

const found = (title: string) => ({
  provider: "OpenAlex" as const,
  title,
  authors: ["Ada", "Bob", "Cy", "Di"],
  year: 2025,
  venue: "ICSE",
  url: "https://example.org/paper",
  citationCount: 7,
});

it("suggests real papers and adds them to the bibliography", async () => {
  vi.mocked(askAssistant)
    .mockResolvedValueOnce(JSON.stringify({ queries: ["batching in databases"] }))
    .mockResolvedValueOnce(
      JSON.stringify({
        references: [{ number: 1, why: "It measures this.", where: "Related Work" }],
      }),
    );
  // One index is enough.
  vi.mocked(searchOpenAlex).mockResolvedValue([found("Batching in Databases")]);
  vi.mocked(searchCrossref).mockRejectedValue(new Error("offline"));
  render(<Panel first="references" />);
  type("Look for something in particular", "batching");
  await click("Find References");
  expect(await screen.findByText("Batching in Databases")).toBeTruthy();
  expect(
    screen.getByText("Ada, Bob, Cy et al. · 2025 · ICSE · cited 7 times"),
  ).toBeTruthy();
  expect(screen.getByText("It measures this.")).toBeTruthy();
  expect(screen.getByText("Fits in: Related Work")).toBeTruthy();
  await click("Open");
  expect(api.openExternalUrl).toHaveBeenCalledWith("https://example.org/paper");

  host.addReference.mockResolvedValueOnce(null).mockResolvedValueOnce("ada2025");
  await click("Add to Bibliography");
  expect(screen.getByRole("alert").textContent).toContain("could not be added");
  await click("Add to Bibliography");
  expect(screen.getByText("ada2025")).toBeTruthy();
});

it("says when no index answers, and when nothing is missing", async () => {
  const queries = JSON.stringify({ queries: ["batching in databases"] });
  vi.mocked(askAssistant).mockResolvedValue(queries);
  vi.mocked(searchOpenAlex).mockRejectedValue(new Error("offline"));
  vi.mocked(searchCrossref).mockRejectedValue(new Error("offline"));
  render(<Panel first="references" />);
  await click("Find References");
  expect((await screen.findByRole("alert")).textContent).toContain("did not answer");
  vi.mocked(searchOpenAlex).mockResolvedValue([]);
  await click("Find References");
  expect(await screen.findByText(/^Nothing relevant was found/)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("stops a task, and ignores the answer that comes later", async () => {
  let answer!: (reply: string) => void;
  vi.mocked(askAssistant).mockReturnValueOnce(
    new Promise((resolve) => (answer = resolve)),
  );
  render(<Panel first="references" />);
  await click("Find References");
  expect(screen.getByText("Reading your paper…")).toBeTruthy();
  await click("Stop");
  expect(screen.queryByText("Reading your paper…")).toBeNull();
  await act(async () => answer(JSON.stringify({ queries: ["late"] })));
  expect(searchOpenAlex).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("reads the rules from a call and checks the paper against them", async () => {
  api.fetchWebText.mockResolvedValue({
    url: "https://conf.org/cfp",
    text: "Papers have at most 5 pages of text. Reviewing is double-blind for all.",
  });
  vi.mocked(askAssistant)
    .mockResolvedValueOnce(
      JSON.stringify({
        venue: "ICSE 2027",
        pageLimit: 5,
        anonymous: true,
        other: ["Artifacts must be shared", "Say who paid for the work"],
        quotes: {
          pageLimit: "at most 5 pages of text",
          anonymous: "Reviewing is double-blind",
        },
      }),
    )
    .mockResolvedValueOnce(
      JSON.stringify({
        rules: [
          {
            id: 1,
            state: "met",
            quote: "Our code is at https",
            reason: "It is linked.",
          },
          { id: 2, state: "not-met", reason: "Nothing is said." },
        ],
      }),
    );
  render(<Panel first="submission" />);
  type("Call for papers", "https://conf.org/cfp");
  type("Track", "research");
  await click("Read the Rules");
  expect(await screen.findByText("ICSE 2027")).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>("Page limit").value).toBe("5");
  expect(screen.getByText("“at most 5 pages of text”")).toBeTruthy();
  type("Names that must not appear, separated by commas", "Grace Hopper");
  await click("Check My Paper");
  expect(await screen.findByText("Artifacts must be shared")).toBeTruthy();
  expect(screen.getByText("Nothing is said.")).toBeTruthy();
});

it("takes rules by hand, and says why there is no PDF to check", async () => {
  window.localStorage.setItem(
    "latexdo.submission.v1.p",
    JSON.stringify({ rules: { ...emptyRules, other: ["Use blue figures"] } }),
  );
  host.buildPdf.mockRejectedValueOnce(new Error("LaTeX stopped at line 3"));
  render(<Panel first="submission" with={{ aiProblem: "No assistant." }} />);
  type("Page limit", "9");
  type("Extra pages for references", "2");
  type("LaTeX class", "acmart");
  type("Words in the abstract", "150");
  fireEvent.click(screen.getByLabelText("References count towards the limit"));
  fireEvent.click(screen.getByLabelText("Authors must be hidden (double-blind)"));
  expect(
    JSON.parse(window.localStorage.getItem("latexdo.submission.v1.p")!).rules,
  ).toMatchObject({
    pageLimit: 9,
    referencePages: 2,
    documentClass: "acmart",
    abstractWords: 150,
    referencesCount: true,
    anonymous: true,
  });
  await click("Check My Paper");
  expect(await screen.findByText("LaTeX stopped at line 3")).toBeTruthy();
  expect(screen.getByText("Use blue figures")).toBeTruthy();
  expect(screen.getAllByText("Check this one yourself.").length).toBeGreaterThan(0);
  expect(askAssistant).not.toHaveBeenCalled();
});

it("starts keeping versions in a folder without Git", async () => {
  api.getGitRepositoryInfo.mockRejectedValueOnce(new Error("Not a git repository"));
  render(<Panel first="versions" />);
  await screen.findByRole("button", { name: "Start Keeping Versions" });
  await click("Start Keeping Versions");
  expect(api.runGitAction).toHaveBeenCalledWith("p", { kind: "init" });
  expect(await screen.findByLabelText("Name")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("saves a version's files and pushes its tag", async () => {
  api.listPaperVersions.mockResolvedValue([
    {
      name: "v1",
      commit: "abcdef1234",
      title: "",
      notes: "",
      createdAt: "",
      author: "",
    },
  ]);
  api.exportPaperVersion.mockResolvedValue("/tmp/v1.zip");
  render(<Panel first="versions" />);
  await screen.findByText("v1");
  await click("Save Files…");
  expect(api.exportPaperVersion).toHaveBeenCalledWith("p", "abcdef1234", "v1");
  expect(screen.getByText("Saved /tmp/v1.zip")).toBeTruthy();
  api.runGitAction.mockRejectedValueOnce(new Error("The remote refused"));
  await click("Push");
  expect(api.runGitAction).toHaveBeenCalledWith("p", {
    kind: "push-version",
    tag: "v1",
  });
  expect(screen.getByRole("alert").textContent).toBe("The remote refused");
});

it("moves between the tabs with the arrow keys", () => {
  render(<Panel first="claims" />);
  fireEvent.keyDown(screen.getByRole("tab", { name: "Citations" }), {
    key: "ArrowLeft",
  });
  const last = screen.getByRole("tab", { name: "Versions" });
  expect(last.getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(last);
});

it("closes with Escape, and only hides in another place", () => {
  const onClose = vi.fn();
  const panel = (hidden: boolean) => (
    <PaperAgentsPanel
      tab="claims"
      onTab={vi.fn()}
      host={host as unknown as PaperAgentsHost}
      onClose={onClose}
      hidden={hidden}
    />
  );
  const { rerender } = render(panel(false));
  const region = screen.getByRole("region", { name: "Prepare your paper" });
  expect(document.activeElement).toBe(region);
  rerender(panel(true));
  expect(region.hidden).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
  rerender(panel(false));
  fireEvent.keyDown(region, { key: "Escape" });
  expect(onClose).toHaveBeenCalledOnce();
});
