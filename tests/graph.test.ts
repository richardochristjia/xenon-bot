import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../src/server/db.ts";
import { EventBus } from "../src/server/events.ts";
import { Hooks, toolLabel } from "../src/server/hooks.ts";
import { readGraph } from "../src/server/graph.ts";

const T = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();
const tool = (s: number, name: string, input: any, id: string) => ({ type: "assistant", timestamp: T(s), message: { content: [{ type: "tool_use", id, name, input }] } });
const result = (s: number, id: string, is_error = false) => ({ type: "user", timestamp: T(s), message: { content: [{ type: "tool_result", tool_use_id: id, is_error, content: "x" }] } });
const jl = (lines: any[]) => lines.map((l) => JSON.stringify(l)).join("\n") + "\n";

/** One session row and its transcript dir; `agents` maps agent hex to [meta, lines]. */
function setup(main: any[], agents: Record<string, [any | null, any[]]> = {}, status = "working") {
  const projectsDir = join(mkdtempSync(join(tmpdir(), "xenon-graph-")), "projects"), sid = randomUUID(), dir = join(projectsDir, "proj");
  mkdirSync(join(dir, sid, "subagents"), { recursive: true });
  writeFileSync(join(dir, `${sid}.jsonl`), jl(main));
  for (const [id, [meta, lines]] of Object.entries(agents)) {
    writeFileSync(join(dir, sid, "subagents", `agent-${id}.jsonl`), jl(lines));
    if (meta) writeFileSync(join(dir, sid, "subagents", `agent-${id}.meta.json`), JSON.stringify(meta));
  }
  const db = openDb(":memory:");
  db.prepare("INSERT INTO tickets (ref,title,labels,first_seen_at) VALUES ('T-1','t','[]','t')").run();
  db.prepare("INSERT INTO sessions (id,ref,slot,status,hook_token,worktree,started_at) VALUES (?,'T-1',1,?,'tok','/nope',?)").run(sid, status, T(0));
  return { sid, projectsDir, read: (now = Date.parse(T(30))) => readGraph(db, sid, { projectsDir, now })! };
}
const node = (g: any, id: string) => g.nodes.find((n: any) => n.id === id);
// Tokens that straddle column 40 of the clipped label: masking after the slice would miss them.
const GHP = "ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
const STRADDLE = { Bash: { command: `echo xxxxxxxxxxxxxxxxx ${GHP}` }, Grep: { pattern: `${"x".repeat(29)} ${GHP}` } };
const leaks = (s: string) => /ghp_/.test(s);

