import { scan } from "./scanner.js";
import { upsertItem, counts } from "./memory-core.js";

/**
 * Post-install seed: run the device scan and upsert every finding.
 * Idempotent via (kind, path) UNIQUE conflict — re-seed only refreshes last_seen.
 * Returns the scanned item list plus per-kind DB counts for the verify step.
 */
export function seedMemory(db, opts = {}) {
  const items = scan(opts);
  for (const item of items) upsertItem(db, item);
  return { scanned: items.length, counts: counts(db), items };
}
