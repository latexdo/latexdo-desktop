import { render } from "@testing-library/react";
import { Mic } from "lucide-react";
import { expect, it } from "vitest";
import "./silentIcons";

it("keeps icons from being read out, but for those with a name", () => {
  const { container } = render(
    <>
      <Mic />
      <Mic aria-label="Recording" />
    </>,
  );
  const [plain, named] = container.querySelectorAll("svg");
  expect(plain).toHaveAttribute("aria-hidden", "true");
  expect(named).not.toHaveAttribute("aria-hidden");
});
