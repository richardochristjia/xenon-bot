import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { insideRoot, pathGuard } from "../src/server/ask.ts";
import { withRepoLock } from "../src/server/worktree.ts";

describe("pathGuard", () => {
  const base = mkdtempSync(join(tmpdir(), "ask-"));
  const root = join(base, "wt"), out = join(base, "outside.txt");
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(out, "x");
  writeFileSync(join(root, "src/a.ts"), "x");
  symlinkSync(out, join(root, "link"));
  const denied = async (tool_name: string, tool_input: object) =>
    !!(await pathGuard(root)({ tool_name, tool_input })).hookSpecificOutput;

  it("denies outside, .., symlink, and absolute or .. patterns", async () => {
    expect(await denied("Read", { file_path: out })).toBe(true);
    expect(await denied("Read", { file_path: "../outside.txt" })).toBe(true);
    expect(await denied("Read", { file_path: join(root, "link") })).toBe(true);
    expect(await denied("Glob", { pattern: "/etc/*" })).toBe(true);
    expect(await denied("Glob", { pattern: "../*" })).toBe(true);
    expect(await denied("Grep", { pattern: "x", glob: "../**" })).toBe(true);
  });
  it("allows inside, missing inside, and no path", async () => {
    expect(await denied("Read", { file_path: join(root, "src/a.ts") })).toBe(false);
    expect(insideRoot(root, "src/new/file.ts")).toBe(true);
    expect(await denied("Glob", { pattern: "**/*.ts" })).toBe(false);
    expect(await denied("Grep", { pattern: "x" })).toBe(false);
  });
});

describe("withRepoLock", () => {
  it("serializes per repo and survives a failure", async () => {
    const log: string[] = [];
    const slow = withRepoLock("r", async () => { log.push("a1"); await new Promise((r) => setTimeout(r, 30)); log.push("a2"); throw new Error("x"); });
    const next = withRepoLock("r", async () => { log.push("b"); });
    await expect(slow).rejects.toThrow();
    await next;
    expect(log).toEqual(["a1", "a2", "b"]);
  });
});
