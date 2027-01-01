import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { IgnoredNamesInput } from "./IgnoredNamesInput";

it("adds and takes away names, and uses only real ones", () => {
  let names = ["dist"];
  function Host() {
    const [value, setValue] = useState(names);
    names = value;
    return <IgnoredNamesInput names={value} onChange={setValue} />;
  }
  render(<Host />);
  const box = screen.getByLabelText("Hide a name in the project tree");
  const add = (value: string) => {
    fireEvent.change(box, { target: { value } });
    fireEvent.keyDown(box, { key: "Enter" });
  };
  add("my notes, out");
  expect(names).toEqual(["dist", "my notes", "out"]);
  expect(box).toHaveValue("");
  add("a/b");
  add("dist");
  expect(names).toEqual(["dist", "my notes", "out"]);
  // Typed and left: it counts.
  fireEvent.change(box, { target: { value: "old" } });
  fireEvent.blur(box);
  fireEvent.click(screen.getByRole("button", { name: "Show dist again" }));
  expect(names).toEqual(["my notes", "out", "old"]);
});
