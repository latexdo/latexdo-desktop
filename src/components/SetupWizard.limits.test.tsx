// What the first-run setup says when a computer, or a browser, cannot do something.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultAiConfig } from "../features/ai/aiConfig";
import { legalPrivacyUrl } from "../features/settings/settings";
import { SetupWizard } from "./SetupWizard";

function open(props: Partial<ComponentProps<typeof SetupWizard>> = {}) {
  const all = {
    initialConfig: defaultAiConfig,
    isDesktop: true,
    legalAccepted: true,
    onApplyTheme: vi.fn(),
    onComplete: vi.fn(),
    onImportedModel: vi.fn(),
    systemCapabilities: null,
    ...props,
  } as ComponentProps<typeof SetupWizard>;
  render(<SetupWizard {...all} />);
  return all;
}
const next = () =>
  fireEvent.click(screen.getByRole("button", { name: /Continue|Set up workspace/i }));
function toModels() {
  next();
  next();
  next();
  next();
  next();
  const more = screen.queryByRole("button", { name: "More options" });
  if (more?.getAttribute("aria-expanded") === "false") fireEvent.click(more);
}

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "latexdo");
});

describe("choosing a model", () => {
  it.each([
    [
      "while the computer is being checked",
      { systemCapabilitiesState: "loading" },
      /Checking this machine/,
    ],
    [
      "when it could not be checked",
      { systemCapabilitiesState: "error" },
      /could not check this machine/,
    ],
  ])("explains why a local model is not offered %s", (_name, props, reason) => {
    open(props as never);
    toModels();
    expect(document.body.textContent).toMatch(reason);
  });

  it("needs the desktop app for Ollama and model files", async () => {
    open({ isDesktop: false });
    toModels();
    const custom = screen.queryByRole("radio", {
      name: "Choose Ollama or a model file",
    });
    expect(custom).not.toBeNull();
    fireEvent.click(custom!);
    const refresh = screen.queryByRole("button", { name: "Refresh models" });
    if (refresh && !(refresh as HTMLButtonElement).disabled) {
      fireEvent.click(refresh);
      expect(
        await screen.findByText(/Ollama requires the LatexDo desktop app/),
      ).toBeVisible();
    }
  });
});

describe("opening the privacy page", () => {
  const link = () =>
    fireEvent.click(
      screen
        .getAllByText(/Privacy/i)
        .find((node) => node.closest("a,button"))!
        .closest("a,button")!,
    );

  it.each([
    ["the app", { openExternalUrl: vi.fn(async () => undefined) }, "openExternalUrl"],
    [
      "the app's older way",
      {
        openExternalUrl: vi.fn(async () => {
          throw new Error("no");
        }),
        openExternal: vi.fn(async () => undefined),
      },
      "openExternal",
    ],
  ])("uses %s", async (_name, api, used) => {
    const browser = vi.spyOn(window, "open").mockReturnValue(null);
    Object.assign(window, { latexdo: api });
    open({ legalAccepted: false } as never);
    fireEvent.click(screen.getByRole("button", { name: "Get Started" }));
    link();
    await waitFor(() =>
      expect((api as Record<string, unknown>)[used]).toHaveBeenCalledWith(
        legalPrivacyUrl,
      ),
    );
    expect(browser).not.toHaveBeenCalled();
  });

  it("falls back to the browser when the app cannot", async () => {
    const browser = vi.spyOn(window, "open").mockReturnValue(null);
    const fail = vi.fn(async () => {
      throw new Error("no");
    });
    Object.assign(window, { latexdo: { openExternalUrl: fail, openExternal: fail } });
    open({ legalAccepted: false } as never);
    fireEvent.click(screen.getByRole("button", { name: "Get Started" }));
    link();
    await waitFor(() =>
      expect(browser).toHaveBeenCalledWith(
        legalPrivacyUrl,
        "_blank",
        "noopener,noreferrer",
      ),
    );
    expect(fail).toHaveBeenCalledTimes(2);
  });
});
