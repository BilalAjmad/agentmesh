import { readdirSync, statSync, existsSync, readFileSync } from "node:fs";
import { join, basename, delimiter } from "node:path";
import { homedir } from "node:os";

// ---- agent config detection (path matrix: same layout on win/mac/linux via os.homedir) ----

const AGENT_CONFIGS = [
  { name: "claude-code", files: [".claude/CLAUDE.md", ".claude/settings.json"] },
  { name: "codex", files: [".codex/config.toml"] },
  { name: "opencode", files: [".config/opencode/AGENTS.md", ".config/opencode/opencode.json"] },
  { name: "cursor", files: [".cursor/mcp.json", ".cursor/rules"] },
  { name: "gemini-cli", files: [".gemini/settings.json"] },
  { name: "agents-md", files: ["AGENTS.md"] },
];

export function detectAgents(home = homedir()) {
  return AGENT_CONFIGS.map((a) => ({
    kind: "agent_config",
    name: a.name,
    path: a.files.map((f) => join(home, f)).find((p) => existsSync(p)) ?? join(home, a.files[0]),
    meta: { present: a.files.some((f) => existsSync(join(home, f))) },
  }));
}

// ---- skills: any directory containing SKILL.md under known skill roots ----

const DEFAULT_SKILL_ROOTS = [
  ".claude/skills",
  ".codex/skills",
  ".config/opencode/skills",
  ".agents/skills",
  ".cursor/skills",
];

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "__pycache__", "venv"]);

export function scanSkills(home = homedir(), extraRoots = []) {
  const items = [];
  for (const root of [...DEFAULT_SKILL_ROOTS, ...extraRoots].map((r) => join(home, r))) {
    if (!existsSync(root)) continue;
    for (const name of safeReaddir(root)) {
      const skillMd = join(root, name, "SKILL.md");
      if (existsSync(skillMd)) {
        items.push({ kind: "skill", name, path: skillMd, meta: { root } });
      }
    }
  }
  return items;
}

// ---- MCP servers: JSON configs parsed fully; Codex TOML registered but not parsed ----
// shortcut: TOML mcp_servers not parsed (no TOML dep), file is indexed as-is; upgrade when Codex adapter needs server names

const MCP_JSON_FILES = [".claude.json", ".cursor/mcp.json", ".config/opencode/opencode.json", ".gemini/settings.json"];

export function scanMcpConfigs(home = homedir()) {
  const items = [];
  for (const rel of MCP_JSON_FILES) {
    const p = join(home, rel);
    if (!existsSync(p)) continue;
    let servers = [];
    try {
      const json = JSON.parse(readFileSync(p, "utf8"));
      // Shapes seen in the wild: top-level mcpServers (Claude/Cursor/Gemini),
      // top-level servers, or OpenCode V2's mcp.servers.
      const pool = json.mcpServers ?? json.servers ?? json.mcp?.servers ?? {};
      servers = Object.keys(pool);
    } catch {
      servers = [];
    }
    items.push({
      kind: "mcp",
      name: rel,
      path: p,
      meta: { servers, parsed: true },
    });
  }
  const codexToml = join(home, ".codex/config.toml");
  if (existsSync(codexToml)) {
    items.push({ kind: "mcp", name: ".codex/config.toml", path: codexToml, meta: { servers: [], parsed: false } });
  }
  return items;
}

// ---- repos: .git dirs under given roots, depth-limited ----

export function scanRepos(roots = [homedir()], maxDepth = 3) {
  const items = [];
  const walk = (dir, depth) => {
    if (depth > maxDepth) return;
    let names;
    try {
      names = safeReaddir(dir);
    } catch {
      return;
    }
    if (names.includes(".git")) {
      items.push({ kind: "repo", name: basename(dir), path: dir, meta: {} });
      return; // no recursion into a repo's internals
    }
    for (const n of names) {
      if (SKIP_DIRS.has(n) || n.startsWith(".")) continue;
      const child = join(dir, n);
      try {
        if (statSync(child).isDirectory()) walk(child, depth + 1);
      } catch {
        /* permission errors are expected outside our own tree */
      }
    }
  };
  for (const r of roots) if (existsSync(r)) walk(r, 0);
  return items;
}

// ---- CLI tools: known binaries present on PATH ----

const KNOWN_TOOLS = ["git", "gh", "node", "npm", "python", "python3", "docker", "rg", "ffmpeg", "blender"];

export function scanTools(pathList = (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
  const exts = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  const items = [];
  for (const tool of KNOWN_TOOLS) {
    const hit = pathList.flatMap((dir) =>
      exts.map((ext) => {
        try {
          return existsSync(join(dir, tool + ext)) ? join(dir, tool + ext) : null;
        } catch {
          return null;
        }
      })
    ).find(Boolean);
    if (hit) items.push({ kind: "tool", name: tool, path: hit, meta: {} });
  }
  return items;
}

// ---- orchestrator ----

export function scan({ home = homedir(), repoRoots, skillRoots, pathList } = {}) {
  return [
    ...detectAgents(home),
    ...scanSkills(home, skillRoots ?? []),
    ...scanMcpConfigs(home),
    ...(repoRoots ? scanRepos(repoRoots) : []),
    ...scanTools(pathList),
  ];
}

function safeReaddir(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
