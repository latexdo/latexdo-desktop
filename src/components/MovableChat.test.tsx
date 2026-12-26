import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { ChatPlace, MovableChat, useMovableChat } from "./MovableChat";

function Draft() {
  const [text, setText] = useState("");
  return (
    <input
      aria-label="Draft"
      value={text}
      onChange={(event) => setText(event.target.value)}
    />
  );
}
function Window({ inTab }: { inTab: boolean }) {
  const node = useMovableChat();
  return (
    <>
      <aside>{inTab ? null : <ChatPlace node={node} />}</aside>
      <main>{inTab ? <ChatPlace node={node} /> : null}</main>
      <MovableChat node={node}>
        <Draft />
      </MovableChat>
    </>
  );
}

it("moves the running chat between the panel and the tab", () => {
  const { rerender } = render(<Window inTab={false} />);
  const draft = screen.getByLabelText("Draft");
  fireEvent.change(draft, { target: { value: "half a question" } });
  expect(draft.closest("aside")).not.toBeNull();
  rerender(<Window inTab />);
  expect(screen.getByLabelText("Draft")).toBe(draft);
  expect(draft.closest("main")).not.toBeNull();
  rerender(<Window inTab={false} />);
  expect(draft.closest("aside")).not.toBeNull();
  expect(draft).toHaveValue("half a question");
});
