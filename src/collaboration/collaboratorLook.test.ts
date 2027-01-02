import { describe, expect, it } from "vitest";
import { collaboratorLook, initials, remoteCursorCss } from "./collaboratorLook";

describe("collaborator look", () => {
  it.each([
    ["Omar Abedelkader", "OA"],
    ["omar", "O"],
    ["Jean-Pierre Marie Dupont", "JP"],
    ["  élodie   martin ", "ÉM"],
    ["", ""],
  ])("shortens %s to %s", (name, short) => {
    expect(initials(name)).toBe(short);
  });

  it("shows a person's initials, in the same color everywhere", () => {
    const look = collaboratorLook("client-ada", "Ada Lovelace");
    expect(look.initials).toBe("AL");
    expect(collaboratorLook("client-ada", "Someone Else").color).toBe(look.color);
    expect(collaboratorLook("client-ada").initials).toBe("G");
    const colors = Array.from(
      { length: 40 },
      (_, i) => collaboratorLook(`client-${i}`).color,
    );
    expect(new Set(colors).size).toBeGreaterThan(4);
  });

  it("labels each remote cursor with the name, safely quoted", () => {
    const css = remoteCursorCss([
      { clientID: 42, name: 'Ada "the" Lovelace', color: "#2f6fdb" },
      { clientID: 7, name: "", color: "red; background:url(x)" },
    ]);
    expect(css).toContain(
      '.yRemoteSelectionHead-42::after { content: "Ada \\"the\\" Lovelace"; background: #2f6fdb; }',
    );
    expect(css).toContain('.yRemoteGlyph-42::before { content: "AT"; }');
    expect(css).toContain(".yRemoteSelection-42 { background-color: #2f6fdb38; }");
    // Unsafe colors fall back to a palette color, and a missing name to "Guest".
    expect(css).toContain('content: "Guest"; background: #2f6fdb;');
    expect(css).not.toContain("url(x)");
  });
});
