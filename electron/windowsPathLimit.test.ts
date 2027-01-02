// @vitest-environment node
import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain JavaScript shared with the Windows CI tests
import { assertInstallerPathsFit } from "../scripts/windows-path-limit.mjs";

// Longest file in the released Windows build 200.
const files = ["LatexDo.exe", "x".repeat(177)];
const temp = "C:\\Users\\runneradmin\\AppData\\Local\\Temp";

describe("Windows installer path limit", () => {
  it("accepts the folders used by the update tests and a normal installation", () => {
    for (const [install, tempFolder] of [
      [`${temp}\\ldu-WBSDbm\\Installed LatexDo é [test]`, temp],
      [
        "C:\\Users\\runneradmin\\AppData\\Local\\Programs\\latexdo",
        `${temp}\\lds-pyQIlH\\t`,
      ],
    ]) {
      expect(() => assertInstallerPathsFit(files, install, tempFolder)).not.toThrow();
    }
  });

  it("rejects the deep folders that made the old uninstaller fail", () => {
    expect(() =>
      assertInstallerPathsFit(
        files,
        `${temp}\\latexdo-update-test-WBSDbm\\Installed LatexDo é [test]`,
        temp,
      ),
    ).toThrow("install folder is too deep");
    expect(() =>
      assertInstallerPathsFit(
        files,
        "C:\\LatexDo",
        `${temp}\\latexdo-self-update-pyQIlH\\temp`,
      ),
    ).toThrow("TEMP folder is too deep");
  });
});
