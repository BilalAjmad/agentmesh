// Single source of truth for the mandatory end-of-output usage report.
// T10 injects RULES_BODY into every agent's rules file; T11 (stop hook) and
// T13 (claim-vs-retrieval cross-check) parse the same tokens. Change here only.

export const MANAGED_START = "<!-- AGENTMESH:START -->";
export const MANAGED_END = "<!-- AGENTMESH:END -->";

export const REPORT_TOKEN = "AGENTMESH-USAGE-REPORT";
export const REPORT_END_TOKEN = "AGENTMESH-END";

export const RULES_BODY = `## AgentMesh — mandatory memory use + honest usage report

You are wired to a shared local memory (the \`agentmesh\` MCP server) containing this device's agents, skills, repos, MCP servers and tools.

### Memory rules (strict)
1. Before answering ANY question about what is installed/available on this machine (skills, agents, MCP servers, repos, tools, configs), call the \`memory_search\` MCP tool first. Use \`memory_inventory\` / \`memory_list\` for full listings and \`memory_rescan\` only when the user asks to refresh.
2. Every factual claim about device contents MUST be backed by an item id returned by those tools. If memory returns nothing, say it was not found in memory and mark the claim evidence \`NONE\`. Never invent skills, repos, MCPs or tools.
3. Do not claim you used memory tools you did not call. The server logs every retrieval; a hook/audit cross-checks this report against those logs. A mismatch is a recorded violation.

### End-of-output report (required on EVERY final response, even when no memory was used)
Append exactly this block as the last thing in your reply. Fill real numbers/ids only:

\`\`\`
${REPORT_TOKEN}
retrieval_calls: <integer — actual memory_search/inventory/list calls this turn>
used_item_ids: <comma-separated item ids from tool results, or NONE>
claims:
- claim: <one factual device claim you made> | evidence_item_id: <id, or NONE>
${REPORT_END_TOKEN}
\`\`\`

If you made no device-content claims, write \`claims: NONE\`. If you used no items, write \`used_item_ids: NONE\` and \`retrieval_calls: 0\`. The block must be the final content of the response.`;

/** Escape a string for safe use inside a RegExp. */
export function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
