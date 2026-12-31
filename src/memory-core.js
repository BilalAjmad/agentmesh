import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

// Kinds the scanner produces. Kept as a check so bad rows fail loudly.
export const KINDS = ["skill", "repo", "mcp", "tool", "agent_config", "rule"];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('skill','repo','mcp','tool','agent_config','rule')),
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}',
  first_seen TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (kind, path)
);
CREATE TABLE IF NOT EXISTS retrieval_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent TEXT NOT NULL,
  tool TEXT NOT NULL,
  query TEXT NOT NULL,
  item_ids TEXT NOT NULL DEFAULT '[]',
  ts TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent TEXT NOT NULL,
  report TEXT NOT NULL,
  verified INTEGER,
  ts TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  ts TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export function openMemory(dbPath) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA);
  return db;
}

/** Idempotent: same (kind,path) updates last_seen instead of duplicating. */
export function upsertItem(db, { kind, name, path, meta = {} }) {
  if (!KINDS.includes(kind)) throw new Error(`unknown kind: ${kind}`);
  db.prepare(
    `INSERT INTO items (kind, name, path, meta) VALUES (?, ?, ?, ?)
     ON CONFLICT (kind, path) DO UPDATE SET
       name = excluded.name,
       meta = excluded.meta,
       last_seen = datetime('now')`
  ).run(kind, name, path, JSON.stringify(meta));
}

export function listItems(db, kind) {
  const rows = kind
    ? db.prepare("SELECT * FROM items WHERE kind = ? ORDER BY path").all(kind)
    : db.prepare("SELECT * FROM items ORDER BY kind, path").all();
  return rows.map((r) => ({ ...r, meta: JSON.parse(r.meta) }));
}

export function searchItems(db, query) {
  const like = `%${query}%`;
  const rows = db
    .prepare(
      "SELECT * FROM items WHERE name LIKE ? OR path LIKE ? OR meta LIKE ? ORDER BY kind, path"
    )
    .all(like, like, like);
  return rows.map((r) => ({ ...r, meta: JSON.parse(r.meta) }));
}

export function counts(db) {
  return Object.fromEntries(
    db.prepare("SELECT kind, COUNT(*) AS n FROM items GROUP BY kind").all().map((r) => [r.kind, r.n])
  );
}

/** Markdown inventory of everything the device scan found. */
export function exportMarkdown(db) {
  const lines = ["# Device memory", ""];
  for (const kind of KINDS) {
    const items = listItems(db, kind);
    lines.push(`## ${kind} (${items.length})`, "");
    for (const it of items) lines.push(`- ${it.name} — \`${it.path}\``);
    if (items.length === 0) lines.push("- (none)");
    lines.push("");
  }
  return lines.join("\n");
}
