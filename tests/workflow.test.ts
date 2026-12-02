import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../src/server/db.ts";
import { readWorkflow } from "../src/server/workflow.ts";

const T = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();
const user = (s: number, content: any, extra: any = {}) => ({ type: "user", timestamp: T(s), message: { content }, ...extra });
const tool = (s: number, name: string, input: any, id = "toolu_x") => ({ type: "assistant", timestamp: T(s), message: { content: [{ type: "tool_use", id, name, input }] } });
const say = (s: number, t: string) => ({ type: "assistant", timestamp: T(s), message: { content: [{ type: "text", text: t }] } });
const jl = (lines: any[]) => lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") + "\n";
const slash = (name: string, args = "") => `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>\n<command-args>${args}</command-args>`;

/** One session row, its transcript dir and worktree; `main` is the main transcript, `agents` maps agent id to [meta, lines]. */
function setup(main: any[], agents: Record<string, [any | null, any[]]> = {}, status = "working") {
  const root = mkdtempSync(join(tmpdir(), "xenon-wf-")), wt = join(root, "wt"), projectsDir = join(root, "projects");
  const sid = randomUUID(), dir = join(projectsDir, "proj");
  mkdirSync(join(dir, sid, "subagents"), { recursive: true });
  mkdirSync(join(wt, ".plans", "demo"), { recursive: true });
  writeFileSync(join(dir, `${sid}.jsonl`), jl(main));
  for (const [id, [meta, lines]] of Object.entries(agents)) {
    writeFileSync(join(dir, sid, "subagents", `agent-${id}.jsonl`), jl(lines));
    if (meta) writeFileSync(join(dir, sid, "subagents", `agent-${id}.meta.json`), JSON.stringify(meta));
  }
  const db = openDb(":memory:");
  db.prepare("INSERT INTO tickets (ref,title,labels,first_seen_at) VALUES ('T-1','t','[]','t')").run();
  db.prepare("INSERT INTO sessions (id,ref,slot,status,hook_token,worktree,started_at) VALUES (?,'T-1',1,?,'tok',?,?)").run(sid, status, wt, T(0));
  return { db, sid, wt, projectsDir, root, read: (now = Date.parse(T(100))) => readWorkflow(db, sid, { projectsDir, now }) };
}
const labels = (w: any) => w.steps.map((x: any) => x.label);

