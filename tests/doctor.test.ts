import { mkdtempSync, writeFileSync, chmodSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { expandHome } from "../src/server/config.ts";
import { doctor, format } from "../src/server/doctor.ts";

const raw = () => JSON.parse(readFileSync("xenon.config.example.json", "utf8"));
const owner = raw().owner.planeUserId;

/** Stub binary printing canned output for any args. */
function bin(name: string, out: string) {
  const p = join(mkdtempSync(join(tmpdir(), "doc-")), name);
  writeFileSync(p, `#!/bin/sh\necho '${out}'\n`); chmodSync(p, 0o755);
  return p;
}

describe("xenon doctor (AC27)", () => {
  it("reports FAIL with hints against empty stubs", async () => {
    const cs = await doctor(raw(), { PATH: process.env.PATH, PLANE_BIN: "/nonexistent/plane", CLAUDE_BIN: "/nonexistent/claude", ANTHROPIC_API_KEY: "x" } as any,
      (async () => { throw new Error("down"); }) as any);
    const txt = format(cs);
    expect(txt).toMatch(/FAIL claude CLI: install Claude Code/);
    expect(txt).toMatch(/FAIL ANTHROPIC_API_KEY absent: unset/);
    expect(txt).toMatch(/FAIL plane CLI: install plane-cli/);
    expect(txt).toMatch(/FAIL gitea klip-frontend: set GITEA_TOKEN/);
    expect(txt).toMatch(/OK   config valid/);
  });
  it("reports OK for passing stubs and fails on a bad config naming the key", async () => {
    const env = { PATH: process.env.PATH, PLANE_BIN: bin("plane", JSON.stringify({ id: owner, labels: [] })), CLAUDE_BIN: bin("claude", "1.0"), CLAUDE_CODE_OAUTH_TOKEN: "t", GITEA_TOKEN: "g" } as any;
    const cs = await doctor(raw(), env, (async () => ({ ok: true })) as any);
    const by = Object.fromEntries(cs.map((c) => [c.name, c.ok]));
    expect(by["claude CLI"] && by["claude auth"] && by["plane CLI"] && by["plane auth is owner"] && by["gitea klip-frontend"] && by["lavish reachable"]).toBe(true);
    expect(by["ANTHROPIC_API_KEY absent"]).toBe(true);
    expect(by["plane labels"]).toBe(false);
    const bad = await doctor({ ...raw(), port: "x" }, env);
    expect(format(bad)).toMatch(/FAIL config valid: config: "port" must be a number/);
  });
  it("worktree root trusted: fails when untrusted, passes for the root or a parent", async () => {
    const wtRoot = expandHome(raw().worktreeRoot), trust = (projects: object) => {
      const p = join(mkdtempSync(join(tmpdir(), "cc-")), ".claude.json");
      writeFileSync(p, JSON.stringify({ projects })); return p;
    };
    const check = async (CLAUDE_CONFIG: string) => (await doctor(raw(), { PATH: process.env.PATH, CLAUDE_CONFIG } as any, (async () => { throw new Error("down"); }) as any))
      .find((c) => c.name === "worktree root trusted")!;
    expect(await check(trust({ [wtRoot]: { hasTrustDialogAccepted: false } }))).toMatchObject({ ok: false, hint: expect.stringContaining("accept the trust prompt") });
    expect(await check("/nonexistent/.claude.json")).toMatchObject({ ok: false });
    expect(await check(trust({ [wtRoot]: { hasTrustDialogAccepted: true } }))).toMatchObject({ ok: true });
    expect(await check(trust({ [dirname(wtRoot)]: { hasTrustDialogAccepted: true } }))).toMatchObject({ ok: true });
  });
});
