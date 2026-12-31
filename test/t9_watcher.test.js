import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openMemory, listItems } from "../src/memory-core.js";
import { createWatcher } from "../src/watcher.js";

function waitFor(fn, { timeout = 5000, interval = 50 } = {}) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      let v;
      try {
        v = fn();
      } catch (err) {
        return reject(err);
      }
      if (v) return resolve(v);
      if (Date.now() - start > timeout) return reject(new Error("waitFor timed out"));
      setTimeout(tick, interval);
    };
    tick();
  });
}

test("T9: a newly written MCP config is auto-indexed into memory", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentmesh-watch-"));
  mkdirSync(join(home, ".cursor"), { recursive: true }); // dir exists so watcher arms it
  const db = openMemory(join(home, "mem.db"));
  const watcher = createWatcher({ db, home, debounceMs: 100 });
  t.after(() => {
    watcher.close();
    db.close();
    rmSync(home, { recursive: true, force: true });
  });

  // simulate an MCP install landing after the watcher started
  writeFileSync(
    join(home, ".cursor/mcp.json"),
    JSON.stringify({ mcpServers: { "new-tool": { command: "x" } } })
  );

  await waitFor(() =>
    listItems(db).some((r) => r.kind === "mcp" && r.path.endsWith(join(".cursor", "mcp.json")))
  );
  const row = listItems(db).find(
    (r) => r.kind === "mcp" && r.path.endsWith(join(".cursor", "mcp.json"))
  );
  assert.ok(row, "new MCP config row exists");
  assert.deepEqual(row.meta.servers, ["new-tool"], "server names parsed");
  assert.ok(watcher.state.rescans >= 1);
});

test("T9: a new skill directory is picked up by the parent watcher", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentmesh-watch2-"));
  mkdirSync(join(home, ".claude/skills"), { recursive: true });
  const db = openMemory(join(home, "mem.db"));
  const watcher = createWatcher({ db, home, debounceMs: 100 });
  t.after(() => {
    watcher.close();
    db.close();
    rmSync(home, { recursive: true, force: true });
  });

  mkdirSync(join(home, ".claude/skills/fresh-skill"), { recursive: true });
  writeFileSync(join(home, ".claude/skills/fresh-skill/SKILL.md"), "# fresh");

  await waitFor(() => listItems(db).some((r) => r.kind === "skill" && r.name === "fresh-skill"));
  assert.ok(listItems(db).some((r) => r.kind === "skill" && r.name === "fresh-skill"));
});

test("T9: close() stops processing — later writes create no rows", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentmesh-watch3-"));
  mkdirSync(join(home, ".cursor"), { recursive: true });
  const db = openMemory(join(home, "mem.db"));
  const watcher = createWatcher({ db, home, debounceMs: 50 });
  watcher.close();
  t.after(() => {
    db.close();
    rmSync(home, { recursive: true, force: true });
  });

  writeFileSync(join(home, ".cursor/mcp.json"), JSON.stringify({ mcpServers: { late: {} } }));
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(
    listItems(db).some((r) => r.kind === "mcp"),
    false,
    "no rescan after close"
  );
});
