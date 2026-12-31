import { evaluateReport, parseReport } from "./report-parse.js";
import { retrievedIds } from "./telemetry.js";

/**
 * Cross-check a report against what the agent actually retrieved (T13).
 *
 * Rules enforced:
 *  - report must be structurally valid;
 *  - every used_item_id must appear in this agent's retrieval log window;
 *  - every claim's evidence_item_id must be a retrieved id (or explicit NONE);
 *  - retrieval_calls: 0 cannot coexist with cited items.
 *
 * Every report is stored in claims; every violation is written to audit.
 * Returns { ok, stage, violations, parsed }.
 */
export function verifyReport(db, { agent, text, sinceMinutes = 60, record = true } = {}) {
  const structural = evaluateReport(text);
  if (!structural.ok) {
    if (record) {
      db.prepare("INSERT INTO claims (agent, report, verified) VALUES (?, ?, 0)").run(agent, text);
    }
    return { ok: false, stage: "structure", violations: [structural.reason], parsed: null };
  }

  const parsed = parseReport(text);
  const retrieved = retrievedIds(db, agent, sinceMinutes);
  const violations = [];

  for (const id of parsed.usedItemIds) {
    if (!retrieved.has(id)) {
      violations.push(`used_item_id ${id} was never returned by a memory tool for ${agent}.`);
    }
  }

  for (const c of parsed.claims) {
    if (/^NONE$/i.test(c.evidence)) continue; // explicitly unverified — allowed, not a mismatch
    const id = Number(c.evidence);
    if (!Number.isInteger(id)) {
      violations.push(`Claim "${c.claim.slice(0, 60)}" has invalid evidence '${c.evidence}' (need item id or NONE).`);
      continue;
    }
    if (!retrieved.has(id)) {
      violations.push(
        `Claim "${c.claim.slice(0, 60)}" cites item ${id}, but ${agent} never retrieved that item.`
      );
    }
  }

  if (
    parsed.retrievalCalls === 0 &&
    (parsed.usedItemIds.length > 0 || parsed.claims.some((c) => !/^NONE$/i.test(c.evidence)))
  ) {
    violations.push("Report states retrieval_calls: 0 but cites retrieved item ids.");
  }

  const ok = violations.length === 0;
  if (record) {
    db.prepare("INSERT INTO claims (agent, report, verified) VALUES (?, ?, ?)").run(
      agent,
      text,
      ok ? 1 : 0
    );
    for (const v of violations) {
      db.prepare("INSERT INTO audit (event, detail) VALUES ('claim_violation', ?)").run(v);
    }
  }

  return { ok, stage: "claims", violations, parsed, retrievedIds: [...retrieved] };
}
