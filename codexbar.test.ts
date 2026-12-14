import { expect, test } from "bun:test";
import { cursorCommand } from "./scripts/codexbar";
import { dirname } from "node:path";

test("Windows prefers an installed CLI, falls back to WSL without shell commands", () => {
  const binary = import.meta.path;
  expect(cursorCommand("win32", binary, "codexbar.exe", "missing")).toEqual(["codexbar.exe"]);
  expect(cursorCommand("win32", binary, null, process.execPath))
    .toEqual([process.execPath, "--cd", dirname(binary), "--exec", "./CodexBarCLI"]);
  expect(cursorCommand("win32", binary, null, "missing")).toBeNull();
  expect(cursorCommand("win32", "missing", null, process.execPath)).toBeNull();
});
