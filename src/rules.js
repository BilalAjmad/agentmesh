import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { detectInstalled } from "./agents.js";
import { loadManifest, saveManifest, snapshotFile } from "./installer.js";
import { MANAGED_START, MANAGED_END, RULES_BODY, escapeRe } from "./report-format.js";

// Cursor .mdc rule files carry YAML frontmatter; add it only when creating.
const FILE_HEADERS = {
  ".cursor/rules/agentmesh.mdc":
    "---\ndescription: AgentMesh shared memory usage and honest report rules\nalwaysApply: true\n---\n\n",
};

export function renderManagedBlock() {
  return `${MANAGED_START}\n${RULES_BODY}\n${MANAGED_END}`;
}

/** Insert or replace the managed block; preserve everything else verbatim. */
export function injectIntoContent(existing, block = renderManagedBlock()) {
  const re = new RegExp(`${escapeRe(MANAGED_START)}[\\s\\S]*?${escapeRe(MANAGED_END)}`);
  if (re.test(existing)) return existing.replace(re, block);
  const base = existing.length ? existing.replace(/\s*$/, "") + "\n\n" : "";
  return base + block + "\n";
}

/**
 * Inject the usage-report rules into every PRESENT agent's rules file.
 * Absent agents are skipped (we must not create e.g. ~/AGENTS.md for Codex
 * when Codex is not installed). Originals are snapshotted in the manifest.
 * Idempotent: re-running replaces the managed block, never duplicates it.
 */
export function injectRules({ home }) {
  const manifest = loadManifest(home);
  const results = [];

  for (const agent of detectInstalled(home)) {
    if (!agent.present) {
      results.push({ agent: agent.name, status: "absent", file: agent.rulesFile });
      continue;
    }
    const rel = agent.rulesFile;
    snapshotFile(home, rel, manifest);

    const p = join(home, rel);
    mkdirSync(dirname(p), { recursive: true });
    const existed = existsSync(p);
    const current = existed ? readFileSync(p, "utf8") : FILE_HEADERS[rel] ?? "";
    writeFileSync(p, injectIntoContent(current));

    results.push({ agent: agent.name, status: existed ? "rules-updated" : "rules-created", file: rel });
  }

  saveManifest(home, manifest);
  return results;
}
