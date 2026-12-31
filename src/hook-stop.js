import { readFileSync } from "node:fs";
import { REPORT_TOKEN, REPORT_END_TOKEN } from "./report-format.js";
import { evaluateReport } from "./report-parse.js";
import { openMemory } from "./memory-core.js";
import { verifyReport } from "./verify.js";

// Re-exported so existing hook unit tests import from one module.
export { evaluateReport };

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

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.on("data", (c) => (data += c));
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(""));
  });
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--db") out.db = argv[++i];
    else if (argv[i] === "--agent") out.agent = argv[++i];
  }
  return out;
}

// Claude Code Stop hook entry. Exit 0 = allow stop; exit 2 = block + stderr
// is fed back to the model so it can fix the report and stop again.
if (process.argv[1] && process.argv[1].endsWith("hook-stop.js")) {
  const args = parseArgs(process.argv.slice(2));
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

  let verdict = evaluateReport(text);

  // T13: when wired to the memory DB, cross-check cited ids against the
  // retrieval log. Without a DB path the hook is structural-only (T11 mode).
  const dbPath = args.db ?? process.env.AGENTMESH_DB;
  if (verdict.ok && dbPath) {
    let db;
    try {
      db = openMemory(dbPath);
      const verification = verifyReport(db, {
        agent: args.agent ?? "claude-code",
        text,
      });
      if (!verification.ok) {
        verdict = { ok: false, reason: verification.violations.join(" ") };
      }
    } catch (err) {
      // A broken memory DB must not silently pass, but also must not brick
      // every stop: fail open with a visible stderr warning.
      process.stderr.write(`AgentMesh hook warning: memory check unavailable: ${err.message}\n`);
    } finally {
      db?.close();
    }
  }

  if (verdict.ok) process.exit(0);

  process.stderr.write(
    `AgentMesh Stop Hook: ${verdict.reason}\n` +
      `Fix the ${REPORT_TOKEN} ... ${REPORT_END_TOKEN} block (only cite item ids memory tools actually returned this turn), then finish.\n`
  );
  process.exit(2);
}
