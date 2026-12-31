import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { detectInstalled, mergeMcpConfig, mergeCodexToml, serverCommand } from "./agents.js";
import { dbPathForHome } from "./paths.js";

const MANIFEST = "install-manifest.json";

/** Snapshot a file's pre-install content so uninstall can restore it exactly. */
export function snapshotFile(home, rel, manifest) {
  const p = join(home, rel);
  const rec = manifest.files[rel];
  if (rec) return; // already snapshotted on first install
  manifest.files[rel] = existsSync(p) ? { existed: true, content: readFileSync(p, "utf8") } : { existed: false };
}

export function loadManifest(home) {
  const p = join(home, ".agentmesh", MANIFEST);
  if (!existsSync(p)) return { version: 1, files: {}, agents: [] };
  return JSON.parse(readFileSync(p, "utf8"));
}

export function saveManifest(home, manifest) {
  const dir = join(home, ".agentmesh");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, MANIFEST), JSON.stringify(manifest, null, 2) + "\n");
}

/**
 * Install agentmesh into every detected agent:
 *   detect → snapshot/backup → inject MCP entry → record enforcement.
 * Idempotent: second run must produce identical configs (no dupes).
 */
export function install({ home = homedir(), serverJs } = {}) {
  const serverPath = serverJs ?? join(import.meta.dirname, "mcp-server.js");
  const dbPath = dbPathForHome(home);
  const manifest = loadManifest(home);
  const results = [];

  for (const agent of detectInstalled(home)) {
    if (!agent.present) {
      results.push({ agent: agent.name, status: "absent", enforcement: agent.enforcement });
      continue;
    }
    // Each agent's server entry carries its own --agent id and the shared DB path.
    const cmd = serverCommand(serverPath, agent.name, dbPath);
    const cfgRel = agent.mcpConfig.file;
    snapshotFile(home, cfgRel, manifest);

    if (agent.mcpConfig.shape === "codex-toml") {
      const res = mergeCodexToml(join(home, cfgRel), cmd);
      results.push({
        agent: agent.name,
        status: res.written ? "mcp-injected" : "skipped",
        enforcement: agent.enforcement,
        config: cfgRel,
        note: res.reason,
      });
      continue;
    }

    const res = mergeMcpConfig(join(home, cfgRel), agent.mcpConfig.shape, cmd);
    results.push({
      agent: agent.name,
      status: res.written ? "mcp-injected" : "skipped",
      enforcement: agent.enforcement,
      config: cfgRel,
    });
  }

  manifest.agents = results;
  manifest.installedAt = new Date().toISOString();
  saveManifest(home, manifest);
  return results;
}

/** Honest coverage table (FR-10): what each agent actually got. */
export function coverageTable(results) {
  const rows = results.map((r) => {
    const depth =
      r.status === "absent" ? "not installed" : r.enforcement === "hook" ? "HOOK (output-verifiable)" : "RULES (instruction-only)";
    const wired =
      r.status === "mcp-injected"
        ? "memory wired"
        : r.status === "rules-only"
          ? "TOML pending"
          : r.status === "detected-unwired"
            ? "NOT wired (run install)"
            : r.status === "skipped"
              ? "skipped"
              : "—";
    return `| ${r.agent} | ${depth} | ${wired} |`;
  });
  return ["| Agent | Enforcement depth | Memory access |", "|---|---|---|", ...rows].join("\n");
}
