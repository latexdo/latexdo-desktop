// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { watchSession } from "./previousSession.js";

let userDataPath: string;
let crashFilesPath: string;
beforeEach(() => {
  userDataPath = mkdtempSync(path.join(os.tmpdir(), "latexdo-session-"));
  crashFilesPath = path.join(userDataPath, "Crashpad");
});
afterEach(() => rmSync(userDataPath, { recursive: true, force: true }));
const start = () =>
  watchSession({ userDataPath, crashFilesPath, now: () => Date.now() - 5000 });
const crash = () => {
  const file = path.join(crashFilesPath, "completed", "a.dmp");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "memory");
  return file;
};

it("notices a crash once, and deletes its file", () => {
  expect(start().previousCrashed).toBe(false);
  const file = crash();
  expect(start().previousCrashed).toBe(true);
  expect(existsSync(file)).toBe(false);
  expect(start().previousCrashed).toBe(false);
});

it("does not take a forced quit, or a recorded crash, for one", () => {
  start();
  expect(start().previousCrashed).toBe(false);
  const session = start();
  const file = crash();
  session.discardCrashFiles();
  expect(existsSync(file)).toBe(false);
  crash();
  session.end();
  session.end();
  expect(start().previousCrashed).toBe(false);
});

it("survives an unreadable record and an unwritable folder", () => {
  mkdirSync(path.join(userDataPath, "crash-reports"), { recursive: true });
  writeFileSync(path.join(userDataPath, "crash-reports", "session.json"), "{");
  expect(start().previousCrashed).toBe(false);
  const blocked = path.join(userDataPath, "file");
  writeFileSync(blocked, "");
  expect(watchSession({ userDataPath: blocked, crashFilesPath }).previousCrashed).toBe(
    false,
  );
});