describe("readWorkflow", () => {
  const SECRET = "sk-abcdefghijklmnopqrstuvwxyz123456";
  function full() {
    const s = setup(
      [
        "not json{",
        { type: "attachment", timestamp: T(0), message: { content: [{ type: "tool_use", id: "toolu_run", name: "Agent", input: {} }] } },
        user(1, slash("forge", "build it")),
        tool(2, "Skill", { skill: "forge" }),
        user(3, `1A. ${SECRET} ${"long ".repeat(100)}`),
        user(4, "<agent-message from=x>hi</agent-message>"),
        user(4, "meta text", { isMeta: true }),
        user(4, [{ type: "tool_result", content: "ok" }]),
        tool(5, "AskUserQuestion", { questions: [{ question: "A?" }, { question: "B?" }] }),
        user(6, slash("approve-plan", "demo")),
        tool(7, "Skill", { skill: "approve-plan" }),
        { type: "api-request-blob", message: { content: [{ type: "tool_use", id: "toolu_run", name: "Agent", input: { description: "dup" } }] } },
        tool(8, "Agent", { description: "Ship demo plan", prompt: "Run ship-plan on /x/.plans/demo simple", model: "sonnet" }, "toolu_run"),
      ],
      {
        run: [{ toolUseId: "toolu_run", spawnDepth: 1, pickedEffortModel: "claude-sonnet-5-5", finished: true }, [
          user(8, "Run ship-plan"), tool(9, "Skill", { skill: "ship-plan" }),
          tool(10, "Agent", { description: "Build it", model: "sonnet", prompt: "do the build" }, "toolu_h1"),
          tool(11, "Agent", { description: "Write docs", prompt: "docs" }, "toolu_h2"), say(12, "shipped"),
        ]],
        h1: [{ toolUseId: "toolu_h1", spawnDepth: 2, parentAgentId: "run", finished: true }, [
          user(10, "do the build"), tool(11, "Agent", { description: "deep", prompt: "p" }, "toolu_n1"), say(20, `Built. token=${SECRET}`),
        ]],
        h2: [{ toolUseId: "toolu_h2", spawnDepth: 2, parentAgentId: "run" }, [user(11, "docs"), say(95, "writing\nmore")]],
        n1: [{ toolUseId: "toolu_n1", spawnDepth: 3, parentAgentId: "h1", finished: true }, [user(11, "p"), say(12, "x")]],
      },
    );
    writeFileSync(join(s.wt, ".plans/demo/tier.md"), "TIER: L\nLOOP: phased\n\n## Steps\n1. Build — sonnet\n2. Falsify — sonnet\n3. Docs — sonnet\n4. Review (four angles) — sonnet\n5. Verify — sonnet\n\n## Skipped\n- none\n");
    writeFileSync(join(s.wt, ".plans/demo/run-state.md"), "## Build\nstatus: done\noutcome: built ok\n## Falsify\nstatus: skipped\noutcome: nothing to falsify\n## Report back\nstatus: done\noutcome: x\n");
    return s;
  }

  it("1 maps slash commands and skills without duplicating a Skill after its slash", () => {
    const w = full().read()!;
    expect(labels(w)).toEqual(["Start", "/forge", "Your reply", "Answer 2 questions", "Approve plan", "/approve-plan", "Run ship-plan", "Build", "Falsify", "Write docs", "Review (four angles)", "Verify", "End"]);
    expect(w.steps.filter((x) => x.lane === "session").map((x) => x.label)).toEqual(["/forge", "/approve-plan"]);
    expect(w.handoffs.find((h) => h.state === "approved")).toMatchObject({ from: "you", to: "session", toName: "/approve-plan" });
  });

  it("2 only human text becomes a You gate, and corrupt lines or blob repeats are ignored", () => {
    const w = full().read()!;
    expect(w.steps.filter((x) => x.label === "Your reply")).toHaveLength(1);
    expect(w.steps.filter((x) => x.lane === "runner")).toHaveLength(1);
  });

  it("3 AskUserQuestion is waiting only when last and waiting_on_you", () => {
    const main = [user(1, slash("forge")), tool(2, "AskUserQuestion", { questions: [{ question: "A?" }] })];
    const a = setup(main, {}, "waiting_on_you").read()!;
    expect(a.steps.find((x) => x.label === "Answer 1 question")).toMatchObject({ lane: "you", kind: "gate", status: "waiting" });
    expect(setup(main, {}, "working").read()!.steps.find((x) => x.kind === "gate")!.status).toBe("done");
  });

  it("3b an answered AskUserQuestion is not waiting after a later Stop", () => {
    const main = [user(1, slash("forge")), tool(2, "AskUserQuestion", { questions: [{ question: "A?" }] }, "toolu_ask"),
      user(3, [{ type: "tool_result", tool_use_id: "toolu_ask", content: "A" }]), tool(4, "Edit", { file_path: "x" }, "toolu_e"), say(5, "Here is the plan")];
    const w = setup(main, {}, "waiting_on_you").read()!;
    expect(w.steps.find((x) => x.label === "Answer 1 question")!.status).toBe("done");
    expect(w.handoffs.find((h) => h.toName === "You")!.state).toBe("answered");
  });

  it("4 nests runner, depth-2 helpers, and folds depth 3 into nested", () => {
    const w = full().read()!;
    const by = (l: string) => w.steps.find((x) => x.label === l)!;
    expect(by("Run ship-plan")).toMatchObject({ lane: "runner", model: "claude-sonnet-5-5", status: "active" });
    expect(by("Build")).toMatchObject({ lane: "helpers", status: "done", model: "sonnet", nested: 1, output: "built ok" });
    expect(w.steps.some((x) => x.label === "deep")).toBe(false);
    expect(w.handoffs.filter((h) => h.from === "runner")).toHaveLength(2);
    expect(w.handoffs.find((h) => h.toName === "Run ship-plan")).toMatchObject({ from: "session", to: "runner", what: ".plans/demo" });
  });

  it("5 reads tier and run-state, shows skipped, queues the rest by position", () => {
    const w = full().read()!;
    expect(w).toMatchObject({ tier: "L", loop: "phased", planned: 5, finished: 2 });
    expect(w.steps.find((x) => x.label === "Falsify")).toMatchObject({ status: "skipped", output: "nothing to falsify" });
    expect(w.steps.find((x) => x.label === "Write docs")).toMatchObject({ status: "active", output: "writing" });
    expect(w.steps.filter((x) => x.status === "queued").map((x) => x.label)).toEqual(["Review (four angles)", "Verify", "End"]);
  });

  it("6 missing transcript is gone, and a helper without meta follows the 60 s rule", () => {
    const g = setup([]);
    expect(readWorkflow(g.db, g.sid, { projectsDir: join(g.root, "nope") })).toEqual({ gone: true, live: true, steps: [], handoffs: [] });
    const s = setup([tool(1, "Agent", { description: "Look up", prompt: "find x" }, "toolu_a")], { a: [null, [user(2, "find x"), say(10, "found")]] });
    expect(s.read(Date.parse(T(20)))!.steps.find((x) => x.label === "Look up")).toMatchObject({ status: "active", lane: "helpers" });
    expect(s.read(Date.parse(T(100)))!.steps.find((x) => x.label === "Look up")).toMatchObject({ status: "done", output: "found" });
  });

  it("7 masks secrets and caps every excerpt at 200 characters", () => {
    const w = full().read()!;
    const json = JSON.stringify(w);
    expect(json).not.toContain(SECRET);
    for (const x of w.steps) expect((x.output ?? "").length).toBeLessThanOrEqual(200);
    for (const h of w.handoffs) for (const v of [h.what, h.gave, h.took]) expect((v ?? "").length).toBeLessThanOrEqual(200);
    expect(w.steps.find((x) => x.label === "Your reply")!.output).toContain("[hidden]");
  });

  it("7b no string anywhere in the result holds a planted secret or exceeds 200 characters", () => {
    const secrets = ["sk-abcdefghijklmnopqrstuvwxyz123456", "Zm9vYmFyYmF6cXV4MTIz", `ghp_${"a1".repeat(18)}`, "glpat-abcdefghij0123456789",
      "xoxb-1234567890-abcdefghij", "hunter2pass"];
    const P = `sk-abcdefghijklmnopqrstuvwxyz123456 Bearer Zm9vYmFyYmF6cXV4MTIz ghp_${"a1".repeat(18)} glpat-abcdefghij0123456789 `
      + `xoxb-1234567890-abcdefghij https://bob:hunter2pass@example.com ${"x".repeat(300)}`;
    const s = setup([
      user(1, slash("forge", P)), tool(2, "Skill", { skill: P }), user(3, P),
      tool(4, "AskUserQuestion", { questions: [{ question: P }] }, "toolu_ask"),
      tool(5, "Agent", { description: P, prompt: P, model: P }, "toolu_h"),
      tool(6, "Agent", { description: P, prompt: `Run ship-plan on .plans/demo ${P}` }, "toolu_run"),
    ], {
      h: [null, [user(5, P), say(10, P)]],
      run: [{ toolUseId: "toolu_run", pickedEffortModel: P, description: P, finished: true }, [
        user(6, "go"), tool(7, "Skill", { skill: "ship-plan" }), tool(8, "Agent", { description: P, prompt: P }, "toolu_rh"), say(9, P),
      ]],
      rh: [{ toolUseId: "toolu_rh", finished: true }, [user(8, P), say(9, P)]],
    }, "waiting_on_you");
    writeFileSync(join(s.wt, ".plans/demo/tier.md"), `TIER: L\nLOOP: ghp_${"b2".repeat(18)}${"y".repeat(300)}\n\n## Steps\n1. ${P}\n2. ${P}\n`);
    writeFileSync(join(s.wt, ".plans/demo/run-state.md"), `## ${P}\nstatus: done\noutcome: ${P}\n`);
    const strs: string[] = [], walk = (v: any) => (typeof v === "string" ? strs.push(v) : v && typeof v === "object" && Object.values(v).forEach(walk));
    walk(s.read());
    expect(strs.length).toBeGreaterThan(20);
    for (const x of strs) {
      expect(x.length).toBeLessThanOrEqual(200);
      for (const k of [...secrets, `ghp_${"b2".repeat(18)}`]) expect(x).not.toContain(k);
    }
  });

  it("8 refuses non-UUID and unknown ids, and ignores a plan path outside the worktree", () => {
    const s = setup([]);
    s.db.prepare("INSERT INTO sessions (id,ref,slot,status,hook_token,worktree,started_at) VALUES ('s1','T-1',2,'working','t2','/x','t')").run();
    expect(readWorkflow(s.db, "s1", { projectsDir: s.projectsDir })).toBeNull();
    expect(readWorkflow(s.db, randomUUID(), { projectsDir: s.projectsDir })).toBeNull();
    const o = setup([tool(1, "Agent", { description: "Ship", prompt: "ship-plan on .plans/../x" }, "toolu_r")], {
      r: [{ toolUseId: "toolu_r", spawnDepth: 1, finished: true }, [user(2, "go"), tool(3, "Skill", { skill: "ship-plan" })]],
    });
    writeFileSync(join(o.wt, "tier.md"), "TIER: S\n");
    expect(o.read()!.tier).toBeUndefined();
  });
});
