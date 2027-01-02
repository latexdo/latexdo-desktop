import { expect, it } from "vitest";
import { withoutTags } from "./withoutTags";

it('takes the markup out of a title, and leaves a lone "<"', () => {
  expect(withoutTags("Splitting H<sub>2</sub>O")).toBe("Splitting H2O");
  expect(withoutTags("A <script>title")).toBe("A title");
  expect(withoutTags("Effects at p < 0.05")).toBe("Effects at p < 0.05");
});
