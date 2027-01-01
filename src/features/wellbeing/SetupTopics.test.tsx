import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SetupWizard } from "../../components/SetupWizard";
import { defaultAiConfig, type AiConfig } from "../ai/aiConfig";
import { keepTopics, nobodyYet } from "./aboutYou";
import { fetchAuthorPapers } from "./ownPapers";
import { changeWellbeing, wellbeingSettings } from "./wellbeingSettings";

vi.mock("./ownPapers", async (original) => ({
  ...(await original<typeof import("./ownPapers")>()),
  fetchAuthorPapers: vi.fn(),
}));

const ada = {
  id: "A12345",
  orcid: "0000-0002-1825-0097",
  name: "Ada Lovelace",
  institution: "London",
  topics: ["Computing history"],
  papers: 2,
};
const other = { ...ada, id: "A99999", orcid: "", institution: "Paris", papers: 7 };
const findAuthors = vi.fn();
const before = window.latexdo;

beforeEach(() => {
  localStorage.clear();
  wellbeingSettings.forget();
  findAuthors.mockReset().mockResolvedValue({
    matches: [other, ada],
    more: false,
    partial: false,
  });
  vi.mocked(fetchAuthorPapers)
    .mockReset()
    .mockResolvedValue(
      ["Mutation testing for compilers", "Faster mutation testing"].map(
        (title, place) => ({
          id: `W${place}`,
          title,
          doi: "",
          year: 2020,
          citations: 0,
        }),
      ),
    );
  window.latexdo = { ...before, library: { findAuthors } } as never;
});
afterEach(() => {
  window.latexdo = before;
});

const next = () => fireEvent.click(screen.getByRole("button", { name: "Continue" }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

function openNamePage() {
  const onComplete = vi.fn<(config: AiConfig) => void>();
  render(
    <SetupWizard
      initialConfig={{ ...defaultAiConfig, provider: "off" }}
      isDesktop={false}
      legalAccepted
      onApplyTheme={vi.fn()}
      onComplete={onComplete}
    />,
  );
  next();
  next();
  return onComplete;
}

async function chooseAda() {
  type("First name", "Ada");
  type("Last name", "Lovelace");
  fireEvent.click(screen.getByRole("button", { name: "Find my topics" }));
  fireEvent.click(await screen.findByRole("button", { name: /London/ }));
  await screen.findByText("mutation testing");
}

async function finish(onComplete: ReturnType<typeof openNamePage>) {
  fireEvent.click(screen.getByRole("button", { name: "Skip setup" }));
  fireEvent.click(await screen.findByRole("button", { name: /Start writing/i }));
  await waitFor(() => expect(onComplete).toHaveBeenCalled());
  return onComplete.mock.calls[0][0].profile;
}

it("sends the name only when asked, and keeps the topics of the person chosen", async () => {
  const onComplete = openNamePage();
  expect(screen.getByRole("button", { name: "Find my topics" })).toBeDisabled();
  type("First name", "Ada");
  type("Last name", "Lovelace");
  expect(findAuthors).not.toHaveBeenCalled();
  await chooseAda();
  expect(findAuthors).toHaveBeenCalledExactlyOnceWith("Ada Lovelace");
  type("Add a topic", "Program repair");
  fireEvent.keyDown(screen.getByLabelText("Add a topic"), { key: "Enter" });
  expect(wellbeingSettings.get().interests).toEqual([]);

  const profile = await finish(onComplete);
  expect(profile).toMatchObject({ orcidId: ada.orcid, displayName: "Ada Lovelace" });
  expect(profile.papers).toHaveLength(2);
  expect(wellbeingSettings.get().interests).toEqual([
    "Program repair",
    "mutation testing",
  ]);
});

it("forgets the person when the name changes or they stay anonymous", async () => {
  const onComplete = openNamePage();
  await chooseAda();
  type("Last name", "Byron");
  expect(screen.queryByText("mutation testing")).toBeNull();
  await chooseAda();
  fireEvent.click(screen.getByRole("button", { name: "Stay anonymous" }));
  const profile = await finish(onComplete);
  expect(profile).toMatchObject({ orcidId: "", displayName: "", papers: [] });
  expect(wellbeingSettings.get().interests).toEqual([]);
});

it("drops an answer for a name that was changed since", async () => {
  let answer: (value: unknown) => void = () => undefined;
  findAuthors.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  openNamePage();
  type("First name", "Ada");
  type("Last name", "Lovelace");
  fireEvent.click(screen.getByRole("button", { name: "Find my topics" }));
  type("Last name", "Byron");
  await act(async () => answer({ matches: [ada] }));
  expect(screen.queryByText("Which one is you?")).toBeNull();
});

it("says when nobody is found or nothing answers, and uses broad topics without titles", async () => {
  openNamePage();
  type("First name", "Ada");
  type("Last name", "Lovelace");
  const find = screen.getByRole("button", { name: "Find my topics" });
  findAuthors.mockResolvedValueOnce({ matches: [] });
  fireEvent.click(find);
  expect(await screen.findByText(/No papers under this name/)).toBeVisible();
  findAuthors.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(find);
  expect(await screen.findByText(/Could not look/)).toBeVisible();
  vi.mocked(fetchAuthorPapers).mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(find);
  fireEvent.click(await screen.findByRole("button", { name: /London/ }));
  expect(await screen.findByText("Computing history")).toBeVisible();
});

it("does not bring back a topic that was removed", () => {
  changeWellbeing({ interests: ["Testing", "Logic"], avoid: ["compilers"] });
  keepTopics({ ...nobodyYet, found: ["Compilers"], removed: ["testing"] });
  expect(wellbeingSettings.get()).toMatchObject({
    interests: ["Compilers", "Logic"],
    notInterested: ["testing"],
    avoid: [],
  });
});
