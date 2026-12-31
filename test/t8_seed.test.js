import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openMemory, listItems } from "../src/memory-core.js";
import { seedMemory } from "../src/seed.js";

function fixtureHome() {
  const h = mkdtempSync(join(tmpdir(), "agentmesh-seed-"));
  // one agent present
  mkdirSync(join(h, ".claude"), { recursive: true });
  writeFileSync(join(h, ".claude/CLAUDE.md"), "# rules");
  // one skill
  mkdirSync(join(h, ".claude/skills/demo-skill"), { recursive: true });
  writeFileSync(join(h, ".claude/skills/demo-skill/SKILL.md"), "---\nname: demo\n---\n");
  // one MCP config
  writeFileSync(join(h, ".claude.json"), JSON.stringify({ mcpServers: { x: { command: "x" } } }));
  // one tool on a fake PATH
  const bin = join(h, "fakebin");
  mkdirSync(bin, { recursive: true });
  const toolName = process.platform === "win32" ? "git.exe" : "git";
  writeFileSync(join(bin, toolName), "");
  return { h, bin };
}

test("T8: seed fills memory so scan count == DB rows", (t) => {
  const { h, bin } = fixtureHome();
  const dbPath = join(h, "mem.db");
  const db = openMemory(dbPath);
  t.after(() => {
    db.close();
    rmSync(h, { recursive: true, force: true });
  });

  const { scanned, counts: c } = seedMemory(db, { home: h, pathList: [bin] });
  const rows = listItems(db);
  const totalRows = Object.values(c).reduce((a, n) => a + n, 0);

  assert.equal(scanned, rows.length, "every scanned item has exactly one row");
  assert.equal(totalRows, rows.length, "counts sum matches row count");
  assert.equal(c.skill, 1);
  assert.equal(c.mcp, 1);
  assert.equal(c.tool, 1);
  assert.ok(c.agent_config >= 1, "agent configs indexed (present + absent)");

  // content actually queryable
  const skill = rows.find((r) => r.kind === "skill");
  assert.match(skill.path, /demo-skill/);
});

test("T8: re-seed is idempotent — same rows, no duplicates", (t) => {
  const { h, bin } = fixtureHome();
  const db = openMemory(join(h, "mem.db"));
  t.after(() => {
    db.close();
    rmSync(h, { recursive: true, force: true });
  });

  const first = seedMemory(db, { home: h, pathList: [bin] });
  const rowsAfterFirst = listItems(db).length;
  const second = seedMemory(db, { home: h, pathList: [bin] });
  const rowsAfterSecond = listItems(db).length;

  assert.equal(first.scanned, second.scanned);
  assert.equal(rowsAfterFirst, rowsAfterSecond, "no new rows on re-seed");
});
