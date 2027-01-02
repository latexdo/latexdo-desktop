import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { defaultAiConfig } from "../../ai/aiConfig";
import type { PdfAnnotation } from "../domain/PdfAnnotation";
import type { ResearchDocument } from "../domain/ResearchDocument";
import { loadPdfReviews, savePdfReviews } from "./pdfPaperReview";
import { PdfReviewPane } from "./PdfReviewPane";
import { lastTemplate, reviewTemplates } from "./reviewTemplate";

const mocks = vi.hoisted(() => ({
  ask: vi.fn(),
  read: vi.fn(async () => ({ pages: ["We show it works."] })),
}));
vi.mock("../../paperExperiment/askAssistant", () => ({
  askAssistant: mocks.ask,
  newExperimentRequestId: () => "r",
}));
vi.mock("../../paperAgents/pdfText", () => ({ readPdfText: mocks.read }));

const paper = (id: string) =>
  ({ id, name: `${id}.pdf`, metadata: { title: id } }) as unknown as ResearchDocument;
const notes = (...comments: string[]) =>
  comments.map((comment, index) => ({
    id: `n${index}`,
    pageNumber: index + 1,
    comment,
  })) as unknown as PdfAnnotation[];
const show = (id = "new", ready = true, annotations: PdfAnnotation[] = []) => {
  const onOpenSettings = vi.fn();
  const onShowNote = vi.fn();
  const onShowPage = vi.fn();
  const onAsk = vi.fn();
  const view = render(
    <PdfReviewPane
      document={paper(id)}
      data={new Uint8Array([1])}
      annotations={annotations}
      config={defaultAiConfig}
      ready={ready}
      onOpenSettings={onOpenSettings}
      onShowNote={onShowNote}
      onShowPage={onShowPage}
      onAsk={onAsk}
    />,
  );
  return { onOpenSettings, onShowNote, onShowPage, onAsk, ...view };
};
const choose = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const press = async (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => {
  window.localStorage.clear();
  reviewTemplates.forget();
  lastTemplate.forget();
  mocks.ask.mockReset();
  mocks.read.mockReset();
});

const giveForm = async (text: string) => {
  fireEvent.change(screen.getByLabelText("Review form"), { target: { value: text } });
  await press("Use this form");
};

const pages = [
  "We show that listening helps programmers a lot.",
  "We recruited eighteen participants from one university.",
  "Accuracy rose from 61% to 74% in the listening group.",
  "All tasks were written in Java by the first author.",
];
const findings = JSON.stringify({
  findings: [
    ["result", 1, "listening helps programmers"],
    ["doubt", 2, "eighteen participants from one university"],
    ["result", 3, "from 61% to 74% in the listening group"],
    ["doubt", 4, "written in Java by the first author"],
  ].map(([kind, page, quote]) => ({ kind, page, quote, text: `About ${quote}` })),
});
const why =
  "This weakens the claim that it holds for programmers in general, so a second site is needed.";
const review = (extra: object = {}) =>
  JSON.stringify({
    understood: { tested: { text: "With eighteen people.", from: ["F2"] } },
    sections: [
      { section: "S1", points: [{ text: `The gain is large. ${why}`, from: ["F3"] }] },
      {
        section: "S2",
        points: [
          { text: `One site only. ${why}`, from: ["F2"] },
          { text: `One author wrote all tasks. ${why}`, from: ["F4"] },
        ],
      },
      { section: "S3", points: [{ text: "5", from: ["F3"] }] },
    ],
    ...extra,
  });

it("starts with three things to do", () => {
  const { onAsk } = show("start", true, notes("no baselin"));
  expect(
    screen.getByRole("button", { name: /Use my notes.*Your 1 note/ }),
  ).toBeVisible();
  choose(/Ask a question/);
  expect(onAsk).toHaveBeenCalledOnce();
});

