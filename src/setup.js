import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { install, coverageTable } from "./installer.js";
import { injectRules } from "./rules.js";
import { registerStopHook } from "./hooks.js";
import { openMemory } from "./memory-core.js";
import { seedMemory } from "./seed.js";
import { dbPathForHome } from "./paths.js";

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
export const HOOK_SCRIPT = join(SRC_DIR, "hook-stop.js");
export const SERVER_SCRIPT = join(SRC_DIR, "mcp-server.js");

/**
 * Full one-command setup, composed from the individually tested pieces:
 *   MCP configs -> rules injection -> stop hook -> initial seed.
 * Returns every result plus the coverage table the CLI prints (T14).
 */
export function runSetup({ home, seed = true } = {}) {
  const dbPath = dbPathForHome(home);

  const installResults = install({ home, serverJs: SERVER_SCRIPT });
  const rulesResults = injectRules({ home });

  const hookResults = [];
  const claude = installResults.find((r) => r.agent === "claude-code");
  if (claude && claude.status !== "absent") {
    hookResults.push(
      registerStopHook({ home, hookScriptPath: HOOK_SCRIPT, dbPath, agent: "claude-code" })
    );
  }

  let seedResult = null;
  if (seed) {
    const db = openMemory(dbPath);
    try {
      seedResult = seedMemory(db, { home });
    } finally {
      db.close();
    }
  }

  return {
    home,
    dbPath,
    installResults,
    rulesResults,
    hookResults,
    seedResult,
    table: coverageTable(installResults),
  };
}

export function formatSetupReport(s) {
  const lines = [
    "AgentMesh setup complete.",
    "",
    "Coverage table (honest: HOOK = output-verifiable, RULES = instruction-only):",
    s.table,
    "",
  ];
  if (s.hookResults.length) {
    lines.push(`Stop hook registered: ${s.hookResults[0].file}`);
  }
  if (s.seedResult) {
    const counts = Object.entries(s.seedResult.counts)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ");
    lines.push(`Memory seeded: ${s.seedResult.scanned} items (${counts}).`);
  }
  lines.push(`Database: ${s.dbPath}`);
  lines.push(
    "",
    "Next: restart your AI agents so they load the agentmesh MCP server and rules.",
    "Claude Code enforces the report with a stop hook; other agents follow injected rules.",
    "Run `agentmesh status` anytime, `agentmesh watch` to auto-index new installs."
  );
  return lines.join("\n");
}
