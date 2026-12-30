import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useEscape } from "./useEscape";

function Popup({ close, shared }: { close: (() => void) | null; shared?: boolean }) {
  useEscape(close, { shared });
  return <input />;
}
const escape = (target: Element = document.body) =>
  fireEvent.keyDown(target, { key: "Escape" });

it("closes the newest first, wherever the keyboard is", () => {
  const first = vi.fn();
  const second = vi.fn();
  const under = vi.fn();
  window.addEventListener("keydown", under);
  const view = render(<Popup close={first} />);
  view.rerender(
    <>
      <Popup close={first} />
      <Popup close={second} />
    </>,
  );
  escape();
  expect(second).toHaveBeenCalledOnce();
  expect(first).not.toHaveBeenCalled();
  view.rerender(<Popup close={first} />);
  escape(view.container.querySelector("input")!);
  expect(first).toHaveBeenCalledOnce();
  // Nothing behind it saw the key.
  expect(under).not.toHaveBeenCalled();
  view.rerender(<Popup close={null} />);
  escape();
  expect(first).toHaveBeenCalledOnce();
  expect(under).toHaveBeenCalledOnce();
  window.removeEventListener("keydown", under);
});

it("lets a tip go last, and leaves the key to the rest", () => {
  const tip = vi.fn();
  const menu = vi.fn();
  const view = render(
    <>
      <Popup close={menu} />
      <Popup close={tip} shared />
    </>,
  );
  escape();
  expect(menu).toHaveBeenCalledOnce();
  expect(tip).not.toHaveBeenCalled();
  view.rerender(
    <>
      <Popup close={null} />
      <Popup close={tip} shared />
    </>,
  );
  // True: nobody kept the key.
  expect(escape()).toBe(true);
  expect(tip).toHaveBeenCalledOnce();
});

it("leaves a dialog of the browser, and writing in Japanese, alone", () => {
  const close = vi.fn();
  render(<Popup close={close} />);
  fireEvent.keyDown(document.body, { key: "Escape", isComposing: true });
  const dialog = document.createElement("dialog");
  dialog.setAttribute("open", "");
  document.body.append(dialog);
  escape();
  dialog.remove();
  expect(close).not.toHaveBeenCalled();
});
