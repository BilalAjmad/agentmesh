import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectInstalled, mcpEntry, mergeMcpConfig, serverCommand } from "../src/agents.js";

function home() {
  return mkdtempSync(join(tmpdir(), "agentmesh-ag-"));
}

test("T6: detectInstalled marks presence per agent from real files", (t) => {
  const h = home();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  mkdirSync(join(h, ".claude"), { recursive: true });
  writeFileSync(join(h, ".claude/CLAUDE.md"), "");
  mkdirSync(join(h, ".cursor"), { recursive: true });
  writeFileSync(join(h, ".cursor/mcp.json"), "{}");
  const found = detectInstalled(h);
  const by = Object.fromEntries(found.map((f) => [f.name, f]));
  assert.equal(by["claude-code"].present, true);
  assert.equal(by["cursor"].present, true);
  assert.equal(by["codex"].present, false);
  assert.equal(by["gemini-cli"].present, false);
});

test("T6: every adapter has an enforcement level and rules file", () => {
  for (const a of detectInstalled(home())) {
    assert.ok(["hook", "rules"].includes(a.enforcement), `${a.name} enforcement`);
    assert.ok(a.rulesFile, `${a.name} rulesFile`);
    assert.ok(a.mcpConfig?.file, `${a.name} mcpConfig`);
  }
});

test("T6: mcpEntry produces each agent's own config shape", () => {
  const cmd = ["node", "C:/agentmesh/src/mcp-server.js"];
  assert.deepEqual(mcpEntry("claude-desktop", cmd).mcpServers.agentmesh.command, "node");
  assert.deepEqual(mcpEntry("flat", cmd).agentmesh.args, ["C:/agentmesh/src/mcp-server.js"]);
  assert.equal(mcpEntry("codex-toml", cmd), null);
  assert.equal(mcpEntry("opencode", cmd).mcp.agentmesh.type, "local");
  assert.equal(mcpEntry("gemini", cmd).mcpServers.agentmesh.command, "node");
  assert.throws(() => mcpEntry("nope", cmd), /unknown mcp shape/);
});

test("T6: mergeMcpConfig preserves existing user keys (never destroys config)", (t) => {
  const h = home();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const cfg = join(h, ".claude.json");
  writeFileSync(cfg, JSON.stringify({ mcpServers: { playwright: { command: "pw" } }, theme: "dark" }));
  const res = mergeMcpConfig(cfg, "claude-desktop", ["node", "server.js"]);
  assert.equal(res.written, true);
  const after = JSON.parse(readFileSync(cfg, "utf8"));
  assert.equal(after.theme, "dark", "user key survived");
  assert.deepEqual(Object.keys(after.mcpServers).sort(), ["agentmesh", "playwright"]);
});

test("T6: corrupt config is backed up, not overwritten (N-3)", (t) => {
  const h = home();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const cfg = join(h, ".cursor/mcp.json");
  mkdirSync(join(h, ".cursor"), { recursive: true });
  writeFileSync(cfg, "{not json!!");
  const res = mergeMcpConfig(cfg, "flat", ["node", "server.js"]);
  assert.equal(res.written, true);
  assert.ok(existsSync(cfg + ".agentmesh-backup"), "backup created");
  assert.equal(readFileSync(cfg + ".agentmesh-backup", "utf8"), "{not json!!");
  assert.equal(JSON.parse(readFileSync(cfg, "utf8")).agentmesh.command, "node");
});

test("T6: serverCommand uses current node binary", () => {
  assert.equal(serverCommand("/x/mcp-server.js")[0], process.execPath);
});
