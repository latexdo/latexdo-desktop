/* eslint-disable @typescript-eslint/no-explicit-any */
// Which page listening starts on, how it follows along, and what the bar says.
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultReadAloudSettings } from "../features/readAloud/readAloudSettings";
import { ReadAloudBar, usePdfReadAloud } from "./ReadAloudBar";

const hooks = vi.hoisted(() => ({
  controller: null as any,
  settings: null as any,
  options: null as any,
}));
vi.mock("../features/readAloud/useReadAloud", () => ({
  engineUnavailable: () => "",
  useReadAloud: (options: any) => {
    hooks.options = options;
    return hooks.controller;
  },
  useReadAloudSettings: () => [hooks.settings, vi.fn()],
  useSpeechVoices: () => [],
}));

const sentence = (text: string, page = 2) => ({
  text,
  spoken: text,
  page,
  kind: "text",
  paragraphStart: false,
  rects: [{ page, x: 0.1, y: 0.8, width: 0.5, height: 0.05 }],
});
const box = (top: number, height: number) =>
  ({ top, bottom: top + height, height, left: 0, width: 600 }) as DOMRect;

/** A viewer 400 high that shows three pages of 800, scrolled down by `scroll`. */
function viewer(scroll: number) {
  const surface = document.createElement("div");
  Object.defineProperty(surface, "clientHeight", { value: 400 });
  surface.getBoundingClientRect = () => box(0, 400);
  surface.scrollTo = vi.fn() as any;
  surface.scrollTop = scroll;
  for (let page = 1; page <= 3; page += 1) {
    const element = document.createElement("div");
    element.className = "pdf-page";
    element.dataset.pageNumber = String(page);
    element.getBoundingClientRect = () => box((page - 1) * 800 - scroll, 800);
    surface.append(element);
  }
  return surface;
}
const listen = (surface: HTMLElement) =>
  renderHook(() =>
    usePdfReadAloud({
      pdfData: new Uint8Array([1]),
      surfaceRef: { current: surface },
      rotation: 0,
      open: true,
    }),
  );

beforeEach(() => {
  hooks.settings = { ...defaultReadAloudSettings };
  hooks.controller = {
    status: "playing",
    sentences: [sentence("One.")],
    index: 0,
    current: sentence("One."),
    error: "",
    play: vi.fn(async () => undefined),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    skip: vi.fn(),
    skipSection: vi.fn(),
    preview: vi.fn(),
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("following along", () => {
  it.each([
    [0, 1],
    [750, 2],
    [1700, 3],
    [9999, 1],
  ])("starts on the page in view when scrolled to %s", (scroll, page) => {
    listen(viewer(scroll));
    expect(hooks.options.currentPage()).toBe(page);
  });

  it("scrolls to the sentence being read, and marks it", () => {
    const surface = viewer(0);
    const { result } = listen(surface);
    // Page 2 starts at 800; the sentence is at 80% of it, a third down the view.
    const [{ top, behavior }] = vi.mocked(surface.scrollTo).mock.lastCall as any;
    expect(top).toBeCloseTo(800 + 640 - 120);
    expect(behavior).toBe("smooth");
    expect(result.current.overlays).toEqual([
      expect.objectContaining({ pageNumber: 2, className: "pdf-read-aloud-highlight" }),
    ]);
  });

  it("stays where the sentence is visible already", () => {
    const surface = viewer(1300);
    listen(surface);
    expect(surface.scrollTo).not.toHaveBeenCalled();
  });

  it("does not pull the page back just after the reader scrolled", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const surface = viewer(0);
    const { rerender } = listen(surface);
    vi.mocked(surface.scrollTo).mockClear();
    act(() => void surface.dispatchEvent(new Event("wheel")));
    const read = (text: string) => {
      hooks.controller = { ...hooks.controller, current: sentence(text) };
      rerender();
    };
    read("Two.");
    expect(surface.scrollTo).not.toHaveBeenCalled();
    vi.setSystemTime(1_005_000);
    read("Three.");
    expect(surface.scrollTo).toHaveBeenCalled();
  });

  it("neither scrolls nor marks when following is off", () => {
    hooks.settings.followAlong = false;
    const surface = viewer(0);
    expect(listen(surface).result.current.overlays).toEqual([]);
    expect(surface.scrollTo).not.toHaveBeenCalled();
  });
});

describe("what the bar says", () => {
  const bar = (change: {
    words?: number;
    settings?: any;
    cloud?: any;
    status?: string;
  }) =>
    render(
      <ReadAloudBar
        onClose={vi.fn()}
        readAloud={
          {
            controller: {
              ...hooks.controller,
              status: change.status ?? "playing",
              sentences: change.words
                ? [sentence(Array(change.words).fill("word").join(" "))]
                : [],
              current: change.words ? sentence("word") : null,
            },
            settings: { ...hooks.settings, rate: 1, ...change.settings },
            setSettings: vi.fn(),
            voices: [],
            overlays: [],
            cloud: {
              keys: { openai: true, elevenlabs: true },
              elevenLabsVoices: [],
              elevenLabsVoicesState: "ready",
              elevenLabsVoicesError: "",
              ...change.cloud,
            },
          } as any
        }
      />,
    );

  it.each([
    [20, "under a minute left"],
    [1650, "10 min left"],
    [165 * 125, "2 h 5 min left"],
  ])("tells how long %s words take", (words, label) => {
    bar({ words });
    expect(screen.getByText(new RegExp(label))).toBeInTheDocument();
  });

  it("names the online voice that is used", () => {
    const first = bar({
      settings: { engine: "elevenlabs", elevenLabsVoice: "v1" },
      cloud: { elevenLabsVoices: [{ id: "v1", name: "Reader", description: "" }] },
    });
    expect(screen.getByText("Reader · ElevenLabs")).toBeInTheDocument();
    first.unmount();
    bar({ settings: { engine: "openai", openaiVoice: "sage" } });
    expect(screen.getByText(/Sage · OpenAI/i)).toBeInTheDocument();
  });
});
