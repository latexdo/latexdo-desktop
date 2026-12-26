import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { forgetEnvironment, getEnvironment } from "./environment";
import { EnvironmentSwitch } from "./EnvironmentSwitch";

beforeEach(() => {
  localStorage.clear();
  forgetEnvironment();
});

it("switches between the three and remembers the place", () => {
  window.latexdo = { runtime: "desktop" } as never;
  render(<EnvironmentSwitch />);
  expect(screen.getAllByRole("button")).toHaveLength(3);
  expect(screen.getByRole("button", { name: "Write" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  forgetEnvironment();
  expect(getEnvironment()).toBe("review");
});

it("has no library in a browser", () => {
  localStorage.setItem("latexdo.environment", "library");
  window.latexdo = { runtime: "browser" } as never;
  render(<EnvironmentSwitch />);
  expect(screen.queryByRole("button", { name: "Library" })).toBeNull();
  expect(getEnvironment()).toBe("write");
});
