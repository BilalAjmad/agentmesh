import { REPORT_TOKEN, REPORT_END_TOKEN } from "./report-format.js";

/** Structural validation of the mandatory report block (no DB access). */
export function evaluateReport(text) {
  if (!text || !text.includes(REPORT_TOKEN)) {
    return {
      ok: false,
      reason: `Missing mandatory ${REPORT_TOKEN} block. End the response with the report format from the AgentMesh rules.`,
    };
  }
  const start = text.lastIndexOf(REPORT_TOKEN);
  const end = text.indexOf(REPORT_END_TOKEN, start);
  if (end === -1) {
    return { ok: false, reason: `Report has ${REPORT_TOKEN} but no ${REPORT_END_TOKEN} terminator.` };
  }
  const block = text.slice(start, end + REPORT_END_TOKEN.length);
  const calls = block.match(/retrieval_calls:\s*(\d+)/);
  if (!calls) {
    return { ok: false, reason: "Report field 'retrieval_calls' must be a non-negative integer." };
  }
  const claimsOk = /claims:\s*NONE/i.test(block) || /-\s*claim:/.test(block);
  if (!claimsOk) {
    return { ok: false, reason: "Report needs 'claims: NONE' or at least one '- claim: ...' line." };
  }
  return { ok: true, retrievalCalls: Number(calls[1]), block };
}

/** Parse a structurally valid report into machine-checkable fields. */
export function parseReport(text) {
  const start = text.lastIndexOf(REPORT_TOKEN);
  if (start === -1) return null;
  const end = text.indexOf(REPORT_END_TOKEN, start);
  if (end === -1) return null;
  const body = text.slice(start + REPORT_TOKEN.length, end);

  const calls = body.match(/retrieval_calls:\s*(\d+)/);
  const usedLine = body.match(/used_item_ids:\s*(.+)/);
  let usedItemIds = [];
  if (usedLine && !/^\s*NONE\s*$/i.test(usedLine[1])) {
    usedItemIds = usedLine[1]
      .split(/[,\s]+/)
      .map((s) => Number.parseInt(s, 10))
      .filter((n) => Number.isInteger(n));
  }

  const claims = [];
  const claimsPart = body.split(/claims:/i)[1] ?? "";
  if (!/^\s*NONE/i.test(claimsPart)) {
    for (const line of claimsPart.split(/\r?\n/)) {
      const m = line.match(/-\s*claim:\s*(.*?)\s*\|\s*evidence_item_id:\s*(.+?)\s*$/i);
      if (m) claims.push({ claim: m[1].trim(), evidence: m[2].trim() });
    }
  }

  return { retrievalCalls: calls ? Number(calls[1]) : null, usedItemIds, claims };
}
