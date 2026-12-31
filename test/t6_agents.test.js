import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectInstalled, mcpEntry, mergeMcpConfig, mergeCodexToml, serverCommand, isWired, ADAPTERS } from "../src/agents.js";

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
  assert.equal(mcpEntry("mcp-servers", cmd).mcpServers.agentmesh.command, "node");
  assert.deepEqual(mcpEntry("mcp-servers", cmd).mcpServers.agentmesh.args, [
    "C:/agentmesh/src/mcp-server.js",
  ]);
  assert.equal(mcpEntry("codex-toml", cmd), null);
  const oc = mcpEntry("opencode", cmd).mcp.servers.agentmesh;
  assert.equal(oc.type, "local");
  assert.deepEqual(oc.command, cmd, "opencode takes the full command array");
  assert.equal(mcpEntry("mcp-servers", cmd).mcpServers.agentmesh.command, "node");
  assert.throws(() => mcpEntry("nope", cmd), /unknown mcp shape/);
});

test("T6: every registered adapter maps to a shape mcpEntry understands", () => {
  const cmd = ["node", "srv.js"];
  for (const a of ADAPTERS) {
    if (a.mcpConfig.shape === "codex-toml") {
      assert.equal(mcpEntry(a.mcpConfig.shape, cmd), null);
    } else {
      assert.ok(mcpEntry(a.mcpConfig.shape, cmd), `${a.name} shape ${a.mcpConfig.shape}`);
    }
  }
});

test("T6: mergeMcpConfig preserves existing user keys (never destroys config)", (t) => {
  const h = home();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const cfg = join(h, ".claude.json");
  writeFileSync(cfg, JSON.stringify({ mcpServers: { playwright: { command: "pw" } }, theme: "dark" }));
  const res = mergeMcpConfig(cfg, "mcp-servers", ["node", "server.js"]);
  assert.equal(res.written, true);
  const after = JSON.parse(readFileSync(cfg, "utf8"));
  assert.equal(after.theme, "dark", "user key survived");
  assert.deepEqual(Object.keys(after.mcpServers).sort(), ["agentmesh", "playwright"]);
});

test("T6: opencode merge nests under mcp.servers and keeps V1 direct entries", (t) => {
  const h = home();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const cfg = join(h, "opencode.json");
  writeFileSync(
    cfg,
    JSON.stringify({
      mcp: {
        blender: { type: "local", command: ["uvx", "blender"] },
        servers: { intent: { type: "local", command: ["x"] } },
      },
    })
  );
  mergeMcpConfig(cfg, "opencode", ["node", "server.js"]);
  const after = JSON.parse(readFileSync(cfg, "utf8"));
  assert.ok(after.mcp.blender, "V1 direct mcp entry preserved");
  assert.ok(after.mcp.servers.intent, "existing mcp.servers preserved");
  assert.ok(after.mcp.servers.agentmesh, "agentmesh added under mcp.servers");
  assert.deepEqual(after.mcp.servers.agentmesh.command, ["node", "server.js"]);
});

test("T6: corrupt config is backed up, not overwritten (N-3)", (t) => {
  const h = home();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const cfg = join(h, ".cursor/mcp.json");
  mkdirSync(join(h, ".cursor"), { recursive: true });
  writeFileSync(cfg, "{not json!!");
  const res = mergeMcpConfig(cfg, "mcp-servers", ["node", "server.js"]);
  assert.equal(res.written, true);
  assert.ok(existsSync(cfg + ".agentmesh-backup"), "backup created");
  assert.equal(readFileSync(cfg + ".agentmesh-backup", "utf8"), "{not json!!");
  assert.equal(JSON.parse(readFileSync(cfg, "utf8")).mcpServers.agentmesh.command, "node");
});

test("T6: isWired inspects the real config entry per shape", (t) => {
  const h = home();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const claude = ADAPTERS.find((a) => a.name === "claude-code");
  const codex = ADAPTERS.find((a) => a.name === "codex");
  const opencode = ADAPTERS.find((a) => a.name === "opencode");

  assert.equal(isWired(claude, h), false, "missing config = not wired");

  const ccPath = join(h, ".claude.json");
  writeFileSync(ccPath, JSON.stringify({ mcpServers: { other: {} } }));
  assert.equal(isWired(claude, h), false, "agentmesh absent = not wired");
  mergeMcpConfig(ccPath, "mcp-servers", ["node", "s.js"]);
  assert.equal(isWired(claude, h), true);

  mkdirSync(join(h, ".codex"), { recursive: true });
  const tomPath = join(h, ".codex/config.toml");
  writeFileSync(tomPath, "[mcp_servers.x]\n");
  assert.equal(isWired(codex, h), false);
  mergeCodexToml(tomPath, ["node", "s.js"]);
  assert.equal(isWired(codex, h), true);

  mkdirSync(join(h, ".config/opencode"), { recursive: true });
  const ocPath = join(h, ".config/opencode/opencode.json");
  writeFileSync(ocPath, JSON.stringify({ mcp: { servers: {} } }));
  assert.equal(isWired(opencode, h), false);
  mergeMcpConfig(ocPath, "opencode", ["node", "s.js"]);
  assert.equal(isWired(opencode, h), true);
});

test("T6: serverCommand uses current node binary", () => {
  assert.equal(serverCommand("/x/mcp-server.js")[0], process.execPath);
});

test("T6: mergeCodexToml escapes Windows paths and refuses an unmanaged duplicate", (t) => {
  const h = home();
  t.after(() => rmSync(h, { recursive: true, force: true }));
  const cfg = join(h, "config.toml");
  mergeCodexToml(cfg, ["C:\\Program Files\\nodejs\\node.exe", "C:\\agentmesh\\s.js", "--agent", "codex"]);
  const text = readFileSync(cfg, "utf8");
  assert.match(text, /command = "C:\\\\Program Files\\\\nodejs\\\\node\.exe"/, "backslashes escaped for TOML");
  assert.match(text, /\[mcp_servers\.agentmesh\]/);
  // second call replaces the managed block, never duplicates
  mergeCodexToml(cfg, ["node", "s.js"]);
  assert.equal((readFileSync(cfg, "utf8").match(/\[mcp_servers\.agentmesh\]/g) ?? []).length, 1);
  // an unmanaged pre-existing table is left alone
  const cfg2 = join(h, "config2.toml");
  writeFileSync(cfg2, "[mcp_servers.agentmesh]\ncommand = 'custom'\n");
  const res = mergeCodexToml(cfg2, ["node", "s.js"]);
  assert.equal(res.written, false);
  assert.equal(res.reason, "unmanaged-entry-exists");
  assert.match(readFileSync(cfg2, "utf8"), /custom/);
});
