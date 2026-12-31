import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { injectRules, injectIntoContent, renderManagedBlock } from "../src/rules.js";
import { MANAGED_START, MANAGED_END, REPORT_TOKEN } from "../src/report-format.js";
import { loadManifest } from "../src/installer.js";

function fixture() {
  const h = mkdtempSync(join(tmpdir(), "agentmesh-rules-"));
  mkdirSync(join(h, ".claude"), { recursive: true });
  writeFileSync(join(h, ".claude/CLAUDE.md"), "# My Claude rules\nBe brief.\n");
  mkdirSync(join(h, ".config/opencode"), { recursive: true });
  writeFileSync(join(h, ".config/opencode/AGENTS.md"), "# OpenCode rules\n");
  mkdirSync(join(h, ".cursor"), { recursive: true });
  writeFileSync(join(h, ".cursor/mcp.json"), "{}"); // cursor present, rules file absent
  return h;
}

test("T10: injects report rules into every present agent, preserves user text", (t) => {
  const h = fixture();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const res = injectRules({ home: h });
  const by = Object.fromEntries(res.map((r) => [r.agent, r]));

  assert.equal(by["claude-code"].status, "rules-updated");
  assert.equal(by["opencode"].status, "rules-updated");
  assert.equal(by["cursor"].status, "rules-created");
  assert.equal(by["codex"].status, "absent");

  const claude = readFileSync(join(h, ".claude/CLAUDE.md"), "utf8");
  assert.match(claude, /# My Claude rules/);
  assert.match(claude, /Be brief\./, "user content preserved");
  assert.ok(claude.includes(REPORT_TOKEN), "report format present");
  assert.ok(claude.includes(MANAGED_START) && claude.includes(MANAGED_END));

  const cursor = readFileSync(join(h, ".cursor/rules/agentmesh.mdc"), "utf8");
  assert.match(cursor, /alwaysApply: true/, "cursor frontmatter added on create");
  assert.ok(cursor.includes(REPORT_TOKEN));

  const oc = readFileSync(join(h, ".config/opencode/AGENTS.md"), "utf8");
  assert.ok(oc.includes(REPORT_TOKEN));
});

test("T10: absent agent gets NO rules file (no ~/AGENTS.md for missing Codex)", (t) => {
  const h = fixture();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  injectRules({ home: h });
  assert.equal(existsSync(join(h, "AGENTS.md")), false, "codex rules file not created");
  assert.equal(existsSync(join(h, ".gemini/GEMINI.md")), false);
});

test("T10: idempotent — second injection changes nothing, one block only", (t) => {
  const h = fixture();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  injectRules({ home: h });
  const first = readFileSync(join(h, ".claude/CLAUDE.md"), "utf8");
  injectRules({ home: h });
  const second = readFileSync(join(h, ".claude/CLAUDE.md"), "utf8");
  assert.equal(first, second);
  assert.equal(second.split(MANAGED_START).length - 1, 1, "exactly one managed block");
  assert.equal(second.split(REPORT_TOKEN).length - 1, 1, "report token once");
});

test("T10: managed block can be updated in place without duplication", () => {
  const old = `before\n${MANAGED_START}\nold rules v1\n${MANAGED_END}\nafter`;
  const next = injectIntoContent(old, renderManagedBlock());
  assert.match(next, /before/);
  assert.match(next, /after/);
  assert.ok(next.includes(REPORT_TOKEN));
  assert.equal(next.split(MANAGED_START).length - 1, 1);
  assert.ok(!next.includes("old rules v1"), "old block replaced");
});

test("T10: original rules content is snapshotted for uninstall (N-3)", (t) => {
  const h = fixture();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  injectRules({ home: h });
  const m = loadManifest(h);
  assert.equal(m.files[".claude/CLAUDE.md"].existed, true);
  assert.match(m.files[".claude/CLAUDE.md"].content, /Be brief\./);
  assert.equal(m.files[".cursor/rules/agentmesh.mdc"].existed, false, "new file recorded as absent-before");
});
