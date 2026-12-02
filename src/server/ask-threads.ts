import type { DB } from "./db.ts";
import { AskError, type AskEvent } from "./ask.ts";

export interface Step { name: string; path: string }
export interface SavedTurn { q: string; a: string; blocked: number; steps: Step[]; stopped?: boolean }
export const KEEP_DAYS = 30, KEEP_PER_USER = 50;

const cutoff = (now: number) => new Date(now - KEEP_DAYS * 864e5).toISOString();
const turnsOf = (json: string): SavedTurn[] => { try { const t = JSON.parse(json); return Array.isArray(t) ? t : []; } catch { return []; } };
const GONE_TEXT = "This conversation can't be continued. Start a new thread to keep asking.";

export function listThreads(db: DB, owner: string, now = Date.now()) {
  return (db.prepare("SELECT id, project, title, updated_at FROM ask_threads WHERE owner = ? AND updated_at >= ? ORDER BY updated_at DESC LIMIT ?")
    .all(owner, cutoff(now), KEEP_PER_USER) as any[]).map((r) => ({ id: r.id as string, project: r.project as string, title: r.title as string, updatedAt: r.updated_at as string }));
}

export function getThread(db: DB, owner: string, id: string, now = Date.now()) {
  const r = db.prepare("SELECT * FROM ask_threads WHERE id = ? AND owner = ? AND updated_at >= ?").get(id, owner, cutoff(now)) as any;
  return r ? { id: r.id as string, project: r.project as string, title: r.title as string, turns: turnsOf(r.turns), gone: !!r.gone, updatedAt: r.updated_at as string, session: r.session as string } : null;
}

export function saveTurn(db: DB, a: { id: string; owner: string; project: string; session: string; turn: SavedTurn; now?: number }) {
  const now = a.now ?? Date.now(), at = new Date(now).toISOString();
  db.exec("BEGIN");
  try {
    const row = db.prepare("SELECT turns FROM ask_threads WHERE id = ? AND owner = ?").get(a.id, a.owner) as any;
    if (row) db.prepare("UPDATE ask_threads SET turns = ?, session = ?, updated_at = ? WHERE id = ?").run(JSON.stringify([...turnsOf(row.turns), a.turn]), a.session, at, a.id);
    else db.prepare("INSERT INTO ask_threads (id, owner, project, title, session, turns, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(a.id, a.owner, a.project, a.turn.q.slice(0, 200), a.session, JSON.stringify([a.turn]), at, at);
    db.prepare("DELETE FROM ask_threads WHERE updated_at < ?").run(cutoff(now));
    db.prepare("DELETE FROM ask_threads WHERE owner = ? AND id NOT IN (SELECT id FROM ask_threads WHERE owner = ? ORDER BY updated_at DESC LIMIT ?)").run(a.owner, a.owner, KEEP_PER_USER);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
}

/** The project an ask runs on: a saved thread's own project, else the one the client sent. */
export const threadProject = (db: DB, owner: string, id: unknown, requested: unknown) =>
  (typeof id === "string" && id ? getThread(db, owner, id)?.project : undefined) ?? String(requested);

export function markGone(db: DB, id: string) { db.prepare("UPDATE ask_threads SET gone = 1 WHERE id = ?").run(id); }

/** Wraps one ask run: checks the thread, resumes its session, forwards events, and saves the turn when the run ends. */
export async function* askThread(
  db: DB, owner: string, threadId: unknown, question: unknown,
  run: (resume?: string, project?: string) => AsyncGenerator<AskEvent>, requestedProject: unknown,
): AsyncGenerator<AskEvent> {
  const tid = typeof threadId === "string" && threadId ? threadId : undefined;
  const row = tid ? getThread(db, owner, tid) : null;
  if (tid && !row) throw new AskError(404, "thread_not_found", "This thread is no longer available. Start a new thread.");
  if (row?.gone) throw new AskError(410, "thread_gone", GONE_TEXT);
  const project = row?.project ?? String(requestedProject);
  let id = tid, session = row?.session, a = "", blocked = 0, seen = false, ended = false, gone = false, failed = false;
  const steps: Step[] = [];
  try {
    for await (const ev of run(row?.session, project)) {
      if (ev.type === "thread") { seen = true; session = ev.id; id ??= ev.id; yield { type: "thread", id }; continue; }
      if (ev.type === "text") a += ev.text;
      else if (ev.type === "tool") steps.push({ name: ev.name, path: ev.path });
      else if (ev.type === "blocked") blocked++;
      else if (ev.type === "done") ended = true;
      else if (ev.type === "error") {
        ended = true;
        if (ev.code === "thread_gone") { gone = true; yield { type: "error", code: "thread_gone", message: GONE_TEXT }; continue; }
        failed = true;
      }
      yield ev;
    }
  } finally {
    try {
      if (gone && tid) markGone(db, tid);
      else if (seen && id && session && !(failed && !a)) saveTurn(db, { id, owner, project, session, turn: { q: String(question).trim(), a, blocked, steps, ...(ended ? {} : { stopped: true }) } });
    } catch (e) { console.error("ask thread save failed", e); }
  }
}