it("fills in the form from the whole paper, and leaves the score alone", async () => {
  mocks.read.mockResolvedValue({ pages });
  const { onShowPage } = show();
  choose(/Fill in my form/);
  await giveForm("Strengths:\nWeaknesses:\nOverall merit (1-5):");
  mocks.ask.mockResolvedValueOnce(findings);
  // Shallow first: it has to try again.
  mocks.ask.mockResolvedValueOnce(
    JSON.stringify({
      sections: [{ section: "S1", points: [{ text: "Nice.", from: ["F1"] }] }],
    }),
  );
  mocks.ask.mockResolvedValueOnce(review());
  await press("Fill in my form");
  expect(await screen.findByLabelText("Point from page 2")).toHaveValue(
    `One site only. ${why}`,
  );
  const asked = mocks.ask.mock.calls.map(
    ([, messages]) => messages as { content: string }[],
  );
  // Everything was read, not only the beginning.
  for (const page of pages) expect(asked[0]![1]!.content).toContain(page);
  expect(asked[2]![1]!.content).toContain("not good enough");
  expect(asked[1]![1]!.content).not.toContain("Overall merit");
  expect(screen.getByLabelText("Overall merit (1-5)")).toHaveValue("");
  expect(screen.queryByDisplayValue("5")).toBeNull();
  expect(screen.getByText("4 of 4 pages")).toBeVisible();
  expect(screen.getByText(/With eighteen people/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "p. 4" }));
  expect(onShowPage).toHaveBeenCalledWith(4);
});

it("reads it again without touching what the reviewer changed", async () => {
  mocks.read.mockResolvedValue({ pages });
  show("again");
  choose(/Fill in my form/);
  await giveForm("Strengths:\nWeaknesses:\nScore (1-5):");
  mocks.ask.mockResolvedValueOnce(findings).mockResolvedValueOnce(review());
  await press("Fill in my form");
  fireEvent.change(await screen.findByLabelText("Point from page 2"), {
    target: { value: "Mine now" },
  });
  mocks.ask.mockResolvedValueOnce(findings).mockResolvedValueOnce(review());
  await press("Read it again");
  await waitFor(() =>
    expect(screen.getAllByLabelText("Point from page 2")).toHaveLength(2),
  );
  expect(screen.getByDisplayValue("Mine now")).toBeVisible();
  expect(screen.getAllByLabelText("Point from page 4")).toHaveLength(1);
});

it("keeps the form when reading fails", async () => {
  show("fails");
  choose(/Fill in my form/);
  await giveForm("Strengths:\nWeaknesses:");
  mocks.read.mockResolvedValue({ pages });
  mocks.ask.mockRejectedValueOnce(new Error("No connection"));
  await press("Fill in my form");
  expect(await screen.findByRole("alert")).toHaveTextContent("No connection");
  mocks.ask.mockResolvedValue("I liked it.");
  await press("Fill in my form");
  expect(await screen.findByText(/could not read this paper/)).toBeVisible();
  mocks.read.mockResolvedValue({ pages: [" "] });
  await press("Fill in my form");
  expect(await screen.findByText(/no text to read/)).toBeVisible();
});

it("goes on from the review of an older version of the PDF", async () => {
  savePdfReviews("old", [{ text: "Old points", at: 5, paper: "m", title: "Study" }]);
  mocks.read.mockResolvedValue({ pages });
  show();
  fireEvent.change(screen.getByLabelText("Continue from an earlier review"), {
    target: { value: "draft:old" },
  });
  mocks.ask
    .mockResolvedValueOnce(findings)
    .mockResolvedValue(
      review({ earlier: [{ issue: "No baseline", state: "solved", from: ["F3"] }] }),
    );
  await press("Fill in my form");
  expect(await screen.findByText("Solved")).toBeVisible();
  expect((mocks.ask.mock.calls[1]![1] as { content: string }[])[1]!.content).toContain(
    "Old points",
  );
});

it("still shows the drafts of before", () => {
  savePdfReviews("new", [{ text: "Kept", at: 5, paper: "m" }]);
  vi.stubGlobal("confirm", () => true);
  show();
  choose(/Earlier drafts \(1\)/);
  expect(screen.getByText("Kept")).toBeVisible();
  choose(/Delete this version/);
  expect(loadPdfReviews("new")).toHaveLength(0);
  expect(screen.getByRole("button", { name: /Ask a question/ })).toBeVisible();
});

