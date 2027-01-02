import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FigureToTikzConverter } from "./FigureToTikzConverter";

const drawio = `<mxfile><diagram name="Flow"><mxGraphModel><root>
<mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="Input" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="20" y="20" width="80" height="40" as="geometry"/></mxCell>
</root></mxGraphModel></diagram></mxfile>`;

let writeText: ReturnType<typeof vi.fn>;
const area = () => document.querySelector<HTMLElement>(".tikz-converter-upload")!;
const code = () => document.querySelector(".tikz-converter-code-pre")?.textContent;
const paste = (text: string, items?: unknown[]) =>
  fireEvent.paste(area(), { clipboardData: { getData: () => text, items } });

beforeEach(() => {
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  render(<FigureToTikzConverter onInsertCode={vi.fn()} />);
});

describe("giving the converter a figure", () => {
  it("takes a dropped draw.io file", async () => {
    expect(fireEvent.dragOver(area())).toBe(false);
    const file = new File([drawio], "flow.drawio", { type: "application/xml" });
    fireEvent.drop(area(), { dataTransfer: { files: [file] } });
    await waitFor(() => expect(code()).toContain("tikzpicture"));
    expect(code()).toContain("Input");
  });

  it("refuses files it cannot convert, and a drop without a file", () => {
    fireEvent.drop(area(), { dataTransfer: { files: [] } });
    expect(document.querySelector(".tikz-converter-error")).toBeNull();
    const file = new File(["x"], "notes.txt", { type: "text/plain" });
    fireEvent.drop(area(), { dataTransfer: { files: [file] } });
    expect(screen.getByText("Upload an image or draw.io XML file.")).toBeVisible();
  });

  it("takes a pasted draw.io diagram, and says when it is broken", async () => {
    paste("<mxfile><diagram>%%%</diagram></mxfile>");
    await waitFor(() =>
      expect(document.querySelector(".tikz-converter-error")).not.toBeNull(),
    );
    expect(code()).toBeUndefined();
    paste(drawio);
    await waitFor(() => expect(code()).toContain("Input"));
  });

  it("reads a pasted picture and leaves other text alone", () => {
    const read = vi.spyOn(FileReader.prototype, "readAsDataURL").mockReturnValue();
    paste("just words", undefined);
    paste("just words", [{ type: "text/plain", getAsFile: () => null }]);
    expect(read).not.toHaveBeenCalled();
    const picture = new File(["x"], "plot.png", { type: "image/png" });
    paste("", [{ type: "image/png", getAsFile: () => picture }]);
    expect(read).toHaveBeenCalledWith(picture);
  });

  it("opens the file picker when the area is clicked", () => {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const click = vi.spyOn(input, "click").mockReturnValue();
    fireEvent.click(area());
    expect(click).toHaveBeenCalledOnce();
  });
});

describe("using the TikZ code", () => {
  it("copies it, saves it under the figure's name and starts over", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      paste(drawio);
      await act(async () => {});
      const tikz = code()!;
      expect(tikz).toContain("Input");
      const copy = screen.getByRole("button", { name: /copy/i });
      await act(async () => void fireEvent.click(copy));
      expect(writeText).toHaveBeenCalledWith(tikz);
      expect(copy).toHaveTextContent(/copied/i);
      act(() => vi.advanceTimersByTime(2000));
      expect(copy).not.toHaveTextContent(/copied/i);

      URL.createObjectURL = vi.fn(() => "blob:tikz");
      URL.revokeObjectURL = vi.fn();
      let saved = "";
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(function (this: HTMLAnchorElement) {
          saved = this.download;
        });
      fireEvent.click(screen.getByRole("button", { name: /download|save|\.tex/i }));
      expect(saved).toBe("Clipboard draw.io diagram.tikz.tex");
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:tikz");
      click.mockRestore();

      fireEvent.click(
        document.querySelector(".tikz-converter-preview-actions button")!,
      );
      expect(code()).toBeUndefined();
      expect(area()).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });
});
