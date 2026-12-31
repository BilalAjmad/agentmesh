import { existsSync, readFileSync, mkdirSync, writeFileSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";

// Per-agent adapter registry. Each adapter declares:
//  - where its MCP config lives and the JSON shape it expects
//  - where agentmesh rules get injected (the USAGE REPORT block)
//  - enforcement depth: "hook" (can block/append output) vs "rules" (instruction-level only)
// All paths are relative to home; same layout works on win/mac/linux via homedir().

export const ADAPTERS = [
  {
    name: "claude-code",
    detect: [".claude/CLAUDE.md", ".claude/settings.json"],
    mcpConfig: { file: ".claude.json", shape: "mcp-servers" },
    rulesFile: ".claude/CLAUDE.md",
    enforcement: "hook", // stop hook can verify report before accepting output
    hook: { file: ".claude/settings.json", type: "stop" },
  },
  {
    name: "codex",
    detect: [".codex/config.toml"],
    mcpConfig: { file: ".codex/config.toml", shape: "codex-toml" },
    rulesFile: "AGENTS.md",
    enforcement: "rules", // no output hook; instruction-level only
    hook: null,
  },
  {
    name: "opencode",
    detect: [".config/opencode/AGENTS.md", ".config/opencode/opencode.json"],
    mcpConfig: { file: ".config/opencode/opencode.json", shape: "opencode" },
    rulesFile: ".config/opencode/AGENTS.md",
    enforcement: "rules",
    hook: null,
  },
  {
    name: "cursor",
    detect: [".cursor/mcp.json", ".cursor/rules"],
    mcpConfig: { file: ".cursor/mcp.json", shape: "mcp-servers" },
    rulesFile: ".cursor/rules/agentmesh.mdc",
    enforcement: "rules",
    hook: null,
  },
  {
    name: "gemini-cli",
    detect: [".gemini/settings.json"],
    mcpConfig: { file: ".gemini/settings.json", shape: "mcp-servers" },
    rulesFile: ".gemini/GEMINI.md",
    enforcement: "rules",
    hook: null,
  },
];

export function detectInstalled(home = homedir()) {
  return ADAPTERS.map((a) => ({
    name: a.name,
    present: a.detect.some((f) => existsSync(join(home, f))),
    enforcement: a.enforcement,
    rulesFile: a.rulesFile,
    mcpConfig: a.mcpConfig,
  }));
}

// Build the MCP server entry in each agent's own config shape.
export function mcpEntry(shape, serverCmd) {
  const stdioEntry = { command: serverCmd[0], args: serverCmd.slice(1) };
  switch (shape) {
    case "mcp-servers":
      // Claude Code (.claude.json), Cursor (.cursor/mcp.json), Gemini CLI.
      return { mcpServers: { agentmesh: stdioEntry } };
    case "opencode":
      // OpenCode V2: mcp.servers.<name>, local command as one array.
      return {
        mcp: { servers: { agentmesh: { type: "local", command: serverCmd, enabled: true } } },
      };
    case "codex-toml":
      return null; // handled by toml-specific writer (no TOML dep, see installer)
    default:
      throw new Error(`unknown mcp shape: ${shape}`);
  }
}

/** Merge agentmesh entry into an existing JSON config without destroying user keys. */
export function mergeMcpConfig(configPath, shape, serverCmd) {
  const patch = mcpEntry(shape, serverCmd);
  if (!patch) return { written: false, reason: "toml" };
  mkdirSync(dirname(configPath), { recursive: true });
  let existing = {};
  if (existsSync(configPath)) {
    try {
      existing = JSON.parse(readFileSync(configPath, "utf8"));
    } catch {
      // Corrupt config: do NOT overwrite it — back it up first (N-3).
      const backup = configPath + ".agentmesh-backup";
      if (!existsSync(backup)) copyFileSync(configPath, backup);
      existing = {};
    }
  }

  let merged;
  if (shape === "opencode") {
    merged = {
      ...existing,
      mcp: {
        ...(existing.mcp ?? {}), // preserves V1-style direct entries such as mcp.blender
        servers: { ...(existing.mcp?.servers ?? {}), ...patch.mcp.servers },
      },
    };
  } else {
    merged = {
      ...existing,
      mcpServers: { ...(existing.mcpServers ?? {}), ...patch.mcpServers },
    };
  }

  writeFileSync(configPath, JSON.stringify(merged, null, 2) + "\n");
  return { written: true, backup: existsSync(configPath + ".agentmesh-backup") };
}

export function serverCommand(serverJsPath, agentName, dbPath) {
  const cmd = [process.execPath, serverJsPath];
  if (dbPath) cmd.push("--db", dbPath);
  if (agentName) cmd.push("--agent", agentName);
  return cmd;
}
