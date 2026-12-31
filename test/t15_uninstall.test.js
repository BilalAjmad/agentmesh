import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runSetup } from "../src/setup.js";
import { uninstall, snapshotTree } from "../src/uninstall.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CLI = join(ROOT, "src", "cli.js");

function fullFixture() {
  const h = mkdtempSync(join(tmpdir(), "agentmesh-t15-"));
  mkdirSync(join(h, ".claude"), { recursive: true });
  writeFileSync(join(h, ".claude/CLAUDE.md"), "# Claude rules\nKeep this line.\n");
  writeFileSync(
    join(h, ".claude/settings.json"),
    JSON.stringify({ model: "opus", hooks: { Stop: [{ hooks: [{ type: "command", command: "echo mine" }] }] } }, null, 2)
  );
  writeFileSync(join(h, ".claude.json"), JSON.stringify({ mcpServers: { pw: { command: "pw" } }, theme: "dark" }, null, 2));
  mkdirSync(join(h, ".config/opencode"), { recursive: true });
  writeFileSync(join(h, ".config/opencode/AGENTS.md"), "# OC\n");
  writeFileSync(join(h, ".config/opencode/opencode.json"), JSON.stringify({ mcp: { keep: { command: "k" } } }));
  mkdirSync(join(h, ".cursor/rules"), { recursive: true });
  writeFileSync(join(h, ".cursor/mcp.json"), JSON.stringify({ mcpServers: {} }));
  return h;
}

test("T15: install then uninstall(purge) returns the tree to exactly its pre-install state", (t) => {
  const h = fullFixture();
  t.after(() => rmSync(h, { recursive: true, force: true }));

  const before = snapshotTree(h);
  runSetup({ home: h });

  // sanity: install actually changed things
  assert.ok(existsSync(join(h, ".agentmesh/memory.db")));
  assert.ok(existsSync(join(h, ".cursor/rules/agentmesh.mdc")));
  assert.match(readFileSync(join(h, ".claude/CLAUDE.md"), "utf8"), /AGENTMESH/);

  const result = uninstall({ home: h, purgeData: true });
  assert.ok(result.restored.length >= 4, `restored: ${result.restored.join(",")}`);

  const after = snapshotTree(h);
  assert.deepEqual(after, before, "whole-tree diff must be zero after purge uninstall");
  assert.equal(existsSync(join(h, ".agentmesh")), false);
});

test("T15: uninstall without purge keeps memory data and reports it", (t) => {
  const h = fullFixture();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  runSetup({ home: h });
  const result = uninstall({ home: h });
  assert.ok(existsSync(join(h, ".agentmesh/memory.db")), "db kept by default");
  assert.ok(result.warnings.some((w) => /purge-data/.test(w)));
  // configs still restored exactly
  assert.match(readFileSync(join(h, ".claude.json"), "utf8"), /"theme": "dark"/);
  assert.doesNotMatch(readFileSync(join(h, ".claude.json"), "utf8"), /agentmesh/);
});

test("T15: created settings.json with later user edits keeps user keys, drops only the hook", (t) => {
  const h = mkdtempSync(join(tmpdir(), "agentmesh-t15b-"));
  mkdirSync(join(h, ".claude"), { recursive: true });
  writeFileSync(join(h, ".claude/CLAUDE.md"), "# x");
  t.after(() => rmSync(h, { recursive: true, force: true }));

  runSetup({ home: h });
  const settingsPath = join(h, ".claude/settings.json");
  const s = JSON.parse(readFileSync(settingsPath, "utf8"));
  s.userAddedLater = { keep: true };
  writeFileSync(settingsPath, JSON.stringify(s, null, 2));

  uninstall({ home: h });

  const cleaned = JSON.parse(readFileSync(settingsPath, "utf8"));
  assert.deepEqual(cleaned.userAddedLater, { keep: true }, "user edit survives");
  assert.doesNotMatch(JSON.stringify(cleaned), /hook-stop/, "agentmesh hook removed");
});

test("T15 CLI: `agentmesh uninstall --purge-data` exits 0 and restores tree", (t) => {
  const h = fullFixture();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const before = snapshotTree(h);
  const env = { ...process.env };
  delete env.AGENTMESH_DB;

  const inst = spawnSync(process.execPath, [CLI, "install", "--home", h], { encoding: "utf8", env });
  assert.equal(inst.status, 0, inst.stderr);
  const un = spawnSync(process.execPath, [CLI, "uninstall", "--home", h, "--purge-data"], {
    encoding: "utf8",
    env,
  });
  assert.equal(un.status, 0, un.stderr);
  assert.match(un.stdout, /Uninstall complete/);
  assert.deepEqual(snapshotTree(h), before);
});