describe("readGraph snapshot", () => {
  const SECRET = "Bearer abcdefghijklmnop1234567890";
  function full() {
    return setup(
      [
        tool(1, "Bash", { command: "ls" }, "t1"), result(2, "t1"),
        tool(3, "Bash", { command: `curl -H "Authorization: ${SECRET}" x` }, "t2"), result(4, "t2", true),
        tool(5, "Skill", { skill: "forge" }, "t3"),
        tool(6, "Agent", { description: "Ship plan", model: "sonnet", subagent_type: "general-purpose" }, "toolu_run"),
        tool(6, "mcp__plane__get_issue", {}, "t4"),
      ],
      {
        run: [{ toolUseId: "toolu_run", agentType: "general-purpose", pickedEffortModel: "claude-sonnet-5-5", finished: true }, [
          tool(7, "Skill", { skill: "ship-plan" }, "r1"),
          tool(8, "Agent", { description: "Review", model: "opus" }, "toolu_rev"),
        ]],
        rev: [{ toolUseId: "toolu_rev", description: "Review tests" }, [
          tool(9, "Read", { file_path: "/a/b.ts" }, "v1"), result(10, "v1"),
          tool(11, "SubagentHandback", {}, "v2"),
        ]],
      },
    );
  }
  it("1: lead calls become tool nodes with counts and caller", () => {
    const g = full().read();
    expect(node(g, "Bash")).toMatchObject({ kind: "tool", calls: 2, failed: 1, caller: "lead", state: "failed" });
    expect(node(g, "mcp__plane")).toMatchObject({ label: "plane", calls: 1 });
    expect(node(g, "lead")).toMatchObject({ state: "working", calls: 4, skill: "forge" });
    expect(g.calls.map((c) => c.id)).toEqual(["t1", "t2", "t3", "t4", "r1", "v1"]);
  });
  it("2: nesting takes the parent from toolUseId", () => {
    const g = full().read();
    expect(node(g, "run")).toMatchObject({ parent: "lead", label: "Ship plan", model: "Sonnet", skill: "ship-plan", state: "done", agentType: "general-purpose" });
    expect(node(g, "rev")).toMatchObject({ parent: "run", label: "Review tests", model: "Opus", calls: 1 });
    expect(node(g, "rev").state).toBe("working");
    expect(node(g, "Read")).toMatchObject({ caller: "rev", calls: 1, state: "idle" });
  });
  it("2b: a shared tool takes last and caller from the newest call, not scan order", () => {
    const g = setup([tool(25, "Bash", {}, "l1")], { sub: [{ toolUseId: "x" }, [tool(5, "Bash", {}, "s1")]] }).read();
    expect(node(g, "Bash")).toMatchObject({ caller: "lead", last: T(25), calls: 2 });
  });
  it("3: is_error counts as failed and handback makes no node or call", () => {
    const g = full().read();
    expect(g.nodes.some((n) => n.id === "SubagentHandback")).toBe(false);
    expect(g.calls.some((c) => c.tool === "SubagentHandback")).toBe(false);
    expect(g.calls.find((c) => c.id === "t2")).toMatchObject({ ok: false });
    expect(g.calls.find((c) => c.id === "t1")).toMatchObject({ ok: true, endAt: T(2) });
  });
  it("3b: an idle subagent is done after 60 s and when the session is not live", () => {
    expect(node(full().read(Date.parse(T(100))), "rev").state).toBe("done");
    const s = setup([tool(1, "Bash", {}, "t1")], { a: [{ toolUseId: "x" }, [tool(2, "Read", {}, "a1")]] }, "ended");
    expect(node(s.read(), "a")).toMatchObject({ state: "done", parent: "lead", label: "Helper" });
    expect(node(s.read(), "lead").state).toBe("done");
  });
  it("4: a missing transcript is gone, an unknown or malformed sid is null", () => {
    const s = setup([]);
    const db = openDb(":memory:");
    db.prepare("INSERT INTO tickets (ref,title,labels,first_seen_at) VALUES ('T-1','t','[]','t')").run();
    const sid = randomUUID();
    db.prepare("INSERT INTO sessions (id,ref,slot,status,hook_token,worktree,started_at) VALUES (?,'T-1',1,'idle','tok','/nope','t')").run(sid);
    expect(readGraph(db, sid, { projectsDir: s.projectsDir })).toEqual({ gone: true, live: true, nodes: [], calls: [] });
    expect(readGraph(db, randomUUID(), { projectsDir: s.projectsDir })).toBeNull();
    expect(readGraph(db, "nope", { projectsDir: s.projectsDir })).toBeNull();
  });
  it("9: a bearer token in a Bash label is masked in the snapshot", () => {
    const g = full().read();
    expect(JSON.stringify(g)).not.toContain("abcdefghijklmnop1234567890");
    expect(g.calls.find((c) => c.id === "t2")!.label).toMatch(/^Bash: /);
  });
  it("9b: a token straddling column 40 is masked before the label is clipped", () => {
    for (const [name, input] of Object.entries(STRADDLE)) {
      const l = toolLabel({ tool_name: name, tool_input: input })!;
      expect(l).toContain("[hidden]");
      expect(leaks(l)).toBe(false);
    }
    const g = setup([tool(1, "Bash", STRADDLE.Bash, "s1"), tool(2, "Grep", STRADDLE.Grep, "s2")]).read();
    expect(leaks(JSON.stringify(g))).toBe(false);
  });
  it("9c: a bearer token in an agent description is masked in the snapshot", () => {
    const g = setup([tool(1, "Agent", { description: `run ${SECRET}` }, "ta")], {
      m: [{ toolUseId: "x", description: `deploy with ${SECRET}` }, [tool(2, "Read", {}, "m1")]],
      c: [{ toolUseId: "ta" }, [tool(3, "Read", {}, "c1")]],
    }).read();
    expect(node(g, "m").label).toContain("[hidden]");
    expect(node(g, "c").label).toContain("[hidden]");
    expect(JSON.stringify(g)).not.toContain("abcdefghijklmnop1234567890");
  });
  it("keeps only the newest 200 calls", () => {
    const g = setup(Array.from({ length: 250 }, (_, i) => tool(i + 1, "Bash", {}, `c${i}`))).read();
    expect(g.calls).toHaveLength(200);
    expect(g.calls[0].id).toBe("c50");
    expect(node(g, "Bash").calls).toBe(250);
  });
});

