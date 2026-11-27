import type { DB } from "./db.ts";

export function audit(db: DB, actor: string, action: string, target = "", ok = true) {
  db.prepare("INSERT INTO audit (at, actor, action, target, ok) VALUES (?,?,?,?,?)")
    .run(new Date().toISOString(), actor, action, target, ok ? 1 : 0);
}

export const listAudit = (db: DB, limit = 200) =>
  db.prepare("SELECT at, actor, action, target, ok FROM audit ORDER BY id DESC LIMIT ?").all(limit);
