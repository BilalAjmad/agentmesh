import { createInterface } from "node:readline";
import { openMemory, searchItems, listItems, counts, KINDS } from "./memory-core.js";
import { scan } from "./scanner.js";
import { defaultDbPath } from "./paths.js";
import { logRetrieval } from "./telemetry.js";

// Minimal MCP stdio server (JSON-RPC 2.0). shortcut: hand-rolled protocol, no SDK dep;
// upgrade to @modelcontextprotocol/sdk if streaming/roots support is ever needed.

const TOOLS = [
  {
    name: "memory_search",
    description:
      "Search the local unified memory of this device's AI assets (skills, repos, MCP configs, tools, agent configs). Returns matching items with paths.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Free-text query (name, path or meta)" },
        kind: { type: "string", enum: [...KINDS], description: "Optional filter by category" },
      },
      required: ["query"],
    },
  },
  {
    name: "memory_inventory",
    description: "Count of every indexed category on this device (what agentmesh has scanned).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "memory_rescan",
    description: "Re-run the device scan and update the index. Returns new counts.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "memory_list",
    description: "List items of one category (kind), or all if omitted.",
    inputSchema: {
      type: "object",
      properties: { kind: { type: "string", enum: [...KINDS] } },
    },
  },
];

export function createHandler(db, { agent = "mcp-client" } = {}) {
  return function handle(msg) {
    const { id, method, params } = msg;
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: params?.protocolVersion ?? "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "agentmesh-memory", version: "0.0.1" },
        },
      };
    }
    if (method === "tools/list") return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    if (method === "notifications/initialized" || method === "notifications/cancelled") return null;
    if (method === "tools/call") {
      try {
        const result = callTool(db, params.name, params.arguments ?? {}, agent);
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] } };
      } catch (err) {
        return { jsonrpc: "2.0", id, error: { code: -32603, message: String(err.message ?? err) } };
      }
    }
    if (method === "ping") return { jsonrpc: "2.0", id, result: {} };
    return { jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } };
  };
}

export function callTool(db, name, args, agent) {
  let result;
  let itemIds = [];
  const query = args?.query ?? "";

  if (name === "memory_search") {
    const rows = searchItems(db, args.query);
    const filtered = args.kind ? rows.filter((r) => r.kind === args.kind) : rows;
    const top = filtered.slice(0, 20);
    itemIds = top.map((r) => r.id);
    result = { count: filtered.length, items: top };
  } else if (name === "memory_inventory") {
    result = counts(db);
  } else if (name === "memory_rescan") {
    for (const it of scan({})) {
      db.prepare(
        `INSERT INTO items (kind, name, path, meta) VALUES (?, ?, ?, ?)
         ON CONFLICT (kind, path) DO UPDATE SET last_seen = datetime('now')`
      ).run(it.kind, it.name, it.path, JSON.stringify(it.meta));
    }
    db.prepare("INSERT INTO audit (event, detail) VALUES ('rescan', '')").run();
    result = counts(db);
  } else if (name === "memory_list") {
    const rows = listItems(db, args.kind);
    itemIds = rows.slice(0, 200).map((r) => r.id);
    result = rows;
  } else {
    throw new Error(`unknown tool: ${name}`);
  }

  // One telemetry row per memory call (T12); T13 cross-checks reports against it.
  logRetrieval(db, { agent, tool: name, query, itemIds });
  return result;
}

// ---- stdio transport ----

export function serve(dbPath, agent) {
  const db = openMemory(dbPath);
  const handle = createHandler(db, { agent });
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      return;
    }
    const res = handle(msg);
    if (res) process.stdout.write(JSON.stringify(res) + "\n");
  });
  return db;
}

if (process.argv[1] && process.argv[1].endsWith("mcp-server.js")) {
  // Supports: node mcp-server.js [dbPath] [--db p] [--agent name]
  const argv = process.argv.slice(2);
  let dbPath;
  let agent;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--db") dbPath = argv[++i];
    else if (argv[i] === "--agent") agent = argv[++i];
    else if (!argv[i].startsWith("--") && !dbPath) dbPath = argv[i];
  }
  serve(dbPath ?? defaultDbPath(), agent ?? "unknown-agent");
}
