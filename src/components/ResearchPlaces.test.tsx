import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import {
  forgetPlaces,
  placesOff,
  researchPlaces,
  setPlaces,
  withoutPlaces,
} from "../features/ai/researchPlaces";
import { ResearchPlacesButton } from "./ResearchPlaces";

beforeEach(() => {
  localStorage.clear();
  forgetPlaces();
});

it("turns a place off, remembers it, and turns all on again", () => {
  render(<ResearchPlacesButton />);
  fireEvent.click(screen.getByRole("button", { name: "Where to search" }));
  fireEvent.click(screen.getByRole("switch", { name: "arXiv" }));
  forgetPlaces();
  expect([...placesOff()]).toEqual(["arXiv"]);
  expect(screen.getByRole("switch", { name: "arXiv" })).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Where to search, 1 off" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "All on" }));
  expect(placesOff().size).toBe(0);
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("keeps one place for papers", () => {
  const papers = researchPlaces.filter(({ kind }) => kind === "papers");
  setPlaces(
    papers.slice(1).map(({ name }) => name),
    false,
  );
  render(<ResearchPlacesButton />);
  fireEvent.click(screen.getByRole("button", { name: /^Where to search/ }));
  expect(screen.getByRole("switch", { name: "OpenAlex" })).toBeDisabled();
  setPlaces(["OpenAlex"], false);
  expect(placesOff().has("OpenAlex")).toBe(false);
});

it("leaves out what lives in a place, also when another database lists it", () => {
  const skip = new Set(["arXiv"]);
  expect(
    withoutPlaces(
      [
        { doi: "10.48550/arxiv.2401.00001" },
        { venue: "arXiv (Cornell University)" },
        { url: "https://arxiv.org/abs/2401.00001" },
        { doi: "10.1145/1", venue: "ICSE", pdfUrl: "https://arxiv.org/pdf/1" },
      ],
      skip,
    ),
  ).toEqual([{ doi: "10.1145/1", venue: "ICSE", pdfUrl: undefined }]);
});
