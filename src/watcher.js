import { watch } from "node:fs";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { seedMemory } from "./seed.js";

// Directories whose contents mean "an agent got installed/configured".
// Non-recursive watches (recursive:true is unsupported on Linux); new child
// dirs are picked up because the parent watcher fires and armAll() re-arms.
const WATCH_DIRS = [
  ".", // home itself: .claude.json and newly created agent dirs
  ".claude",
  ".claude/skills",
  ".codex",
  ".config/opencode",
  ".cursor",
  ".cursor/rules",
  ".gemini",
  ".agents/skills",
];

/**
 * Watch agent config/skill directories; on any change, debounce and re-seed
 * the memory DB. Returns a handle with close() and lastError for tests/CLI.
 */
export function createWatcher({ db, home, debounceMs = 250, scanOpts = {}, onRescan } = {}) {
  const watchers = new Map();
  let timer = null;
  let closed = false;
  const state = { rescans: 0, lastError: null };

  function armAll() {
    for (const rel of WATCH_DIRS) {
      const dir = join(home, rel);
      if (watchers.has(dir) || !existsSync(dir)) continue;
      try {
        const w = watch(dir, { persistent: true }, () => schedule());
        w.on("error", (err) => {
          state.lastError = err;
        });
        watchers.set(dir, w);
      } catch (err) {
        state.lastError = err; // a dir we cannot watch must not kill the process
      }
    }
  }

  function schedule() {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, debounceMs);
  }

  function run() {
    if (closed) return;
    timer = null;
    try {
      armAll(); // pick up newly created config dirs before scanning
      const result = seedMemory(db, { home, ...scanOpts });
      state.rescans += 1;
      state.lastResult = result;
      onRescan?.(result);
    } catch (err) {
      state.lastError = err;
    }
  }

  armAll();

  return {
    state,
    trigger: schedule, // exposed for deterministic callers/tests
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      for (const w of watchers.values()) w.close();
      watchers.clear();
    },
  };
}
