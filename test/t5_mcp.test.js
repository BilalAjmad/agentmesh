import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openMemory, upsertItem } from "../src/memory-core.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SERVER = join(ROOT, "src", "mcp-server.js");

function rpc(child, msg) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout waiting for response")), 5000);
    const onLine = (line) => {
      const t = line.trim();
      if (!t) return;
      let res;
      try {
        res = JSON.parse(t);
      } catch {
        return;
      }
      if (res.id === msg.id) {
        clearTimeout(timer);
        child.stdout.off("data", onData);
        resolve(res);
      }
    };
    const onData = (buf) => buf.toString().split("\n").forEach(onLine);
    child.stdout.on("data", onData);
    child.stdin.write(JSON.stringify(msg) + "\n");
  });
}

function startServer(dbPath) {
  const child = spawn(process.execPath, [SERVER, dbPath], { stdio: ["pipe", "pipe", "pipe"] });
  return child;
}

// Windows locks the sqlite file until the child fully exits.
function stopServer(child) {
  return new Promise((resolve) => {
    child.once("exit", resolve);
    child.kill();
  });
}

test("T5: MCP server completes real stdio handshake and serves tools", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agentmesh-mcp-"));
  const dbPath = join(dir, "memory.db");
  const seed = openMemory(dbPath);
  upsertItem(seed, { kind: "skill", name: "ui-craft", path: "/skills/ui-craft" });
  upsertItem(seed, { kind: "tool", name: "gh", path: "/bin/gh" });
  seed.close();

  const child = startServer(dbPath);
  t.after(async () => {
    await stopServer(child);
    rmSync(dir, { recursive: true, force: true });
  });

  const init = await rpc(child, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } },
  });
  assert.equal(init.result.serverInfo.name, "agentmesh-memory");
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");

  const list = await rpc(child, { jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.deepEqual(
    list.result.tools.map((x) => x.name).sort(),
    ["memory_inventory", "memory_list", "memory_rescan", "memory_search"]
  );

  const inv = await rpc(child, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "memory_inventory", arguments: {} } });
  assert.equal(JSON.parse(inv.result.content[0].text).skill, 1);

  const search = await rpc(child, {
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "memory_search", arguments: { query: "ui-craft" } },
  });
  const payload = JSON.parse(search.result.content[0].text);
  assert.equal(payload.count, 1);
  assert.equal(payload.items[0].name, "ui-craft");

  // telemetry: every memory call is logged for later claim verification (T12)
  const db = openMemory(dbPath);
  const rows = db.prepare("SELECT tool, query FROM retrieval_log ORDER BY id").all();
  assert.equal(rows.length, 2, "inventory + search each logged");
  assert.equal(rows.find((r) => r.tool === "memory_search").query, "ui-craft");
  db.close();
});

test("T5: unknown method returns -32601, unknown tool returns error not crash", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agentmesh-mcp2-"));
  const child = startServer(join(dir, "memory.db"));
  t.after(async () => {
    await stopServer(child);
    rmSync(dir, { recursive: true, force: true });
  });
  await rpc(child, { jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
  const bad = await rpc(child, { jsonrpc: "2.0", id: 2, method: "no/such/method" });
  assert.equal(bad.error.code, -32601);
  const badTool = await rpc(child, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "nope", arguments: {} } });
  assert.equal(badTool.error.code, -32603);
  assert.match(badTool.error.message, /unknown tool/);
});
