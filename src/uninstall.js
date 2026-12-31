import { existsSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadManifest } from "./installer.js";
import { MANAGED_START, MANAGED_END, escapeRe } from "./report-format.js";
import { AGENTMESH_HOME } from "./paths.js";

const HOOK_MARKER = "hook-stop.js";

function stripManagedBlock(text) {
  const re = new RegExp(`\\n?${escapeRe(MANAGED_START)}[\\s\\S]*?${escapeRe(MANAGED_END)}\\n?`, "g");
  return text.replace(re, "\n").replace(/\n{3,}/g, "\n\n");
}

/** Remove agentmesh keys from a JSON config; returns null when nothing user-made remains. */
function cleanJsonConfig(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return { empty: false, text }; // corrupt: leave for the user, never guess
  }
  delete obj.mcpServers?.agentmesh;
  delete obj.mcp?.agentmesh;
  delete obj.agentmesh; // flat Cursor shape

  if (Array.isArray(obj.hooks?.Stop)) {
    obj.hooks.Stop = obj.hooks.Stop.map((g) => ({
      ...g,
      hooks: Array.isArray(g.hooks) ? g.hooks.filter((h) => !String(h.command ?? "").includes(HOOK_MARKER)) : g.hooks,
    })).filter((g) => (g.hooks?.length ?? 0) > 0 || Object.keys(g).length > 1);
    if (obj.hooks.Stop.length === 0) delete obj.hooks.Stop;
    if (obj.hooks && Object.keys(obj.hooks).length === 0) delete obj.hooks;
  }

  pruneEmpty(obj);
  if (Object.keys(obj).length === 0) return { empty: true, text: "" };
  return { empty: false, text: JSON.stringify(obj, null, 2) + "\n" };
}

function pruneEmpty(obj) {
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      pruneEmpty(v);
      if (Object.keys(v).length === 0) delete obj[k];
    } else if (Array.isArray(v) && v.length === 0) {
      delete obj[k];
    }
  }
}

/**
 * Reverse setup. Files that existed before install are restored byte-for-byte
 * from the manifest snapshot. Files agentmesh created are surgically cleaned
 * (or removed when wholly agentmesh-owned). With purgeData, ~/.agentmesh goes too.
 */
export function uninstall({ home, purgeData = false } = {}) {
  const manifest = loadManifest(home);
  const restored = [];
  const removed = [];
  const warnings = [];

  const files = manifest.files ?? {};
  for (const [rel, rec] of Object.entries(files)) {
    const p = join(home, rel);
    if (!existsSync(p)) continue;

    if (rec.existed) {
      writeFileSync(p, rec.content); // exact pre-install bytes
      restored.push(rel);
      continue;
    }

    // Agentmesh-created file: remove our content, preserve anything user added later.
    if (rel.endsWith(".json")) {
      const cleaned = cleanJsonConfig(readFileSync(p, "utf8"));
      if (cleaned.empty) {
        rmSync(p, { force: true });
        removed.push(rel);
      } else if (cleaned.text !== readFileSync(p, "utf8")) {
        writeFileSync(p, cleaned.text);
        restored.push(rel);
      }
    } else if (rel.endsWith(".md") || rel.endsWith(".mdc")) {
      if (rel === ".cursor/rules/agentmesh.mdc") {
        rmSync(p, { force: true }); // dedicated agentmesh rule file
        removed.push(rel);
        continue;
      }
      const stripped = stripManagedBlock(readFileSync(p, "utf8"));
      if (stripped.trim() === "") {
        rmSync(p, { force: true });
        removed.push(rel);
      } else {
        writeFileSync(p, stripped);
        restored.push(rel);
      }
    } else {
      warnings.push(`Don't know how to clean created file: ${rel}`);
    }
  }

  if (purgeData) {
    const dir = join(home, ".agentmesh");
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
      removed.push(".agentmesh/");
    }
  } else {
    warnings.push(`Memory DB and manifest kept at ${join(home, ".agentmesh")} (use --purge-data to delete).`);
  }

  if (Object.keys(files).length === 0 && !purgeData) {
    warnings.push("No install manifest found — nothing to restore.");
  }

  return { restored, removed, warnings };
}

/** Recursive relative-path -> content snapshot for diff-based tests. */
export function snapshotTree(root) {
  const out = {};
  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name);
      const rel = prefix ? `${prefix}/${name}` : name;
      const st = statSync(abs);
      if (st.isDirectory()) walk(abs, rel);
      else out[rel] = readFileSync(abs, "utf8");
    }
  };
  if (existsSync(root)) walk(root, "");
  return out;
}

export { AGENTMESH_HOME };
