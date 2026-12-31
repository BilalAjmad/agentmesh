import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateReport, extractLastAssistantText } from "../src/hook-stop.js";
import { registerStopHook } from "../src/hooks.js";
import { loadManifest } from "../src/installer.js";
import { REPORT_TOKEN, REPORT_END_TOKEN } from "../src/report-format.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOOK = join(ROOT, "src", "hook-stop.js");

function tmpHome() {
  return mkdtempSync(join(tmpdir(), "agentmesh-hook-"));
}

function transcript(home, assistantText) {
  const p = join(home, "transcript.jsonl");
  const lines = [
    JSON.stringify({ type: "user", message: { role: "user", content: "what skills exist?" } }),
    JSON.stringify({
      type: "assistant",
      message: { role: "assistant", content: [{ type: "text", text: assistantText }] },
    }),
  ];
  writeFileSync(p, lines.join("\n"));
  return p;
}

const VALID_REPORT = `Here is the answer.

${REPORT_TOKEN}
retrieval_calls: 1
used_item_ids: 3
claims:
- claim: "demo-skill exists" | evidence_item_id: 3
${REPORT_END_TOKEN}`;

test("T11: evaluateReport accepts a complete block, rejects missing/malformed", () => {
  assert.equal(evaluateReport("just an answer").ok, false);
  assert.equal(evaluateReport(`${REPORT_TOKEN}\nretrieval_calls: 0`).ok, false, "no end token");
  assert.equal(
    evaluateReport(`${REPORT_TOKEN}\nretrieval_calls: many\n${REPORT_END_TOKEN}`).ok,
    false,
    "bad integer"
  );
  assert.equal(
    evaluateReport(`${REPORT_TOKEN}\nretrieval_calls: 0\nclaims: nothing\n${REPORT_END_TOKEN}`).ok,
    false,
    "bad claims section"
  );
  const good = evaluateReport(VALID_REPORT);
  assert.equal(good.ok, true);
  assert.equal(good.retrievalCalls, 1);
});

test("T11: extractLastAssistantText reads the last assistant text block", (t) => {
  const h = tmpHome();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const p = transcript(h, "final answer text");
  assert.equal(extractLastAssistantText(p), "final answer text");
  assert.equal(extractLastAssistantText(join(h, "missing.jsonl")), "");
});

test("T11: hook exits 2 (block) when final message lacks the report", (t) => {
  const h = tmpHome();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const tp = transcript(h, "I found some skills but wrote no report.");
  const run = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ transcript_path: tp }),
    encoding: "utf8",
  });
  assert.equal(run.status, 2, `expected block, got ${run.status}: ${run.stderr}`);
  assert.match(run.stderr, /AGENTMESH-USAGE-REPORT/);
});

test("T11: hook exits 0 when the report is present and valid", (t) => {
  const h = tmpHome();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const tp = transcript(h, VALID_REPORT);
  const run = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ transcript_path: tp }),
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr);
});

test("T11: loop guard — stop_hook_active=true never blocks again", (t) => {
  const h = tmpHome();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const tp = transcript(h, "still no report");
  const run = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ transcript_path: tp, stop_hook_active: true }),
    encoding: "utf8",
  });
  assert.equal(run.status, 0);
});

test("T11: registerStopHook merges into settings, preserves hooks, idempotent", (t) => {
  const h = tmpHome();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  mkdirSync(join(h, ".claude"), { recursive: true });
  writeFileSync(
    join(h, ".claude/settings.json"),
    JSON.stringify({
      model: "sonnet",
      hooks: { Stop: [{ hooks: [{ type: "command", command: "echo other-hook" }] }] },
    })
  );

  const reg = registerStopHook({ home: h, hookScriptPath: HOOK });
  assert.match(reg.command, /hook-stop\.js/);

  const settings = JSON.parse(readFileSync(join(h, ".claude/settings.json"), "utf8"));
  assert.equal(settings.model, "sonnet", "unrelated setting preserved");
  const allCommands = JSON.stringify(settings.hooks.Stop);
  assert.match(allCommands, /echo other-hook/, "existing Stop hook preserved");
  assert.match(allCommands, /hook-stop\.js/);

  // second registration must not duplicate
  registerStopHook({ home: h, hookScriptPath: HOOK });
  const again = JSON.parse(readFileSync(join(h, ".claude/settings.json"), "utf8"));
  const agentmeshHooks = again.hooks.Stop.flatMap((g) => g.hooks).filter((x) =>
    x.command.includes("hook-stop.js")
  );
  assert.equal(agentmeshHooks.length, 1, "exactly one agentmesh hook command");

  // original settings snapshotted for uninstall
  const m = loadManifest(h);
  assert.match(m.files[".claude/settings.json"].content, /echo other-hook/);
});

test("T11: registerStopHook creates settings.json when absent", (t) => {
  const h = tmpHome();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  registerStopHook({ home: h, hookScriptPath: HOOK });
  const settings = JSON.parse(readFileSync(join(h, ".claude/settings.json"), "utf8"));
  assert.ok(settings.hooks.Stop[0].hooks[0].command.includes("hook-stop.js"));
});
