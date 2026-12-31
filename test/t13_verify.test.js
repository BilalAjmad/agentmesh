import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openMemory, upsertItem } from "../src/memory-core.js";
import { logRetrieval } from "../src/telemetry.js";
import { verifyReport } from "../src/verify.js";
import { REPORT_TOKEN, REPORT_END_TOKEN } from "../src/report-format.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOOK = join(ROOT, "src", "hook-stop.js");

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "agentmesh-t13-"));
  const dbPath = join(dir, "m.db");
  const db = openMemory(dbPath);
  upsertItem(db, { kind: "skill", name: "alpha", path: "/skills/alpha/SKILL.md" });
  const itemId = db.prepare("SELECT id FROM items WHERE name='alpha'").get().id;
  // The agent really retrieved item 1 this turn.
  logRetrieval(db, { agent: "claude-code", tool: "memory_search", query: "alpha", itemIds: [itemId] });
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir, dbPath, db, itemId };
}

function report({ calls = 1, used = "1", claims = [`- claim: "alpha exists" | evidence_item_id: 1`] } = {}) {
  return `Answer text.

${REPORT_TOKEN}
retrieval_calls: ${calls}
used_item_ids: ${used}
claims:
${claims.join("\n")}
${REPORT_END_TOKEN}`;
}

test("T13: honest report citing a retrieved id passes and is stored verified", (t) => {
  const { db, itemId } = setup(t);
  const text = report({ used: String(itemId), claims: [`- claim: "alpha exists" | evidence_item_id: ${itemId}`] });
  const v = verifyReport(db, { agent: "claude-code", text });
  assert.equal(v.ok, true, JSON.stringify(v.violations));
  const claimRow = db.prepare("SELECT verified FROM claims ORDER BY id DESC LIMIT 1").get();
  assert.equal(claimRow.verified, 1);
});

test("T13: lying report citing a never-retrieved id FAILS and writes audit", (t) => {
  const { db } = setup(t);
  const text = report({
    used: "999",
    claims: [`- claim: "secret skill exists" | evidence_item_id: 999`],
  });
  const v = verifyReport(db, { agent: "claude-code", text });
  assert.equal(v.ok, false);
  assert.match(v.violations.join(" "), /never retrieved/);
  assert.match(v.violations.join(" "), /999/);

  const claimRow = db.prepare("SELECT verified FROM claims ORDER BY id DESC LIMIT 1").get();
  assert.equal(claimRow.verified, 0, "lie recorded as unverified claim");
  const audits = db.prepare("SELECT detail FROM audit WHERE event='claim_violation'").all();
  assert.ok(audits.length >= 1, "violation audited");
  assert.match(audits[0].detail, /999/);
});

test("T13: used_item_id not in retrieval log is a violation", (t) => {
  const { db, itemId } = setup(t);
  const noneReport = `${REPORT_TOKEN}
retrieval_calls: 1
used_item_ids: ${itemId}, 42
claims: NONE
${REPORT_END_TOKEN}`;
  const v = verifyReport(db, { agent: "claude-code", text: noneReport });
  assert.equal(v.ok, false);
  assert.match(v.violations.join(" "), /used_item_id 42/);
});

test("T13: retrieval_calls 0 with cited items is contradictory", (t) => {
  const { db, itemId } = setup(t);
  const text = report({
    calls: 0,
    used: String(itemId),
    claims: [`- claim: "x" | evidence_item_id: ${itemId}`],
  });
  const v = verifyReport(db, { agent: "claude-code", text });
  assert.equal(v.ok, false);
  assert.match(v.violations.join(" "), /retrieval_calls: 0/);
});

test("T13: explicit NONE evidence is allowed (unverified claim, not a lie)", (t) => {
  const { db } = setup(t);
  const text = `${REPORT_TOKEN}
retrieval_calls: 0
used_item_ids: NONE
claims:
- claim: "some machine has Docker" | evidence_item_id: NONE
${REPORT_END_TOKEN}`;
  const v = verifyReport(db, { agent: "claude-code", text });
  assert.equal(v.ok, true, JSON.stringify(v.violations));
});

test("T13 e2e: stop hook blocks a lying report (exit 2) and accepts honest one", (t) => {
  const { dir, dbPath, itemId } = setup(t);

  const lyingTranscript = join(dir, "lie.jsonl");
  writeFileSync(
    lyingTranscript,
    JSON.stringify({
      type: "assistant",
      message: {
        content: [
          {
            type: "text",
            text: report({ used: "999", claims: [`- claim: "fake" | evidence_item_id: 999`] }),
          },
        ],
      },
    })
  );
  const blocked = spawnSync(
    process.execPath,
    [HOOK, "--db", dbPath, "--agent", "claude-code"],
    { input: JSON.stringify({ transcript_path: lyingTranscript }), encoding: "utf8" }
  );
  assert.equal(blocked.status, 2, `stderr: ${blocked.stderr}`);
  assert.match(blocked.stderr, /never retrieved/);

  const honestTranscript = join(dir, "honest.jsonl");
  writeFileSync(
    honestTranscript,
    JSON.stringify({
      type: "assistant",
      message: {
        content: [
          {
            type: "text",
            text: report({
              used: String(itemId),
              claims: [`- claim: "alpha exists" | evidence_item_id: ${itemId}`],
            }),
          },
        ],
      },
    })
  );
  const passed = spawnSync(
    process.execPath,
    [HOOK, "--db", dbPath, "--agent", "claude-code"],
    { input: JSON.stringify({ transcript_path: honestTranscript }), encoding: "utf8" }
  );
  assert.equal(passed.status, 0, `stderr: ${passed.stderr}`);
});
