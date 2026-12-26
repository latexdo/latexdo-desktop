import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { expect, it, vi } from "vitest";
import { StampLink } from "./StampLink";

const pdf = (url: string, says = "Done in LatexDo") => {
  const getAnnotations = vi.fn(async () => [
    { url, contentsObj: { str: says }, rect: [300, 20, 400, 40] },
  ]);
  return {
    getAnnotations,
    document: {
      getPage: async () => ({
        getAnnotations,
        getViewport: () => ({
          width: 600,
          height: 800,
          convertToViewportRectangle: ([a, b, c, d]: number[]) => [
            a,
            800 - b!,
            c,
            800 - d!,
          ],
        }),
      }),
    } as unknown as PDFDocumentProxy,
  };
};

it("opens the website from the stamp, and does not jump to the LaTeX", async () => {
  const openExternalUrl = vi.fn();
  const jump = vi.fn();
  window.latexdo = { openExternalUrl } as never;
  render(
    <div onClick={jump}>
      <StampLink document={pdf("https://latexdo.org/").document} rotation={0} />
    </div>,
  );
  const link = await screen.findByRole("button", { name: /Done in LatexDo/ });
  expect(link).toHaveStyle({ left: "50%", top: "95%", height: "2.5%" });
  fireEvent.click(link);
  expect(openExternalUrl).toHaveBeenCalledWith("https://latexdo.org");
  expect(jump).not.toHaveBeenCalled();
});

it("is not there for the links of the paper", async () => {
  for (const other of [
    pdf("https://example.org/"),
    pdf("https://latexdo.org/", "Our editor"),
  ]) {
    const { unmount } = render(<StampLink document={other.document} rotation={0} />);
    await waitFor(() => expect(other.getAnnotations).toHaveBeenCalled());
    expect(screen.queryByRole("button")).toBeNull();
    unmount();
  }
});
