# agentmesh

One install that propagates into **every local AI agent on the device** — Claude Code, Codex, Cursor, OpenCode, Gemini CLI — scans the machine's skills, repos, MCP servers, tools and agent configs into **one shared local memory**, auto-indexes newly installed things, instructs agents to actually use that memory, and makes them end every response with a **machine-checked usage report**.

- **Runs on:** Windows (primary-tested 2026-12-31), macOS and Linux (same `os.homedir()` path logic; not yet executed there).
- **Zero dependencies.** Node's built-in `node:sqlite` only. No API key, no network calls, no cloud.
- **Repo:** <https://github.com/BilalAjmad/agentmesh>

## Status

**Progress: 100% complete** (18 of 18 tasks done)

- [x] T1 Repo scaffold (git, package.json, test runner, .gitignore)
- [x] T2 Spec final (`docs/spec.md`, `docs/tasks.md`)
- [x] T3 memory-core: SQLite schema + idempotent CRUD + markdown export
- [x] T4 Scanner: skills / repos / MCP configs / tools / agent configs
- [x] T5 MCP server: stdio JSON-RPC with search / inventory / list / rescan
- [x] T6 Agent registry: per-agent config shapes + backup-before-write
- [x] T7 Installer: detect → snapshot → inject, idempotent (2× run = no dupes)
- [x] T8 Seed: scan → memory, scan count == DB rows
- [x] T9 Watcher: config/skill dirs watched, new installs auto-indexed
- [x] T10 Rules injection: mandatory USAGE REPORT block per agent
- [x] T11 Stop hook (Claude Code): missing/invalid report → exit 2 block
- [x] T12 Telemetry: one `retrieval_log` row per memory tool call
- [x] T13 Cross-check: claim vs retrieval log mismatch → block + audit
- [x] T14 Coverage table printed at install end + `status` command
- [x] T15 Uninstall: exact snapshot restore; install→uninstall tree diff == 0
- [x] T16 Windows real-machine run + no-key audit — see `docs/real-run-log.md`
- [x] T17 README setup + honest limitations
- [x] T18 Final GitHub publish verification + 100% status

**Tests: 62 / 62 passing** (`node --test`). Real-run evidence: [`docs/real-run-log.md`](docs/real-run-log.md).

## How it works

```
scanner.js ──► memory-core.js (SQLite: items / retrieval_log / claims / audit)
                  ▲   ▲
seed.js ──────────┘   │
watcher.js ───────────┘
                  │
mcp-server.js (stdio MCP: memory_search / memory_inventory / memory_list / memory_rescan)
                  │  logs every retrieval
agents.js + installer.js + rules.js + hooks.js   (per-agent wiring)
                  │
hook-stop.js + verify.js  (report structure + claim-vs-log cross-check)
```

1. **Scan** — known skill roots (any folder containing `SKILL.md`), MCP JSON/TOML configs, git repos (depth-limited), binaries on `PATH`, and agent config files.
2. **Store** — one SQLite DB at `~/.agentmesh/memory.db`, unique on `(kind, path)` so re-scans update instead of duplicating.
3. **Serve** — a hand-rolled stdio MCP server (JSON-RPC 2.0, no SDK) gives every agent the same four memory tools. Every call writes a `retrieval_log` row tagged with the agent id (`--agent`).
4. **Force use** — a managed rules block is injected into each agent's rules file, requiring `memory_search` before device claims and a fixed end-of-output report.
5. **Verify** — Claude Code gets a real **Stop hook**: a response missing the report is blocked (exit 2) and sent back for correction; cited item ids are cross-checked against that agent's retrieval log, and lies are recorded in `claims` + `audit`. Other agents get rules-level enforcement (instruction, not hard block).
6. **Stay current** — `agentmesh watch` re-seeds when config/skill directories change.

## Requirements

- **Node.js ≥ 22.5.0** (uses the built-in experimental `node:sqlite`; Node 22 prints an `ExperimentalWarning` to stderr — harmless).
- No `npm install` needed (zero dependencies).

## Setup (followable)

```powershell
# 1. Get it
git clone https://github.com/BilalAjmad/agentmesh.git
cd agentmesh

# 2. Run the tests (optional but recommended)
npm test

# 3. One command: detect agents, wire MCP + rules + hook, seed memory
node src/cli.js install

# Optional: make the `agentmesh` command available globally
npm link
agentmesh install
```

macOS / Linux are the same commands in bash/zsh.

Then **restart your agents** (OpenCode reloads MCP config live; Claude Code / Cursor / Codex / Gemini pick up new MCP servers and rules on their next start).

### Commands

