import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { loadManifest, saveManifest, snapshotFile } from "./installer.js";
import { defaultDbPath } from "./paths.js";

const HOOK_MARKER = "hook-stop.js";

export function hookCommandString(hookScriptPath, { dbPath = defaultDbPath(), agent = "claude-code" } = {}) {
  // Quote both paths: Windows user dir contains spaces ("AFZAAL KHAN").
  return `"${process.execPath}" "${hookScriptPath}" --db "${dbPath}" --agent ${agent}`;
}

/**
 * Register the AgentMesh Stop hook in Claude Code settings.
 * Preserves every existing setting/hook; idempotent by command marker.
 * The pre-install settings.json is snapshotted in the manifest (N-3).
 */
export function registerStopHook({ home, hookScriptPath, dbPath, agent }) {
  const rel = ".claude/settings.json";
  const p = join(home, rel);
  const manifest = loadManifest(home);
  snapshotFile(home, rel, manifest);

  let settings = {};
  if (existsSync(p)) {
    try {
      settings = JSON.parse(readFileSync(p, "utf8"));
    } catch {
      // Corrupt settings: manifest snapshot is the restore path; start clean.
      settings = {};
    }
  }

  settings.hooks ??= {};
  settings.hooks.Stop ??= [];

  const command = hookCommandString(hookScriptPath, { dbPath, agent });
  let group = settings.hooks.Stop.find((g) => JSON.stringify(g).includes(HOOK_MARKER));
  if (!group) {
    group = { hooks: [] };
    settings.hooks.Stop.push(group);
  }
  group.hooks ??= [];
  if (!group.hooks.some((h) => typeof h.command === "string" && h.command.includes(HOOK_MARKER))) {
    group.hooks.push({ type: "command", command });
  }

  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(settings, null, 2) + "\n");
  saveManifest(home, manifest);
  return { file: rel, command };
}