it("asks to set up the AI first", async () => {
  const { onOpenSettings } = show("new", false);
  choose(/Fill in my form/);
  await giveForm("Strengths:\nWeaknesses:");
  await press("Set up the AI first");
  expect(onOpenSettings).toHaveBeenCalledOnce();
});

/** The notes, in a form of one's own. */
const notesIn = async (text: string) => {
  choose(/Use my notes/);
  await press("Another form");
  await giveForm(text);
};

it("puts the notes in the reviewer's form, and invents nothing", async () => {
  const { onShowNote } = show("form", true, notes("no baselin", "nice figures"));
  await notesIn("Strengths:\nWeaknesses:\nScore (1-5):");
  mocks.ask.mockResolvedValueOnce(
    JSON.stringify({
      placed: [
        { note: "N1", section: "S2", text: "No baseline." },
        { note: "N2", section: "S1", text: "Nice figures that prove the claims." },
        { note: "N3", section: "S3", text: "4" },
      ],
    }),
  );
  await press("Put in my 2 notes");
  expect(await screen.findByLabelText("Note from page 1")).toHaveValue("No baseline.");
  expect(screen.getByLabelText("Note from page 2")).toHaveValue("nice figures");
  expect(screen.getByLabelText("Score (1-5)")).toHaveValue("");
  expect(screen.getByText("1 still open")).toBeVisible();
  // The paper itself was not read, let alone sent.
  expect(mocks.read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "p. 1" }));
  expect(onShowNote).toHaveBeenCalledWith("n0");
  fireEvent.click(screen.getByRole("button", { name: "Use my exact words" }));
  expect(screen.getByLabelText("Note from page 1")).toHaveValue("no baselin");
});

it("sorts what it can without an AI, and asks for the rest", async () => {
  const view = show("plain", false, notes("Which seeds?", "Section 4"));
  await notesIn("Questions:\nWeaknesses:");
  await press("Put in my 2 notes");
  expect(mocks.ask).not.toHaveBeenCalled();
  expect(screen.getByText("Where do these go?")).toBeVisible();
  fireEvent.change(screen.getAllByLabelText("Move to")[0]!, {
    target: { value: "S2" },
  });
  expect(screen.queryByText("Where do these go?")).toBeNull();
  expect(screen.getByText("Every section is filled in")).toBeVisible();
  view.unmount();
  show("plain", false, notes("Which seeds?", "Section 4"));
  expect(screen.getByLabelText("Note from page 2")).toHaveValue("Section 4");
});

it("sorts at once, and leaves alone what is changed while the AI works", async () => {
  show("both", true, notes("Which seeds?", "no baselin"));
  await notesIn("Questions:\nWeaknesses:");
  let answer = (_: string) => {};
  mocks.ask.mockReturnValueOnce(new Promise<string>((done) => (answer = done)));
  await press("Put in my 2 notes");
  fireEvent.change(screen.getByLabelText("Note from page 1"), {
    target: { value: "Which seeds, and how many?" },
  });
  await act(async () =>
    answer(
      JSON.stringify({
        placed: [
          { note: "N1", section: "S2", text: "Which seeds?" },
          { note: "N2", section: "S2", text: "No baseline." },
        ],
      }),
    ),
  );
  expect(screen.getByLabelText("Note from page 1")).toHaveValue(
    "Which seeds, and how many?",
  );
  expect(screen.getByLabelText("Note from page 2")).toHaveValue("No baseline.");
});

it("sorts by words when the AI does not answer as asked", async () => {
  show("broken", true, notes("Which seeds?"));
  await notesIn("Questions:\nWeaknesses:");
  mocks.ask.mockResolvedValue("Here is my review of the paper.");
  await press("Put in my 1 note");
  expect(await screen.findByText(/no usable answer/)).toBeVisible();
  expect(mocks.ask).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText("Note from page 1")).toHaveValue("Which seeds?");
  expect(screen.queryByText(/Here is my review/)).toBeNull();
});
