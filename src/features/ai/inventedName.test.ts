import { expect, it } from "vitest";
import { inventName } from "./inventedName";

it("invents a name and a family name, another one each time", () => {
  const names = Array.from({ length: 500 }, inventName);
  for (const { firstName, lastName } of names) {
    expect(firstName).toMatch(/^[A-Z][a-z]{5,8}$/);
    expect(lastName).toMatch(/^[A-Z][a-z]{5,8}$/);
  }
  const different = new Set(
    names.map(({ firstName, lastName }) => firstName + lastName),
  );
  expect(different.size).toBe(500);
});
