import { expect, it } from "vitest";
import { uiLocale } from "./uiLocale";

it("keeps dates in English, in the system's own style when it is English", () => {
  expect(uiLocale("en-US")).toBe("en-US");
  expect(uiLocale("en")).toBe("en");
  expect(uiLocale("fr-FR")).toBe("en-GB");
  expect(uiLocale("")).toBe("en-GB");
  const month = new Date(2026, 11, 22).toLocaleDateString(uiLocale("fr-FR"), {
    day: "numeric",
    month: "short",
  });
  expect(month).toBe("22 Dec");
  expect((3800).toLocaleString(uiLocale("fr-FR"))).toBe("3,800");
});