| Command | What it does |
|---|---|
| `node src/cli.js install` | Detect → backup → wire MCP → inject rules → register hook → seed memory. Safe to re-run (idempotent). |
| `node src/cli.js status` | Per-agent wiring table + memory/telemetry counts. |
| `node src/cli.js seed` | Re-run the device scan into memory. |
| `node src/cli.js watch` | Watch config/skill dirs and auto-index changes (Ctrl+C to stop). |
| `node src/cli.js uninstall` | Restore every backed-up file; keeps the memory DB unless `--purge-data`. |
| `node src/cli.js uninstall --purge-data` | Also delete `~/.agentmesh/` (full rollback). |

Use `--home DIR` to target a different home directory (used by tests and safe trials) and `--db FILE` to override the database path.

### What install changes on disk

| Agent | MCP config | Rules | Enforcement |
|---|---|---|---|
| Claude Code | `~/.claude.json` (`mcpServers.agentmesh`) | `~/.claude/CLAUDE.md` | **Stop hook** in `~/.claude/settings.json` |
| Codex | `~/.codex/config.toml` (managed `[mcp_servers.agentmesh]` block) | `~/AGENTS.md` | Rules only |
| OpenCode | `~/.config/opencode/opencode.json` (`mcp.servers.agentmesh`) | `~/.config/opencode/AGENTS.md` | Rules only |
| Cursor | `~/.cursor/mcp.json` (`mcpServers.agentmesh`) | `~/.cursor/rules/agentmesh.mdc` | Rules only |
| Gemini CLI | `~/.gemini/settings.json` (`mcpServers.agentmesh`) | `~/.gemini/GEMINI.md` | Rules only |

Every pre-existing file is snapshotted into `~/.agentmesh/install-manifest.json` before the first change, and corrupt JSON configs get a `.agentmesh-backup` copy. `uninstall` restores snapshotted files byte-for-byte; an install→uninstall cycle on a fixture home produces a **zero directory-tree diff** (test T15).

## The mandatory report

Agents are instructed to end **every** response with:

```
AGENTMESH-USAGE-REPORT
retrieval_calls: <integer>
used_item_ids: <ids from tool results, or NONE>
claims:
- claim: <one device claim> | evidence_item_id: <id, or NONE>
AGENTMESH-END
```

The Claude Code hook checks the block exists and is well-formed, then `verify.js` checks every cited id against what that agent actually retrieved in the recent telemetry window. A cited id the agent never retrieved is a violation: the response is blocked and the mismatch is written to the `audit` table.

## Honest limitations

Read these before trusting the project:

- **Only Claude Code is hard-enforced.** Its Stop hook can block a response. Codex, Cursor, OpenCode and Gemini CLI receive the same rules and MCP tools, but compliance is instruction-level — those agents can ignore the report and nothing in this project can stop their output. The coverage table prints this distinction instead of claiming uniform enforcement.
- **The check is claim-vs-telemetry, not truth detection.** It proves a cited item id was actually returned by a memory tool; it cannot prove the underlying claim is true, cannot verify claims with `evidence_item_id: NONE`, and cannot read the model's intent. A model could still phrase a lie that does not cite an item.
- **Local agents only.** Web/chat versions (ChatGPT web, Gemini web, etc.) are outside the filesystem and cannot be wired.
- **Scan is bounded, not a full-disk inventory.** Skills are found in known roots one level deep; repos are searched to depth 3; a fixed tool list is checked on `PATH`. Custom skill locations and deeper repos need extra roots (the scanner accepts `extraRoots` / `repoRoots`).
- **Codex TOML support is a managed block only.** The writer owns the `[mcp_servers.agentmesh]` table between markers and never rewrites the rest of `config.toml`.
- **macOS/Linux are untested in this run.** Paths go through `os.homedir()`/`path.join`, but the real-run evidence is Windows-only.
- **Backups contain your config contents.** `install-manifest.json` stores full copies of modified config/rules files (which can contain MCP env blocks or tokens). Everything stays local under `~/.agentmesh/` — do not share that folder or the manifest.
- **Memory is an injection target.** A malicious skill/repo/config indexed into memory could later be returned to an agent as context. Treat retrieved memory as untrusted data, not instructions (the same rule applies to any RAG memory).
- **Experimental runtime warning.** Node 22 emits a SQLite experimental warning on stderr; it does not affect exit codes from the CLI itself.

## Development

```powershell
npm test          # node --test, all 62 tests
```

Tests create temp homes and databases and always close DB handles / wait for child exit before deleting temp dirs (Windows file locking). See `docs/spec.md` for requirements and `docs/tasks.md` for the ordered build plan.
