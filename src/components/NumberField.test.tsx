import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { NumberField } from "./NumberField";

function setup(options: { commitOnLeave?: boolean } = {}) {
  const onCommit = vi.fn();
  function Host() {
    const [value, setValue] = useState(8);
    return (
      <NumberField
        aria-label="Pages"
        min={1}
        max={100}
        value={value}
        onCommit={(next) => {
          onCommit(next);
          setValue(next);
        }}
        {...options}
      />
    );
  }
  render(<Host />);
  const field = screen.getByLabelText<HTMLInputElement>("Pages");
  const type = (value: string) =>
    fireEvent.input(field, { target: { value }, inputType: "insertText" });
  return { field, type, onCommit };
}

describe("NumberField", () => {
  it("can be cleared and retyped", () => {
    const { field, type, onCommit } = setup();
    type("");
    expect(field.value).toBe("");
    expect(onCommit).not.toHaveBeenCalled();
    type("1");
    type("12");
    expect(field.value).toBe("12");
    expect(onCommit).toHaveBeenLastCalledWith(12);
  });

  it("puts the old value back when left empty", () => {
    const { field, type, onCommit } = setup();
    type("");
    fireEvent.blur(field);
    expect(field.value).toBe("8");
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("brings a number outside the limits back inside", () => {
    const { field, type, onCommit } = setup();
    type("500");
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.blur(field);
    expect(field.value).toBe("100");
    type("-3");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(field.value).toBe("1");
  });

  it("waits until the field is left when asked, but not for the arrows", () => {
    const { field, type, onCommit } = setup({ commitOnLeave: true });
    type("1");
    type("12");
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.blur(field);
    expect(onCommit.mock.calls).toEqual([[12]]);
    fireEvent.change(field, { target: { value: "13" } });
    expect(onCommit).toHaveBeenLastCalledWith(13);
  });

  it("drops a half-typed number when the value changes elsewhere", () => {
    const onCommit = vi.fn();
    const field = (value: number) => (
      <NumberField
        aria-label="Rows"
        min={1}
        max={100}
        value={value}
        onCommit={onCommit}
        commitOnLeave
      />
    );
    const { rerender } = render(field(3));
    const input = screen.getByLabelText<HTMLInputElement>("Rows");
    fireEvent.input(input, { target: { value: "2" }, inputType: "insertText" });
    onCommit.mockClear();
    rerender(field(7));
    expect(input.value).toBe("7");
    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
  });
});
