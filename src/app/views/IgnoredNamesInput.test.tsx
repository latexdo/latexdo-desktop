import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { IgnoredNamesInput } from "./IgnoredNamesInput";

it("keeps a new line while typing and uses only real names", () => {
  let names = ["dist"];
  function Host() {
    const [value, setValue] = useState(names);
    names = value;
    return <IgnoredNamesInput names={value} onChange={setValue} />;
  }
  render(<Host />);
  const box = screen.getByLabelText<HTMLTextAreaElement>("Ignored project tree names");
  fireEvent.change(box, { target: { value: "dist\n" } });
  expect(box.value).toBe("dist\n");
  fireEvent.change(box, { target: { value: "dist\nmy notes\n" } });
  expect(names).toEqual(["dist", "my notes"]);
  fireEvent.blur(box);
  expect(box.value).toBe("dist\nmy notes");
});
