import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  openMemory,
  upsertItem,
  listItems,
  searchItems,
  counts,
  exportMarkdown,
} from "../src/memory-core.js";

function fresh() {
  const dir = mkdtempSync(join(tmpdir(), "agentmesh-"));
  const db = openMemory(join(dir, "memory.db"));
  return { dir, db };
}

test("T3: upsert is idempotent — same (kind,path) never duplicates", (t) => {
  const { dir, db } = fresh();
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  upsertItem(db, { kind: "skill", name: "ui-craft", path: "C:/skills/ui-craft" });
  upsertItem(db, { kind: "skill", name: "ui-craft", path: "C:/skills/ui-craft" });
  assert.equal(counts(db).skill, 1);
});

test("T3: unknown kind is rejected (trust boundary)", (t) => {
  const { dir, db } = fresh();
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.throws(() => upsertItem(db, { kind: "banana", name: "x", path: "/x" }), /unknown kind/);
});

test("T3: search matches name, path and meta", (t) => {
  const { dir, db } = fresh();
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  upsertItem(db, { kind: "mcp", name: "playwright", path: "C:/cfg/mcp.json", meta: { port: 3000 } });
  assert.equal(searchItems(db, "playwright").length, 1);
  assert.equal(searchItems(db, "3000").length, 1);
  assert.equal(searchItems(db, "nothing-here").length, 0);
});

test("T3: markdown export lists every category with counts", (t) => {
  const { dir, db } = fresh();
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  upsertItem(db, { kind: "repo", name: "webfeed", path: "D:/webfeed-production" });
  const md = exportMarkdown(db);
  assert.match(md, /# Device memory/);
  assert.match(md, /## repo \(1\)/);
  assert.match(md, /## skill \(0\)/);
  assert.match(md, /webfeed/);
});

test("T3: listItems without kind returns all kinds", (t) => {
  const { dir, db } = fresh();
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  upsertItem(db, { kind: "tool", name: "gh", path: "C:/gh" });
  upsertItem(db, { kind: "rule", name: "no-force-push", path: "C:/rules.md" });
  assert.equal(listItems(db).length, 2);
  assert.equal(listItems(db, "tool").length, 1);
});
