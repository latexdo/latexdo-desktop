import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SetupWizard } from "../../components/SetupWizard";
import { defaultAiConfig, type AiConfig } from "../ai/aiConfig";
import { fetchJson } from "../scholarly/scholarlyClient";
import { keepKeywords, keywordsOf, readWork } from "./aboutYou";
import { changeWellbeing, wellbeingSettings } from "./wellbeingSettings";

vi.mock("../scholarly/scholarlyClient", async (original) => ({
  ...(await original<typeof import("../scholarly/scholarlyClient")>()),
  fetchJson: vi.fn(),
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
const keywords = (...names: string[]) =>
  names.map((display_name) => ({ display_name, score: 0.5 }));
const works = [
  {
    title: "On <i>engines</i>",
    doi: "https://doi.org/10.1/a",
    publication_year: 2026,
    keywords: keywords(
      "Engines",
      "Looms",
      "Cards",
      "Notes",
      "Numbers",
      "Music",
      "Poems",
    ),
  },
  {
    title: "More",
    publication_year: 2025,
    keywords: keywords("Engines", "Mathematics"),
  },
];
const findAuthors = vi.fn();
const before = window.latexdo;

beforeEach(() => {
  localStorage.clear();
  wellbeingSettings.forget();
  findAuthors.mockReset().mockResolvedValue({ matches: [other, ada], more: false });
  vi.mocked(fetchJson).mockReset().mockResolvedValue({ results: works });
  window.latexdo = { ...before, library: { findAuthors } } as never;
});
afterEach(() => {
  window.latexdo = before;
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const next = () => fireEvent.click(button("Continue"));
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
function giveName(last = "Lovelace") {
  type("First name", "Ada");
  type("Last name", last);
  next();
}
const pressed = () =>
  within(screen.getByRole("group", { name: "Keywords" }))
    .getAllByRole("button", { pressed: true })
    .map(({ textContent }) => textContent);

async function finish(onComplete: ReturnType<typeof openNamePage>) {
  // From the name or the theme to the end.
  while (!screen.queryByRole("radiogroup", { name: "Assistant" })) next();
  next();
  fireEvent.click(await screen.findByRole("button", { name: /Start writing/i }));
  await waitFor(() => expect(onComplete).toHaveBeenCalled());
  return onComplete.mock.calls[0][0].profile;
}

it("looks by itself after the name, asks who, and keeps the keywords chosen", async () => {
  const onComplete = openNamePage();
  type("First name", "Ada");
  type("Last name", "Lovelace");
  expect(findAuthors).not.toHaveBeenCalled();
  next();
  expect(screen.getByRole("dialog", { name: "Looking for your work" })).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: /London/ }));
  expect(
    await screen.findByRole("dialog", { name: "What do you work on?" }),
  ).toBeVisible();
  expect(findAuthors).toHaveBeenCalledExactlyOnceWith("Ada Lovelace");
  expect(pressed()).toEqual(["Engines", "Looms", "Cards", "Notes"]);

  fireEvent.click(button("Looms"));
  type("Add your own", "  Weaving ");
  fireEvent.keyDown(screen.getByLabelText("Add your own"), { key: "Enter" });
  fireEvent.click(button("Music"));
  // Six at most: typed but not entered counts as well.
  type("Add your own", "Flight");
  fireEvent.click(button("Done"));
  expect(screen.getByRole("heading", { name: "Choose your theme" })).toBeVisible();
  expect(wellbeingSettings.get().interests).toEqual([]);

  // Back and forth again: nothing is looked up twice.
  fireEvent.click(button("Back"));
  next();
  expect(pressed()).toHaveLength(6);
  expect(button("Poems")).toBeDisabled();
  expect(findAuthors).toHaveBeenCalledOnce();
  fireEvent.click(button("Done"));

  const profile = await finish(onComplete);
  expect(profile).toMatchObject({
    orcidId: ada.orcid,
    displayName: "Ada Lovelace",
    papers: [{ title: "On engines", year: "2026", doi: "10.1/a" }, { title: "More" }],
  });
  expect(wellbeingSettings.get()).toMatchObject({
    interests: ["Engines", "Cards", "Notes", "Weaving", "Music", "Flight"],
    notInterested: ["Looms", "Numbers", "Poems"],
  });
});

it("does not ask when one person has the name, but lets them object", async () => {
  findAuthors.mockResolvedValue({ matches: [ada], more: false });
  const onComplete = openNamePage();
  giveName();
  expect(await screen.findByText(/Ada Lovelace · London/)).toBeVisible();
  fireEvent.click(button("Not you?"));
  fireEvent.click(button("None of these"));
  expect(screen.getByText(/No papers by Ada Lovelace yet/)).toBeVisible();
  type("Add your own", "Looms");
  fireEvent.click(button("Done"));
  const profile = await finish(onComplete);
  expect(profile).toMatchObject({ orcidId: "", papers: [] });
  expect(wellbeingSettings.get().interests).toEqual(["Looms"]);
});

it("forgets the person when the name changes or they stay anonymous", async () => {
  findAuthors.mockResolvedValue({ matches: [ada], more: false });
  const onComplete = openNamePage();
  giveName();
  await screen.findByText(/London/);
  fireEvent.click(button("Done"));
  fireEvent.click(button("Back"));
  type("Last name", "Byron");
  next();
  await waitFor(() => expect(findAuthors).toHaveBeenLastCalledWith("Ada Byron"));
  await screen.findByText(/London/);
  fireEvent.click(button("Done"));
  fireEvent.click(button("Back"));
  findAuthors.mockClear();
  fireEvent.click(button("Stay anonymous"));
  const first = (screen.getByLabelText("First name") as HTMLInputElement).value;
  fireEvent.click(button("Another name"));
  expect(screen.getByLabelText("First name")).not.toHaveValue(first);
  const profile = await finish(onComplete);
  expect(profile).toMatchObject({
    mode: "anonymous",
    orcidId: "",
    papers: [],
    includeInContext: false,
  });
  expect(profile.displayName).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  expect(findAuthors).not.toHaveBeenCalled();
  expect(wellbeingSettings.get().interests).toEqual([]);
});

it("can be left at any moment, and ignores what comes after", async () => {
  let answer: (value: unknown) => void = () => undefined;
  findAuthors.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  openNamePage();
  giveName();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("dialog", { name: "Looking for your work" })).toBeNull();
  expect(screen.getByLabelText("First name")).toHaveValue("Ada");
  next();
  fireEvent.click(button("Not now"));
  expect(screen.getByRole("heading", { name: "Choose your theme" })).toBeVisible();
  await act(async () => answer({ matches: [ada] }));
  expect(fetchJson).not.toHaveBeenCalled();
});

it("still lets them choose when a service does not answer", async () => {
  openNamePage();
  findAuthors.mockRejectedValueOnce(new Error("offline"));
  giveName();
  expect(await screen.findByText(/could not look right now/)).toBeVisible();
  fireEvent.keyDown(window, { key: "Escape" });
  vi.mocked(fetchJson).mockRejectedValueOnce(new Error("offline"));
  next();
  fireEvent.click(await screen.findByRole("button", { name: /London/ }));
  expect(
    await screen.findByRole("button", { name: "Computing history" }),
  ).toBeVisible();
});

it("does not look for a nickname, or where there is no library", () => {
  openNamePage();
  type("First name", "Ada");
  next();
  expect(screen.getByRole("heading", { name: "Choose your theme" })).toBeVisible();
  window.latexdo = { ...before, runtime: "browser", library: { findAuthors } } as never;
  fireEvent.click(button("Back"));
  giveName();
  expect(screen.getByRole("heading", { name: "Choose your theme" })).toBeVisible();
  expect(findAuthors).not.toHaveBeenCalled();
});

it("ranks keywords by what someone does now, without broad or double ones", () => {
  const paper = (year: number, ...names: string[]) => ({
    publication_year: year,
    keywords: keywords(...names),
  });
  expect(
    keywordsOf(
      [
        ...Array.from({ length: 4 }, () => paper(1995, "Steam", "Mathematics")),
        paper(2026, "Language models", "Once"),
        paper(2026, "language model", "Large language models"),
        paper(2025, "Large language model"),
      ],
      2026,
    ),
  ).toEqual(["Language models", "Steam"]);
});

it("falls back on titles and topics, for someone only ORCID knows", async () => {
  vi.mocked(fetchJson).mockResolvedValue({
    results: [
      { title: "Faster mutation testing" },
      { title: "Mutation testing again" },
    ],
  });
  const { suggested } = await readWork({ ...ada, id: "" });
  expect(suggested).toEqual(["mutation testing", "Computing history"]);
  expect(vi.mocked(fetchJson).mock.calls[0][0]).toContain("author.orcid");
});

it("does not bring back a keyword that was left", () => {
  changeWellbeing({ interests: ["Testing", "Logic"], avoid: ["compilers"] });
  keepKeywords({
    person: null,
    papers: [],
    suggested: ["Compilers", "testing"],
    chosen: ["Compilers"],
  });
  expect(wellbeingSettings.get()).toMatchObject({
    interests: ["Compilers", "Logic"],
    notInterested: ["testing"],
    avoid: [],
  });
});

it("looks again for someone who gives their name after all", async () => {
  openNamePage();
  fireEvent.click(button("Stay anonymous"));
  giveName();
  await waitFor(() => expect(findAuthors).toHaveBeenCalledWith("Ada Lovelace"));
});
