import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { fallbackExtensionCatalog, type LatexDoExtensionManifest } from "../extensions";
import { ExtensionDetailPanel, ExtensionsSidebar } from "./ExtensionsSidebar";

const extensions = fallbackExtensionCatalog.extensions;

it("searches, filters by category and folds a section", () => {
  const onQueryChange = vi.fn();
  const onCategoryFilterChange = vi.fn();
  render(
    <ExtensionsSidebar
      catalog={fallbackExtensionCatalog}
      catalogLoading={false}
      catalogError=""
      query=""
      onQueryChange={onQueryChange}
      categoryFilter="all"
      onCategoryFilterChange={onCategoryFilterChange}
      installedExtensionIdSet={new Set([extensions[0].id])}
      filteredExtensions={extensions}
      onInstallExtension={vi.fn()}
      onOpenExtension={vi.fn()}
      onShowDetails={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText("Search extensions"), {
    target: { value: "plot" },
  });
  expect(onQueryChange).toHaveBeenCalledWith("plot");
  const filter = screen.getByLabelText("Filter extensions by category");
  const category = within(filter).getAllByRole<HTMLOptionElement>("option")[1].value;
  fireEvent.change(filter, { target: { value: category } });
  expect(onCategoryFilterChange).toHaveBeenCalledWith(category);

  const section = screen.getAllByRole("region")[0];
  const [header] = within(section).getAllByRole("button");
  const shown = within(section).getAllByRole("button").length;
  fireEvent.click(header);
  expect(header).toHaveAttribute("aria-expanded", "false");
  expect(within(section).getAllByRole("button")).toHaveLength(1);
  fireEvent.click(header);
  expect(within(section).getAllByRole("button")).toHaveLength(shown);
});

it("shows what an extension brings and opens its repository", () => {
  const onOpenExternal = vi.fn();
  const extension = {
    ...extensions[0],
    homepage: "not an address",
    repository: "https://github.com/latexdo/plots",
    screenshots: [{ url: "https://latexdo.org/shot.png", alt: "A plot" }],
    contributes: {
      ...extensions[0].contributes,
      templates: [
        { id: "t1", name: "Bar chart", summary: "Bars", mainTex: "\\section{Results}" },
      ],
      featureFlags: { tableGeneratorEnabled: true, smartPlotsEnabled: true },
    },
  } as unknown as LatexDoExtensionManifest;
  const props = {
    extension,
    onInstallExtension: vi.fn(),
    onUninstallExtension: vi.fn(),
    onOpenExternal,
  };
  const { rerender } = render(
    <ExtensionDetailPanel
      {...(props as never as Parameters<typeof ExtensionDetailPanel>[0])}
      installed={false}
    />,
  );
  expect(document.body).toHaveTextContent("Bar chart");
  expect(document.body).toHaveTextContent("The Table Generator tool");
  expect(document.body).toHaveTextContent("Smart Plots");
  fireEvent.click(screen.getByRole("button", { name: /^Repository/ }));
  expect(onOpenExternal).toHaveBeenCalledWith("https://github.com/latexdo/plots");
  fireEvent.click(screen.getByRole("button", { name: "Install" }));
  expect(props.onInstallExtension).toHaveBeenCalledWith(extension);
  rerender(
    <ExtensionDetailPanel
      {...(props as never as Parameters<typeof ExtensionDetailPanel>[0])}
      installed
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Uninstall" }));
  expect(props.onUninstallExtension).toHaveBeenCalledWith(extension);
});
