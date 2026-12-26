import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ResearcherProfile } from "../features/ai/researcherProfile";

const profileMock = vi.hoisted(() => ({
  generateScholarToken: vi.fn(() => "sch-solar-orchid-123"),
  tokenCodename: vi.fn((token: string) => token.split("-").slice(1, 3).join("-")),
}));

const orcidMock = vi.hoisted(() => ({
  fetchOrcidProfile: vi.fn(),
  isValidOrcid: vi.fn((value: string) => value.includes("0000-0002-1825-0097")),
}));

vi.mock("../features/ai/researcherProfile", async () => {
  const actual = await vi.importActual<
    typeof import("../features/ai/researcherProfile")
  >("../features/ai/researcherProfile");
  return {
    ...actual,
    generateScholarToken: profileMock.generateScholarToken,
    tokenCodename: profileMock.tokenCodename,
  };
});

vi.mock("../features/ai/orcid", () => ({
  fetchOrcidProfile: orcidMock.fetchOrcidProfile,
  isValidOrcid: orcidMock.isValidOrcid,
}));

import { ProfileDialog } from "./ProfileDialog";

function profile(overrides: Partial<ResearcherProfile> = {}): ResearcherProfile {
  return {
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
    ...overrides,
  };
}

describe("ProfileDialog", () => {
  beforeEach(() => {
    profileMock.generateScholarToken.mockClear();
    profileMock.tokenCodename.mockClear();
    orcidMock.fetchOrcidProfile.mockReset();
    orcidMock.isValidOrcid.mockClear();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  it("edits the name, title, AI toggle and anonymous ID", async () => {
    const onChange = vi.fn();
    const onClose = vi.fn();
    render(<ProfileDialog profile={profile()} onChange={onChange} onClose={onClose} />);

    expect(screen.getByText("lunar-beacon")).toBeVisible();
    expect(screen.queryByPlaceholderText("Lab, university, or company")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Copy anonymous ID" }));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        "sch-lunar-beacon-abc",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "New anonymous ID" }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ token: "sch-solar-orchid-123" }),
    );

    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Ada" } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ displayName: "Ada" }),
    );

    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Dr" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Dr" }));

    fireEvent.click(screen.getByRole("switch", { name: "Tell the AI who I am" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ includeInContext: false }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("explains why to tell the AI, and Escape closes only that", () => {
    const onClose = vi.fn();
    const onChange = vi.fn();
    render(<ProfileDialog profile={profile()} onChange={onChange} onClose={onClose} />);
    const why = screen.getByRole("button", { name: "Why tell the AI who I am?" });
    fireEvent.click(why);
    expect(screen.getByRole("note")).toHaveTextContent("Answers made for you");
    expect(screen.getByRole("note")).toHaveTextContent("Link your ORCID iD");
    fireEvent.keyDown(why, { key: "Escape" });
    expect(screen.queryByRole("note")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(why);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("note")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(why, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes when Escape is pressed from a field", () => {
    const onClose = vi.fn();
    render(<ProfileDialog profile={profile()} onChange={vi.fn()} onClose={onClose} />);

    fireEvent.keyDown(screen.getByLabelText("Your name"), { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("imports the public ORCID name and publications without claiming authentication", async () => {
    orcidMock.fetchOrcidProfile.mockResolvedValue({
      name: "Ada Lovelace",
      papers: [{ title: "Notes on the Analytical Engine", year: "1843" }],
    });
    const onChange = vi.fn();
    const onOpenExternal = vi.fn();
    render(
      <ProfileDialog
        profile={profile()}
        onChange={onChange}
        onClose={vi.fn()}
        onOpenExternal={onOpenExternal}
      />,
    );

    expect(screen.queryByLabelText("ORCID iD")).toBeNull();
    expect(screen.getByText(/This does not sign you in/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Import ORCID record" }));
    fireEvent.click(screen.getByRole("button", { name: "Get an iD" }));
    expect(onOpenExternal).toHaveBeenCalledWith("https://orcid.org/register");

    fireEvent.click(screen.getByRole("button", { name: "Import record" }));
    expect(
      screen.getByText("Enter a valid ORCID iD, e.g. 0000-0002-1825-0097."),
    ).toBeVisible();

    fireEvent.change(screen.getByLabelText("ORCID iD"), {
      target: { value: "https://orcid.org/0000-0002-1825-0097" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import record" }));

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: "orcid",
          orcidId: "0000-0002-1825-0097",
          displayName: "Ada Lovelace",
          papers: [{ title: "Notes on the Analytical Engine", year: "1843" }],
        }),
      );
    });
  });

  it("shows linked papers, refreshes and unlinks ORCID", async () => {
    orcidMock.fetchOrcidProfile.mockResolvedValue({
      name: "",
      papers: [{ title: "Refreshed paper", year: "2026" }],
    });
    const papers = Array.from({ length: 13 }, (_, i) => ({
      title: `Paper ${i + 1}`,
      year: "2026",
    }));
    const onChange = vi.fn();
    render(
      <ProfileDialog
        profile={profile({ mode: "orcid", orcidId: "0000-0002-1825-0097", papers })}
        onChange={onChange}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText("ORCID 0000-0002-1825-0097 · 13 papers")).toBeVisible();
    expect(screen.getByText(/Show my 13 papers/)).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: /Refresh/i }));
    await waitFor(() => {
      expect(orcidMock.fetchOrcidProfile).toHaveBeenCalledWith("0000-0002-1825-0097");
    });

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: "anonymous", orcidId: "", papers: [] }),
    );
  });

  it("imports an Overleaf project from its Git link and remembers it", async () => {
    const onImportOverleafProject = vi.fn().mockResolvedValue(undefined);
    const onChange = vi.fn();
    render(
      <ProfileDialog
        profile={profile()}
        onChange={onChange}
        onClose={vi.fn()}
        onImportOverleafProject={onImportOverleafProject}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Import from Overleaf" }));
    fireEvent.change(screen.getByLabelText("Overleaf Git link"), {
      target: { value: "https://git.overleaf.com/abc123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));

    await waitFor(() => {
      expect(onImportOverleafProject).toHaveBeenCalledWith(
        "https://git.overleaf.com/abc123",
      );
    });
    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({
          externalProviders: [
            expect.objectContaining({
              provider: "overleaf",
              username: "abc123",
              projectFetchUrl: "https://git.overleaf.com/abc123",
            }),
          ],
        }),
      );
    });
    expect(screen.getByText("Project imported and opened.")).toBeVisible();
  });

  it("fetches a remembered Overleaf project again", async () => {
    const onImportOverleafProject = vi.fn().mockResolvedValue(undefined);
    render(
      <ProfileDialog
        profile={profile({
          externalProviders: [
            {
              provider: "overleaf",
              username: "omarabedelkader",
              displayName: "Abedelkader",
              title: "Dr",
              confirmed: true,
              connectedAt: 1,
              updatedAt: 1,
              projectFetchUrl: "https://git.overleaf.com/project",
            },
          ],
        })}
        onChange={vi.fn()}
        onClose={vi.fn()}
        onImportOverleafProject={onImportOverleafProject}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /fetch again/i }));
    await waitFor(() => {
      expect(onImportOverleafProject).toHaveBeenCalledWith(
        "https://git.overleaf.com/project",
      );
    });
  });

  it("greets the person by name and title", () => {
    const show = (value: Partial<ResearcherProfile>) => (
      <ProfileDialog profile={profile(value)} onChange={vi.fn()} onClose={vi.fn()} />
    );
    const { rerender, container } = render(show({}));
    const avatar = () => container.querySelector(".account-avatar")!;
    expect(screen.getByRole("heading", { name: "Your account" })).toBeVisible();
    expect(avatar().querySelector("svg")).not.toBeNull();
    // Nowhere to open a library: a browser has none.
    expect(screen.queryByRole("region", { name: "Library" })).toBeNull();
    rerender(show({ displayName: " Ada  Lovelace Byron ", title: "Dr" }));
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "Dr Ada Lovelace Byron",
    );
    expect(avatar()).toHaveTextContent("AL");
  });

  it("finds the person's papers from their name, or better, their ORCID iD", async () => {
    window.latexdo = {
      library: {
        snapshot: async () => ({ libraries: [], items: [], collections: [] }),
        onChanged: () => () => undefined,
      },
    } as unknown as typeof window.latexdo;
    const onFindPapers = vi.fn();
    const show = (value: ResearcherProfile) => (
      <ProfileDialog
        profile={value}
        onChange={vi.fn()}
        onClose={vi.fn()}
        onFindPapers={onFindPapers}
        onOpenLibrary={vi.fn()}
      />
    );
    const { rerender } = render(show(profile()));
    await act(async () => undefined);
    const find = () => screen.getByRole("button", { name: "Find my papers" });
    expect(find()).toBeDisabled();
    rerender(show(profile({ displayName: " Ada Doe " })));
    fireEvent.click(find());
    expect(onFindPapers).toHaveBeenLastCalledWith("Ada Doe");
    rerender(show(profile({ displayName: "Ada", orcidId: "0000-0002-1825-0097" })));
    fireEvent.click(find());
    expect(onFindPapers).toHaveBeenLastCalledWith("0000-0002-1825-0097");
  });

  it("changes the account's look with the gender and an own picture", async () => {
    const drawImage = vi.fn();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 600, height: 400, close: vi.fn() })),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillRect: vi.fn(),
      drawImage,
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/jpeg;base64,AAAA",
    );
    const onChange = vi.fn();
    const props = { onChange, onClose: vi.fn() };
    const { rerender } = render(<ProfileDialog profile={profile()} {...props} />);
    const look = () =>
      document.querySelector<HTMLElement>(".account-avatar")!.dataset.look;
    expect(look()).toBe("plain");
    fireEvent.change(screen.getByLabelText("Gender"), { target: { value: "female" } });
    const chosen = onChange.mock.lastCall![0] as ResearcherProfile;
    rerender(<ProfileDialog profile={chosen} {...props} />);
    expect(look()).toBe("female");

    const file = new File(["x"], "me.png", { type: "image/png" });
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Choose a profile picture"), {
        target: { files: [file] },
      });
    });
    // The middle square of the picture.
    expect(drawImage.mock.lastCall!.slice(1, 5)).toEqual([100, 0, 400, 400]);
    const pictured = onChange.mock.lastCall![0] as ResearcherProfile;
    rerender(<ProfileDialog profile={pictured} {...props} />);
    expect(look()).toBe("picture");
    fireEvent.click(screen.getByRole("button", { name: "Remove picture" }));
    expect((onChange.mock.lastCall![0] as ResearcherProfile).picture).toBeUndefined();

    vi.mocked(createImageBitmap).mockRejectedValue(new Error("no"));
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Choose a profile picture"), {
        target: { files: [file] },
      });
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/not a picture/);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
});