describe("live hook events", () => {
  function live() {
    const s = setup([]), bus = new EventBus(), events: any[] = [];
    bus.on((e) => e.type === "session.graph" && events.push(e.e));
    const db = openDb(":memory:");
    db.prepare("INSERT INTO tickets (ref,title,labels,first_seen_at) VALUES ('T-1','t','[]','t')").run();
    db.prepare("INSERT INTO sessions (id,ref,slot,status,hook_token,worktree,started_at) VALUES (?,'T-1',1,'working','tok','/nope','t')").run(s.sid);
    const hooks = new Hooks(db, bus, { projectsDir: s.projectsDir });
    const post = (p: any) => hooks.handle(s.sid, "tok", p);
    const meta = (hex: string, m: any) => writeFileSync(join(s.projectsDir, "proj", s.sid, "subagents", `agent-${hex}.meta.json`), JSON.stringify(m));
    return { post, events, meta, db, hooks, sid: s.sid };
  }
  const agent = (id: string, desc: string, type = "general-purpose", from?: string) =>
    ({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_use_id: id, agent_id: from, tool_input: { description: desc, subagent_type: type, model: "opus" } });

  it("5: a call pair, then a failure", () => {
    const l = live();
    l.post({ hook_event_name: "PreToolUse", tool_name: "mcp__plane__get_issue", tool_use_id: "u1" });
    l.post({ hook_event_name: "PostToolUse", tool_name: "mcp__plane__get_issue", tool_use_id: "u1" });
    l.post({ hook_event_name: "PostToolUseFailure", tool_name: "Bash", tool_use_id: "u2" });
    expect(l.events.map((e) => e.k)).toEqual(["call", "done", "done"]);
    expect(l.events[0].call).toMatchObject({ id: "u1", from: "lead", tool: "mcp__plane" });
    expect(l.events[1]).toMatchObject({ id: "u1", ok: true });
    expect(l.events[2]).toMatchObject({ id: "u2", ok: false });
  });
  it("skips Agent results and handback", () => {
    const l = live();
    l.post(agent("a1", "x"));
    l.post({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "a1" });
    l.post({ hook_event_name: "PreToolUse", tool_name: "SubagentHandback", tool_use_id: "h", agent_id: "aa" });
    l.post({ hook_event_name: "PostToolUse", tool_name: "Bash" });
    expect(l.events).toEqual([]);
  });
  it("6: four Agent calls then four starts keep their own descriptions in order", () => {
    const l = live();
    ["one", "two", "three", "four"].forEach((d, i) => l.post(agent(`t${i}`, d)));
    ["a1", "a2", "a3", "a4"].forEach((id) => l.post({ hook_event_name: "SubagentStart", agent_id: id, agent_type: "general-purpose" }));
    expect(l.events.map((e) => [e.node.id, e.node.label, e.node.parent, e.node.model])).toEqual([
      ["a1", "one", "lead", "Opus"], ["a2", "two", "lead", "Opus"], ["a3", "three", "lead", "Opus"], ["a4", "four", "lead", "Opus"],
    ]);
  });
  it("6b: a nested spawn takes the subagent as parent, and a start with no pending falls back to the lead", () => {
    const l = live();
    l.post({ hook_event_name: "SubagentStart", agent_id: "r1", agent_type: "general-purpose" });
    l.post(agent("t9", "child", "Explore", "r1"));
    l.post({ hook_event_name: "SubagentStart", agent_id: "c1", agent_type: "Explore" });
    expect(l.events.map((e) => [e.node.id, e.node.parent, e.node.label])).toEqual([["r1", "lead", "general-purpose"], ["c1", "r1", "child"]]);
  });
  it("7: a wrong guess is corrected once at the first tool call", () => {
    const l = live();
    l.post(agent("t1", "first", "x")); l.post(agent("t2", "second", "x", "r1"));
    l.post({ hook_event_name: "SubagentStart", agent_id: "a1", agent_type: "x" }); // guess: lead
    l.post({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "b0", agent_id: "a1" }); // no meta yet
    expect(l.events.some((e) => e.k === "parent")).toBe(false);
    l.meta("a1", { toolUseId: "t2" });
    l.post({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "b1", agent_id: "a1" });
    l.post({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "b2", agent_id: "a1" });
    expect(l.events.filter((e) => e.k === "parent")).toEqual([{ k: "parent", id: "a1", parent: "r1" }]);
  });
  it("8: a bad agent id reads no file and emits no parent", () => {
    const l = live();
    l.post(agent("t1", "x"));
    l.post({ hook_event_name: "SubagentStart", agent_id: "../x", agent_type: "general-purpose" });
    l.post({ hook_event_name: "SubagentStop", agent_id: "../x" });
    expect(l.events.some((e) => e.k === "parent")).toBe(false);
  });
  it("9: a bearer token is masked in live events and current_tool", () => {
    const l = live();
    l.post({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "u1", tool_input: { command: 'curl -H "Authorization: Bearer abcdefghijklmnop1234567890"' } });
    expect(JSON.stringify(l.events)).not.toContain("abcdefghijklmnop1234567890");
    expect(JSON.stringify(l.db.prepare("SELECT current_tool FROM sessions").get())).not.toContain("abcdefghijklmnop1234567890");
  });
  it("9b: a token straddling column 40 is masked in live events and current_tool", () => {
    const l = live();
    for (const [name, input] of Object.entries(STRADDLE)) {
      l.post({ hook_event_name: "PreToolUse", tool_name: name, tool_use_id: name, tool_input: input });
      expect(leaks(JSON.stringify(l.db.prepare("SELECT current_tool FROM sessions").get()))).toBe(false);
    }
    expect(l.events.map((e) => e.call.label)).toEqual([expect.stringContaining("[hidden]"), expect.stringContaining("[hidden]")]);
    expect(leaks(JSON.stringify(l.events))).toBe(false);
  });
  it("9c: a bearer token in an Agent description is masked in the spawn event", () => {
    const l = live();
    l.post(agent("t1", "deploy with Bearer abcdefghijklmnop1234567890"));
    l.post({ hook_event_name: "SubagentStart", agent_id: "a1", agent_type: "general-purpose" });
    expect(l.events[0].node.label).toContain("[hidden]");
    expect(JSON.stringify(l.events)).not.toContain("abcdefghijklmnop1234567890");
  });
  it("SubagentStop emits stop for that agent", () => {
    const l = live();
    l.post({ hook_event_name: "SubagentStart", agent_id: "a1", agent_type: "general-purpose" });
    l.post({ hook_event_name: "SubagentStop", agent_id: "a1" });
    expect(l.events.at(-1)).toMatchObject({ k: "stop", id: "a1" });
  });
  it("a throwing graph still updates status", () => {
    const l = live();
    (l.hooks as any).graph.hook = () => { throw new Error("boom"); };
    expect(l.post({ hook_event_name: "Stop" })).toBe(200);
    expect(l.db.prepare("SELECT status FROM sessions").get()).toEqual({ status: "waiting_on_you" });
  });
  it("names Read, Grep and Glob targets", () => {
    const l = live();
    l.post({ hook_event_name: "PreToolUse", tool_name: "Read", tool_use_id: "r", tool_input: { file_path: "/a/b.ts" } });
    l.post({ hook_event_name: "PreToolUse", tool_name: "Grep", tool_use_id: "g", tool_input: { pattern: "foo" } });
    expect(l.events.map((e) => e.call.label)).toEqual(["Read: b.ts", "Grep: foo"]);
  });
});
