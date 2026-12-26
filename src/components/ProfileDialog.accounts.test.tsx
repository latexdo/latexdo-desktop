import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ResearcherProfile } from "../features/ai/researcherProfile";
import { ProfileDialog } from "./ProfileDialog";

const fetchOrcidProfile = vi.hoisted(() => vi.fn());
vi.mock("../features/ai/orcid", async (original) => ({
  ...(await original<object>()),
  fetchOrcidProfile,
}));

const project = (url: string) => ({
  provider: "overleaf" as const,
  username: url,
  displayName: "",
  title: "" as const,
  confirmed: true,
  connectedAt: 1,
  updatedAt: 1,
  projectFetchUrl: url,
});
const profile = {
  mode: "anonymous",
  token: "sch-lunar-beacon-abc",
  orcidId: "",
  displayName: "",
  title: "",
  affiliation: "",
  externalProviders: [],
  papers: [],
  papersFetchedAt: 0,
  includeInContext: true,
} as ResearcherProfile;

function open(props: Partial<ComponentProps<typeof ProfileDialog>> = {}) {
  const onChange = vi.fn();
  render(
    <ProfileDialog
      profile={profile}
      onChange={onChange}
      onClose={vi.fn()}
      {...props}
    />,
  );
  return onChange;
}
/** The link's field, opened first when it is not there yet. */
const git = () => {
  const opener = screen.queryByRole("button", { name: "Import from Overleaf" });
  if (opener) fireEvent.click(opener);
  return screen.getByPlaceholderText(/git\.overleaf\.com/i);
};
const enter = (input: HTMLElement, value: string) => {
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: "a" });
  fireEvent.keyDown(input, { key: "Enter" });
};

beforeEach(() => fetchOrcidProfile.mockReset());

describe("importing from Overleaf", () => {
  const url = "https://git.overleaf.com/abc123";

  it("asks for a real link", () => {
    const onImportOverleafProject = vi.fn();
    open({ onImportOverleafProject });
    enter(git(), "my paper");
    expect(screen.getByText(/Paste the Git link from Overleaf/)).toBeVisible();
    expect(onImportOverleafProject).not.toHaveBeenCalled();
  });

  it("says when only the desktop app can do it", () => {
    open();
    enter(git(), url);
    expect(screen.getByText(/needs the desktop app/)).toBeVisible();
  });

  it("imports with Enter, and shows why an import failed", async () => {
    const onImportOverleafProject = vi
      .fn()
      .mockRejectedValueOnce(new Error("Wrong token"))
      .mockRejectedValueOnce("lost")
      .mockResolvedValue(undefined);
    const onChange = open({ onImportOverleafProject });
    enter(git(), url);
    expect(await screen.findByText("Wrong token")).toBeVisible();
    enter(git(), url);
    expect(await screen.findByText(/Could not import/)).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
    enter(git(), url);
    expect(await screen.findByText("Project imported and opened.")).toBeVisible();
    expect(onChange.mock.lastCall![0].externalProviders).toMatchObject([
      { provider: "overleaf", projectFetchUrl: url },
    ]);
  });

  it("forgets one project and keeps the other", () => {
    const kept = project("https://git.overleaf.com/kept");
    const onChange = open({
      profile: { ...profile, externalProviders: [project(url), kept] },
      onImportOverleafProject: vi.fn(),
    });
    fireEvent.click(screen.getAllByRole("button", { name: /remove|forget/i })[0]);
    expect(onChange.mock.lastCall![0].externalProviders).toEqual([kept]);
  });
});

it("connects ORCID with Enter and explains a failure", async () => {
  const onChange = open();
  fireEvent.click(screen.getByRole("button", { name: "Import ORCID record" }));
  const input = () => screen.getByPlaceholderText(/0000-/);
  fetchOrcidProfile
    .mockRejectedValueOnce(new Error("ORCID is down"))
    .mockRejectedValueOnce("offline")
    .mockResolvedValue({ name: "Ada", papers: [] });
  enter(input(), "0000-0002-1825-0097");
  expect(await screen.findByText("ORCID is down")).toBeVisible();
  enter(input(), "0000-0002-1825-0097");
  expect(await screen.findByText("Failed to reach ORCID.")).toBeVisible();
  enter(input(), "0000-0002-1825-0097");
  await waitFor(() => expect(onChange).toHaveBeenCalled());
  expect(onChange.mock.lastCall![0]).toMatchObject({
    mode: "orcid",
    orcidId: "0000-0002-1825-0097",
    displayName: "Ada",
  });
});
