import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const MIGRATIONS = [
  `CREATE TABLE tickets (
     ref TEXT PRIMARY KEY, title TEXT NOT NULL, body_html TEXT, state TEXT, priority TEXT,
     labels TEXT NOT NULL DEFAULT '[]', assignees TEXT NOT NULL DEFAULT '[]', url TEXT,
     updated_at TEXT, first_seen_at TEXT NOT NULL, milestone TEXT NOT NULL DEFAULT 'new',
     archived INTEGER NOT NULL DEFAULT 0, changed_since_draft INTEGER NOT NULL DEFAULT 0,
     queue_position INTEGER, pr TEXT, wrong_base INTEGER NOT NULL DEFAULT 0, review TEXT);
   CREATE TABLE drafts (
     ref TEXT PRIMARY KEY REFERENCES tickets(ref), kind TEXT NOT NULL, skill TEXT, model TEXT,
     confidence TEXT, open_questions TEXT, files_looked_at TEXT, prompt TEXT, plane_comment TEXT,
     ticket_updated_at TEXT, created_at TEXT NOT NULL);
   CREATE TABLE sessions (
     id TEXT PRIMARY KEY, ref TEXT NOT NULL REFERENCES tickets(ref), slot INTEGER, status TEXT NOT NULL,
     current_tool TEXT, hook_token TEXT NOT NULL, worktree TEXT, started_at TEXT, ended_at TEXT,
     last_event TEXT, scrollback_tail TEXT);
   CREATE TABLE writebacks (
     id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT,
     ok INTEGER NOT NULL, error TEXT, created_at TEXT NOT NULL);
   CREATE TABLE notifications (
     id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, ref TEXT, message TEXT,
     read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
   CREATE TABLE audit (
     id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
     target TEXT, ok INTEGER NOT NULL DEFAULT 1);
   CREATE TABLE auth_sessions (
     id_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, display_name TEXT);
   CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  `ALTER TABLE drafts ADD COLUMN block_kind TEXT;`,
  // prompted: Claude has a conversation for this sid (first UserPromptSubmit); old rows backfilled from last_event
  `ALTER TABLE sessions ADD COLUMN prompted INTEGER NOT NULL DEFAULT 0; UPDATE sessions SET prompted = 1 WHERE last_event IS NOT NULL;`,
  `ALTER TABLE tickets ADD COLUMN created_at TEXT;
   ALTER TABLE tickets ADD COLUMN seen INTEGER NOT NULL DEFAULT 0;
   UPDATE tickets SET seen = 1;`,
  `ALTER TABLE tickets ADD COLUMN wait_started_at TEXT;
   ALTER TABLE sessions ADD COLUMN wait_started_at TEXT;
   ALTER TABLE sessions ADD COLUMN exit_code INTEGER;
   ALTER TABLE sessions ADD COLUMN slot_generation INTEGER NOT NULL DEFAULT 0;
   CREATE TRIGGER ticket_wait_transition AFTER UPDATE OF milestone ON tickets
     WHEN NEW.milestone IS NOT OLD.milestone
     BEGIN
       UPDATE tickets SET wait_started_at = CASE WHEN NEW.milestone IN ('needs_info','prompt_ready','plan_ready')
         THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE NULL END WHERE ref = NEW.ref;
     END;
   CREATE TRIGGER session_wait_transition AFTER UPDATE OF status ON sessions
     WHEN NEW.status IS NOT OLD.status
     BEGIN
       UPDATE sessions SET wait_started_at = CASE WHEN NEW.status = 'waiting_on_you'
         THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE NULL END WHERE id = NEW.id;
     END;`,
  `ALTER TABLE auth_sessions ADD COLUMN plane_user_id TEXT;`,
  `CREATE TABLE ask_threads (
     id TEXT PRIMARY KEY, owner TEXT NOT NULL, project TEXT NOT NULL, title TEXT NOT NULL,
     session TEXT NOT NULL, turns TEXT NOT NULL DEFAULT '[]', gone INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
   CREATE INDEX ask_threads_owner ON ask_threads(owner, updated_at);`,
];

export type DB = DatabaseSync;

export function openDb(path: string): DB {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = user_version; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try { db.exec(MIGRATIONS[v]); db.exec(`PRAGMA user_version = ${v + 1}`); db.exec("COMMIT"); }
    catch (e) { db.exec("ROLLBACK"); throw e; }
  }
  return db;
}
