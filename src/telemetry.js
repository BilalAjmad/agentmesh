// Retrieval telemetry: the machine-checkable evidence behind the usage report.
// Every MCP memory tool call writes one retrieval_log row (see mcp-server).
// shortcut: session identity is approximated by agent + a recent time window
// because stdio MCP servers do not receive the agent's session id; upgrade to a
// session column if per-session precision is ever required.

export function logRetrieval(db, { agent, tool, query = "", itemIds = [] }) {
  const info = db
    .prepare("INSERT INTO retrieval_log (agent, tool, query, item_ids) VALUES (?, ?, ?, ?)")
    .run(agent, tool, String(query), JSON.stringify(itemIds));
  return Number(info.lastInsertRowid);
}

export function listRetrievals(db, { agent, limit = 500 } = {}) {
  const rows = agent
    ? db
        .prepare("SELECT * FROM retrieval_log WHERE agent = ? ORDER BY id DESC LIMIT ?")
        .all(agent, limit)
    : db.prepare("SELECT * FROM retrieval_log ORDER BY id DESC LIMIT ?").all(limit);
  return rows.map((r) => ({ ...r, item_ids: JSON.parse(r.item_ids || "[]") }));
}

/** Union of item ids this agent actually retrieved in the recent window. */
export function retrievedIds(db, agent, sinceMinutes = 60) {
  const rows = db
    .prepare(
      `SELECT item_ids FROM retrieval_log
       WHERE agent = ? AND ts >= datetime('now', ?)`
    )
    .all(agent, `-${sinceMinutes} minutes`);
  const ids = new Set();
  for (const r of rows) {
    for (const id of JSON.parse(r.item_ids || "[]")) ids.add(id);
  }
  return ids;
}

export function countEvents(db) {
  return db.prepare("SELECT COUNT(*) AS n FROM retrieval_log").get().n;
}
