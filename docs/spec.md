# agentmesh — Specification

Date: 2026-12-31
Status: approved by user (verbatim restatement of their idea; no features added, none removed)

## Vision

Ek single install jo device ke **sare local AI agents** (Claude Code, Codex, Cursor, OpenCode, Gemini CLI, …) me khud propagate kare; install ke baad **poora device scan** (har skill, repo, MCP, tool) → **ek common memory**; uske baad **koi bhi naya install apne aap** memory me add ho; agent kaam kare to **strictly** wo memory/rules use kare, aur output ke **last me sach-chacha report** kare kya use kiya kya nahi. **Windows, macOS, Linux.**

## Functional requirements

| ID | Requirement | Acceptance |
|----|-------------|------------|
| FR-1 | Installer: 1 command, 3 OS, detects installed agents | `agentmesh install` runs; missing agents skipped gracefully |
| FR-2 | Propagation: adapter (rules + MCP + hook) dropped into every detected agent config; incl. generic `AGENTS.md` | second run creates no duplicates |
| FR-3 | Full device scan: skills, repos, MCP configs, CLI tools, agent configs inventoried | report shows count + path per category |
| FR-4 | Unified memory: one local store (SQLite + markdown), all agents read it | two different agents read the same memory |
| FR-5 | Auto-detect new installs via file watcher on config dirs + lockfiles | new MCP added → indexed without re-running installer |
| FR-6 | Strict use: injected rules ("read memory first + write USAGE REPORT") + hook that blocks/retries when footer missing | Claude Code/Codex: turn fails without report |
| FR-7 | Honest report: `USAGE REPORT` footer listing what was used / not used | machine-verified against retrieval log; mismatch = block |
| FR-8 | Audit log: tamper-evident record of retrieved vs claimed | a false claim produces a logged mismatch |
| FR-9 | Uninstall removes all adapters/hooks cleanly | agents back to pre-install state |
| FR-10 | Coverage honesty: install prints real per-agent enforcement table | no fake 100% claim |

## Non-functional

- N-1 Cross-platform: path matrix + commands for win/mac/linux
- N-2 Zero cloud: everything local, no data leaves the machine
- N-3 Idempotent + safe: config backups before write, restore on failure
- N-4 No paid API key required

## Explicit non-goals

- Web/cloud agents (not on device, unreachable by installer)
- Mind-reading: "honesty" is implemented as claim-vs-telemetry verification, not model introspection

## Task list

See `docs/tasks.md` (18 tasks, T1–T18, executed strictly in order, one verified at a time).
