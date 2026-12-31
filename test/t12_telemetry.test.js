import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openMemory, upsertItem } from "../src/memory-core.js";
import { callTool } from "../src/mcp-server.js";
import { logRetrieval, listRetrievals, retrievedIds, countEvents } from "../src/telemetry.js";

function db(t) {
  const dir = mkdtempSync(join(tmpdir(), "agentmesh-t12-"));
  const d = openMemory(join(dir, "m.db"));
  t.after(() => {
    d.close();
    rmSync(dir, { recursive: true, force: true });
  });
  upsertItem(d, { kind: "skill", name: "alpha", path: "/skills/alpha/SKILL.md" });
  upsertItem(d, { kind: "tool", name: "git", path: "/usr/bin/git" });
  return d;
}

test("T12: every memory tool call writes exactly one retrieval event", (t) => {
  const d = db(t);
  callTool(d, "memory_search", { query: "alpha" }, "claude-code");
  callTool(d, "memory_inventory", {}, "claude-code");
  callTool(d, "memory_list", { kind: "skill" }, "claude-code");
  callTool(d, "memory_rescan", {}, "claude-code");

  assert.equal(countEvents(d), 4, "one row per call");
  const rows = listRetrievals(d, { agent: "claude-code" });
  assert.equal(rows.length, 4);
  assert.deepEqual(
    rows.map((r) => r.tool).sort(),
    ["memory_inventory", "memory_list", "memory_rescan", "memory_search"]
  );
  // search event carries the returned item ids for later claim verification
  const searchRow = rows.find((r) => r.tool === "memory_search");
  assert.equal(searchRow.query, "alpha");
  assert.ok(searchRow.item_ids.length >= 1);
  assert.equal(searchRow.agent, "claude-code");
});

test("T12: unknown tool logs nothing and still throws", (t) => {
  const d = db(t);
  assert.throws(() => callTool(d, "memory_hack", {}, "x"), /unknown tool/);
  assert.equal(countEvents(d), 0);
});

test("T12: retrievedIds unions ids per agent within window; agents are isolated", (t) => {
  const d = db(t);
  logRetrieval(d, { agent: "claude-code", tool: "memory_search", itemIds: [1, 2] });
  logRetrieval(d, { agent: "claude-code", tool: "memory_list", itemIds: [2, 3] });
  logRetrieval(d, { agent: "cursor", tool: "memory_search", itemIds: [9] });

  const cc = retrievedIds(d, "claude-code");
  assert.deepEqual([...cc].sort(), [1, 2, 3]);
  const cur = retrievedIds(d, "cursor");
  assert.deepEqual([...cur], [9]);
  assert.equal(retrievedIds(d, "nobody").size, 0);
});
