import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runSetup, formatSetupReport } from "../src/setup.js";
import { dbPathForHome } from "../src/paths.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CLI = join(ROOT, "src", "cli.js");

function fixture() {
  const h = mkdtempSync(join(tmpdir(), "agentmesh-t14-"));
  mkdirSync(join(h, ".claude"), { recursive: true });
  writeFileSync(join(h, ".claude/CLAUDE.md"), "# rules");
  writeFileSync(join(h, ".claude.json"), JSON.stringify({ mcpServers: { pw: { command: "pw" } } }));
  mkdirSync(join(h, ".config/opencode"), { recursive: true });
  writeFileSync(join(h, ".config/opencode/AGENTS.md"), "# oc");
  writeFileSync(join(h, ".config/opencode/opencode.json"), "{}");
  mkdirSync(join(h, ".cursor"), { recursive: true });
  writeFileSync(join(h, ".cursor/mcp.json"), "{}");
  return h;
}

test("T14: runSetup wires everything and returns a printable coverage table", (t) => {
  const h = fixture();
  t.after(() => rmSync(h, { recursive: true, force: true }));

  const s = runSetup({ home: h });
  const report = formatSetupReport(s);

  // table printed at install end with honest depths
  assert.match(report, /Coverage table/);
  assert.match(report, /\| claude-code \| HOOK \(output-verifiable\) \| memory wired \|/);
  assert.match(report, /\| opencode \| RULES \(instruction-only\) \| memory wired \|/);
  assert.match(report, /\| codex \| not installed \| — \|/);
  assert.ok(!/100% coverage/i.test(report));

  // hook registered and points at the same DB the MCP server uses
  const settings = JSON.parse(readFileSync(join(h, ".claude/settings.json"), "utf8"));
  const hookCmd = settings.hooks.Stop[0].hooks[0].command;
  assert.match(hookCmd, /hook-stop\.js/);
  assert.ok(hookCmd.includes(dbPathForHome(h)), "hook --db matches setup db");

  const cc = JSON.parse(readFileSync(join(h, ".claude.json"), "utf8"));
  const args = cc.mcpServers.agentmesh.args;
  const dbIdx = args.indexOf("--db");
  assert.ok(dbIdx >= 0, "--db flag present");
  assert.equal(args[dbIdx + 1], dbPathForHome(h), "--db points at setup db");
  assert.ok(args.includes("--agent"));

  // seed happened into that DB
  assert.ok(existsSync(dbPathForHome(h)));
  assert.ok(s.seedResult.scanned >= 6, "agent configs alone give 6 rows");
  assert.ok(s.seedResult.counts.agent_config >= 6);
});

test("T14: CLI `install` prints the coverage table and exits 0", (t) => {
  const h = fixture();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const env = { ...process.env };
  delete env.AGENTMESH_DB;

  const run = spawnSync(process.execPath, [CLI, "install", "--home", h], {
    encoding: "utf8",
    env,
    timeout: 60000,
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /AgentMesh setup complete/);
  assert.match(run.stdout, /\| Agent \| Enforcement depth \| Memory access \|/);
  assert.match(run.stdout, /claude-code/);
  assert.match(run.stdout, /HOOK \(output-verifiable\)/);
  assert.match(run.stdout, /Memory seeded/);
});

test("T14: CLI `status` prints coverage + memory counts after install", (t) => {
  const h = fixture();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const env = { ...process.env };
  delete env.AGENTMESH_DB;
  spawnSync(process.execPath, [CLI, "install", "--home", h], { encoding: "utf8", env });

  const run = spawnSync(process.execPath, [CLI, "status", "--home", h], {
    encoding: "utf8",
    env,
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /Agent coverage/);
  assert.match(run.stdout, /Memory counts/);
  assert.match(run.stdout, /agent_config=/);
  // regression: status must inspect real wiring, not just agent presence
  assert.match(run.stdout, /claude-code \| HOOK \(output-verifiable\) \| memory wired/);
  assert.match(run.stdout, /opencode \| RULES \(instruction-only\) \| memory wired/);
  assert.match(run.stdout, /cursor \| RULES \(instruction-only\) \| memory wired/);
});
