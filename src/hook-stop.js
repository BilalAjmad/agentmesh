import { readFileSync } from "node:fs";
import { REPORT_TOKEN, REPORT_END_TOKEN } from "./report-format.js";

/** Pull the last assistant text block out of a Claude Code transcript JSONL. */
export function extractLastAssistantText(transcriptPath) {
  let raw;
  try {
    raw = readFileSync(transcriptPath, "utf8");
  } catch {
    return "";
  }
  const lines = raw.split(/\r?\n/).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    let obj;
    try {
      obj = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    const msg = obj.message ?? obj;
    const content = msg?.content;
    if (typeof content === "string" && content.trim()) return content;
    if (Array.isArray(content)) {
      const text = content
        .map((b) => (typeof b === "string" ? b : b?.type === "text" ? b.text : ""))
        .filter(Boolean)
        .join("\n");
      if (text.trim()) return text;
    }
  }
  return "";
}

/**
 * Validate the mandatory report block. Structural checks only — whether the
 * claimed item ids were actually retrieved is T13's cross-check.
 */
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

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.on("data", (c) => (data += c));
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(""));
  });
}

// Claude Code Stop hook entry. Exit 0 = allow stop; exit 2 = block + stderr
// is fed back to the model so it can append the report and stop again.
if (process.argv[1] && process.argv[1].endsWith("hook-stop.js")) {
  const raw = await readStdin();
  let payload = {};
  try {
    payload = JSON.parse(raw);
  } catch {
    /* empty/non-JSON payload: treat as no transcript */
  }

  // Loop guard: Claude re-runs the Stop hook after a block. Never block twice.
  if (payload.stop_hook_active === true) process.exit(0);

  const text = payload.transcript_path
    ? extractLastAssistantText(payload.transcript_path)
    : typeof payload.last_assistant_message === "string"
      ? payload.last_assistant_message
      : "";

  const verdict = evaluateReport(text);
  if (verdict.ok) process.exit(0);

  process.stderr.write(
    `AgentMesh Stop Hook: ${verdict.reason}\n` +
      `Append the exact ${REPORT_TOKEN} ... ${REPORT_END_TOKEN} block as the final content, then finish.\n`
  );
  process.exit(2);
}
