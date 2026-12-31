#!/usr/bin/env node
import { homedir } from "node:os";
import { existsSync } from "node:fs";
import { runSetup, formatSetupReport } from "./setup.js";
import { openMemory, counts } from "./memory-core.js";
import { seedMemory } from "./seed.js";
import { createWatcher } from "./watcher.js";
import { detectInstalled, isWired } from "./agents.js";
import { coverageTable } from "./installer.js";
import { dbPathForHome } from "./paths.js";

const HELP = `agentmesh — one install into every local AI agent, one shared device memory

Usage:
  agentmesh install [--home DIR] [--db FILE]   Detect agents, wire MCP + rules + hook, seed memory
  agentmesh seed    [--home DIR] [--db FILE]  Re-run the device scan into memory
  agentmesh status  [--home DIR] [--db FILE]  Show coverage table and memory counts
  agentmesh watch   [--home DIR] [--db FILE]  Watch config/skill dirs and auto-index changes
  agentmesh uninstall [--home DIR] [--purge-data]  Restore backups, remove wiring (--purge-data deletes memory DB)
  agentmesh --help | --version

All commands default to the real home directory and ~/.agentmesh/memory.db.
`;

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--home") opts.home = rest[++i];
    else if (rest[i] === "--db") opts.db = rest[++i];
    else if (rest[i] === "--purge-data") opts.purgeData = true;
  }
  return { command, opts };
}

function resolve(opts) {
  const home = opts.home ?? homedir();
  const dbPath = opts.db ?? process.env.AGENTMESH_DB ?? dbPathForHome(home);
  return { home, dbPath };
}

function status(home, dbPath) {
  const agents = detectInstalled(home).map((a) => ({
    agent: a.name,
    status: !a.present ? "absent" : isWired(a, home) ? "mcp-injected" : "detected-unwired",
    enforcement: a.enforcement,
  }));
  console.log("Agent coverage:");
  console.log(coverageTable(agents));
  console.log("");
  if (!existsSync(dbPath)) {
    console.log(`Memory: not seeded yet (${dbPath}). Run: agentmesh install`);
    return;
  }
  const db = openMemory(dbPath);
  try {
    const c = counts(db);
    const events = db.prepare("SELECT COUNT(*) n FROM retrieval_log").get().n;
    const claims = db
      .prepare("SELECT verified, COUNT(*) n FROM claims GROUP BY verified")
      .all();
    console.log("Memory counts:", Object.entries(c).map(([k, v]) => `${k}=${v}`).join(", ") || "(empty)");
    console.log(`Retrieval events: ${events}`);
    if (claims.length) {
      console.log(
        "Claims:",
        claims.map((r) => `${r.verified === 1 ? "verified" : r.verified === 0 ? "violations" : "unchecked"}=${r.n}`).join(", ")
      );
    }
    console.log(`Database: ${dbPath}`);
  } finally {
    db.close();
  }
}

async function main() {
  const { command, opts } = parseArgs(process.argv.slice(2));
  const { home, dbPath } = resolve(opts);

  if (!command || command === "--help" || command === "-h" || command === "help") {
    process.stdout.write(HELP);
    return;
  }
  if (command === "--version" || command === "-v") {
    console.log("0.0.1");
    return;
  }

  if (command === "install") {
    const setup = runSetup({ home });
    console.log(formatSetupReport(setup));
    return;
  }

  if (command === "seed") {
    const db = openMemory(dbPath);
    try {
      const r = seedMemory(db, { home });
      console.log(`Seeded ${r.scanned} items:`, r.counts);
    } finally {
      db.close();
    }
    return;
  }

  if (command === "status") {
    status(home, dbPath);
    return;
  }

  if (command === "watch") {
    const db = openMemory(dbPath);
    const watcher = createWatcher({ db, home });
    console.log(`Watching agent config/skill dirs under ${home} (db: ${dbPath}). Ctrl+C to stop.`);
    const shutdown = () => {
      watcher.close();
      db.close();
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    return;
  }

  if (command === "uninstall") {
    const { uninstall } = await import("./uninstall.js");
    const result = uninstall({ home, purgeData: opts.purgeData === true });
    console.log("Uninstall complete. Restored files:");
    for (const f of result.restored) console.log(`  - ${f}`);
    if (result.removed.length) console.log("Removed:", result.removed.join(", "));
    if (result.warnings.length) {
      console.log("Warnings:");
      for (const w of result.warnings) console.log(`  ! ${w}`);
    }
    return;
  }

  console.error(`Unknown command: ${command}\n`);
  process.stdout.write(HELP);
  process.exitCode = 1;
}

main().catch((err) => {
  console.error("agentmesh failed:", err?.stack ?? err);
  process.exit(1);
});
