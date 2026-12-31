import { existsSync, readFileSync, mkdirSync, writeFileSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { escapeRe } from "./report-format.js";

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

/** Does this agent's own config actually contain the agentmesh server entry? */
export function isWired(agent, home = homedir()) {
  const p = join(home, agent.mcpConfig.file);
  if (!existsSync(p)) return false;
  if (agent.mcpConfig.shape === "codex-toml") {
    return readFileSync(p, "utf8").includes("[mcp_servers.agentmesh]");
  }
  try {
    const j = JSON.parse(readFileSync(p, "utf8"));
    if (agent.mcpConfig.shape === "opencode") return Boolean(j.mcp?.servers?.agentmesh);
    return Boolean(j.mcpServers?.agentmesh);
  } catch {
    return false; // corrupt config: cannot claim wired
  }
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

// ---- Codex TOML (minimal managed-block writer; no TOML dependency) ----
// shortcut: only owns the [mcp_servers.agentmesh] table between markers and
// never rewrites the rest of config.toml. Upgrade to a real TOML parser/writer
// if we ever need to modify existing Codex tables.

export const CODEX_START = "# >>> agentmesh managed start >>>";
export const CODEX_END = "# <<< agentmesh managed end <<<";

export function codexTomlBlock(cmd) {
  // JSON.stringify gives valid TOML basic strings (backslashes escaped),
  // which matters for Windows paths like C:\Program Files\nodejs\node.exe.
  return [
    CODEX_START,
    "[mcp_servers.agentmesh]",
    `command = ${JSON.stringify(cmd[0])}`,
    `args = ${JSON.stringify(cmd.slice(1))}`,
    CODEX_END,
  ].join("\n");
}

/** Insert/replace the managed agentmesh table in Codex config.toml. */
export function mergeCodexToml(configPath, cmd) {
  mkdirSync(dirname(configPath), { recursive: true });
  let text = existsSync(configPath) ? readFileSync(configPath, "utf8") : "";
  const block = codexTomlBlock(cmd);
  const managedRe = new RegExp(`${escapeRe(CODEX_START)}[\\s\\S]*?${escapeRe(CODEX_END)}\\n?`);

  if (managedRe.test(text)) {
    text = text.replace(managedRe, block + "\n");
  } else if (/^\[mcp_servers\.agentmesh\]\s*$/m.test(text)) {
    // User (or another tool) already defined it unmanaged — never duplicate.
    return { written: false, reason: "unmanaged-entry-exists" };
  } else {
    text = text.replace(/\s*$/, "") + (text.trim() ? "\n\n" : "") + block + "\n";
  }

  writeFileSync(configPath, text);
  return { written: true };
}
