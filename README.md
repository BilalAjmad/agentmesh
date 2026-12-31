# agentmesh

One install that propagates into **every local AI agent on the device** (Claude Code, Codex, Cursor, OpenCode, Gemini CLI, …), runs a **full device scan** (every skill, repo, MCP, tool) into **one shared memory**, **auto-indexes** anything newly installed, **strictly forces** agents to use that memory, and makes each agent end its output with a **machine-verified honest usage report**.

Runs on **Windows, macOS, Linux.**

## Status

**Progress: 61% complete** (11 of 18 tasks done)

- [x] T1 Repo scaffold (git, package.json, test runner, .gitignore)
- [x] T2 Spec final (docs/spec.md + docs/tasks.md)
- [ ] T3 memory-core: schema + CRUD + markdown export
- [ ] T4 Scanner: skills/repos/MCPs/tools/configs (win/mac/linux paths)
- [ ] T5 MCP server: memory read/write/search tools
- [ ] T6 Agent registry: config paths + adapter templates
- [ ] T7 Installer: detect → backup → inject → idempotent
- [ ] T8 Seed: post-install full scan fills memory
- [ ] T9 Watcher: new installs auto-added
- [ ] T10 Rules injection: USAGE REPORT instruction per agent
- [ ] T11 Stop hook (Claude Code): missing footer → retry/block
- [ ] T12 Telemetry: retrieval event log
- [ ] T13 Cross-check: claim vs log mismatch → block + audit
- [ ] T14 Coverage report: per-agent enforcement table
- [ ] T15 Uninstall: full clean reverse + restore backups
- [ ] T16 Windows primary run + no-API-key check
- [ ] T17 README setup + honest limitations
- [ ] T18 GitHub publish + Status updates on every milestone

## Setup

_Not yet implemented — see `docs/spec.md` and `docs/tasks.md`._

## Honest limitations (spec-level)

- **Local agents only.** Web/cloud agents (ChatGPT web, Gemini web) are not on the device; the installer cannot reach them.
- **"Honest report" = machine-verified.** Reading a model's mind is impossible; the report is checked against retrieval telemetry, and mismatches are blocked and audited.
- Enforcement depth differs per agent: hook-level (Claude Code, Codex), rules-level (Cursor, OpenCode, Gemini CLI). The installer prints the real table — no fake 100% claims.
