import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { install, coverageTable, loadManifest } from "../src/installer.js";

function home() {
  const h = mkdtempSync(join(tmpdir(), "agentmesh-inst-"));
  mkdirSync(join(h, ".claude"), { recursive: true });
  writeFileSync(join(h, ".claude/CLAUDE.md"), "# claude rules");
  writeFileSync(join(h, ".claude.json"), JSON.stringify({ mcpServers: { pw: { command: "pw" } }, theme: "dark" }));
  mkdirSync(join(h, ".config/opencode"), { recursive: true });
  writeFileSync(join(h, ".config/opencode/AGENTS.md"), "# opencode rules");
  writeFileSync(join(h, ".config/opencode/opencode.json"), JSON.stringify({ mcp: { existing: { type: "local", command: "ex" } } }));
  mkdirSync(join(h, ".cursor"), { recursive: true });
  writeFileSync(join(h, ".cursor/mcp.json"), "{}");
  return h;
}

test("T7: install detects, injects, and reports per agent", (t) => {
  const h = home();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const results = install({ home: h, serverJs: "C:/agentmesh/src/mcp-server.js" });
  const by = Object.fromEntries(results.map((r) => [r.agent, r]));
  assert.equal(by["claude-code"].status, "mcp-injected");
  assert.equal(by["opencode"].status, "mcp-injected");
  assert.equal(by["cursor"].status, "mcp-injected");
  assert.equal(by["codex"].status, "absent");
  assert.equal(by["gemini-cli"].status, "absent");
  // claude config got the agentmesh entry alongside the user's playwright
  const cc = JSON.parse(readFileSync(join(h, ".claude.json"), "utf8"));
  assert.ok(cc.mcpServers.agentmesh, "agentmesh injected");
  assert.ok(cc.mcpServers.pw, "user server preserved");
  // opencode nested mcp preserved (V2 mcp.servers + any direct entries)
  const oc = JSON.parse(readFileSync(join(h, ".config/opencode/opencode.json"), "utf8"));
  assert.ok(oc.mcp.existing, "opencode existing mcp key preserved");
  assert.ok(oc.mcp.servers.agentmesh, "opencode agentmesh injected under mcp.servers");
});

test("T7: idempotent — 2nd install run produces identical configs (verify step)", (t) => {
  const h = home();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  install({ home: h, serverJs: "C:/agentmesh/src/mcp-server.js" });
  const first = readFileSync(join(h, ".claude.json"), "utf8");
  const firstCursor = readFileSync(join(h, ".cursor/mcp.json"), "utf8");
  install({ home: h, serverJs: "C:/agentmesh/src/mcp-server.js" });
  const second = readFileSync(join(h, ".claude.json"), "utf8");
  const secondCursor = readFileSync(join(h, ".cursor/mcp.json"), "utf8");
  assert.equal(first, second, "claude config identical after 2nd run");
  assert.equal(firstCursor, secondCursor, "cursor config identical after 2nd run");
  // and only ONE agentmesh key, not duplicated
  const parsed = JSON.parse(second);
  assert.equal(Object.keys(parsed.mcpServers).filter((k) => k === "agentmesh").length, 1);
});

test("T7: pre-install configs are snapshotted into manifest (N-3 backup)", (t) => {
  const h = home();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  install({ home: h, serverJs: "C:/agentmesh/src/mcp-server.js" });
  const m = loadManifest(h);
  assert.equal(m.files[".claude.json"].existed, true);
  assert.equal(JSON.parse(m.files[".claude.json"].content).theme, "dark", "original content captured");
  assert.equal(m.files[".config/opencode/opencode.json"].existed, true);
  assert.equal(m.files[".cursor/mcp.json"].existed, true);
  // rules files were NOT modified by install (T10 does that later) — snapshot only
  assert.equal(readFileSync(join(h, ".claude/CLAUDE.md"), "utf8"), "# claude rules");
});

test("T7: codex TOML gets a managed mcp_servers block, idempotent and non-destructive", (t) => {
  const h = home();
  mkdirSync(join(h, ".codex"), { recursive: true });
  const tomlPath = join(h, ".codex/config.toml");
  writeFileSync(tomlPath, '[mcp_servers.existing]\ncommand = "x"\n');
  t.after(() => rmSync(h, { recursive: true, force: true }));

  const res = install({ home: h, serverJs: "C:/agentmesh/src/mcp-server.js" });
  const codex = res.find((r) => r.agent === "codex");
  assert.equal(codex.status, "mcp-injected");

  const first = readFileSync(tomlPath, "utf8");
  assert.match(first, /\[mcp_servers\.agentmesh\]/);
  assert.match(first, /--agent/);
  assert.match(first, /\[mcp_servers\.existing\]/, "existing codex server preserved");

  install({ home: h, serverJs: "C:/agentmesh/src/mcp-server.js" });
  const second = readFileSync(tomlPath, "utf8");
  assert.equal(first, second, "second run leaves TOML byte-identical");
  assert.equal((second.match(/\[mcp_servers\.agentmesh\]/g) ?? []).length, 1);
});

test("T7: coverage table reports honest enforcement depth (FR-10)", (t) => {
  const h = home();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const results = install({ home: h, serverJs: "C:/agentmesh/src/mcp-server.js" });
  const table = coverageTable(results);
  assert.match(table, /\| claude-code \| HOOK \(output-verifiable\) \| memory wired \|/);
  assert.match(table, /\| opencode \| RULES \(instruction-only\) \| memory wired \|/);
  assert.match(table, /\| gemini-cli \| not installed \| — \|/);
  assert.ok(!table.includes("100%"), "never claims 100% coverage");
});
