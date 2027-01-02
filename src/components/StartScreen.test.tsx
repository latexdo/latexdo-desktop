import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FileUp } from "lucide-react";
import { afterEach, expect, it, vi } from "vitest";
import { PrivateNote } from "./PrivateNote";
import { StartScreen } from "./StartScreen";

afterEach(cleanup);

it("names each way to begin, and says in a few words what it is", () => {
  const onClick = vi.fn();
  render(
    <StartScreen
      picture={null}
      title="Review a paper"
      ways={[{ icon: FileUp, title: "Choose PDF", hint: "Or drop it here", onClick }]}
    >
      <PrivateNote />
    </StartScreen>,
  );
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Review a paper");
  const way = screen.getByRole("button", { name: "Choose PDF" });
  expect(way).toHaveAttribute("aria-description", "Or drop it here");
  fireEvent.click(way);
  expect(onClick).toHaveBeenCalledOnce();
  // The lock says what it means to those who cannot see it pop out too.
  expect(screen.getByRole("button", { name: "Private" })).toHaveAccessibleDescription(
    "Kept on this computer",
  );
});
