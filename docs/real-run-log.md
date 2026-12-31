# T16 — Windows real-machine run log

Date: 2026-12-31
Machine: Windows (user `AFZAAL KHAN`), Node `v22.23.4`, git `2.51.1`, gh `2.95.0`.
This log is evidence from the real install into the real home directory
(`C:\Users\AFZAAL KHAN`), not a temp fixture.

## 1. No-key / no-network / no-dependency audit

- `package.json` `dependencies` and `devDependencies`: **empty** (zero packages, no lockfile).
- Source grep for `fetch(`, `http.request`, `https.request`, `node:http(s)`,
  `WebSocket`, `api_key`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `Authorization`:
  **no matches**. The product is local-only; no AI API key is used or required.
- Storage is the built-in `node:sqlite` database at `~/.agentmesh/memory.db`.

## 2. Pre-install state

All five agent configs existed except none contained `agentmesh`:

| File | Agent | Pre-state |
|---|---|---|
| `~/.claude.json` | Claude Code | 11 existing `mcpServers`, no agentmesh |
| `~/.claude/settings.json` | Claude Code hooks | existing `Stop` hooks present |
| `~/.codex/config.toml` | Codex | existing `[mcp_servers.*]` tables, no agentmesh |
| `~/.config/opencode/opencode.json` | OpenCode v2.7.0 | `mcp.servers` (8 servers) + V1 `mcp.blender` |
| `~/.cursor/mcp.json` | Cursor | `mcpServers` (5 servers) |
| `~/.gemini/settings.json` | Gemini CLI | `mcpServers` (6 servers) |

No `~/.agentmesh/install-manifest.json` existed.

## 3. Install command and output

```
node src/cli.js install
```

```
AgentMesh setup complete.

Coverage table (honest: HOOK = output-verifiable, RULES = instruction-only):
| Agent | Enforcement depth | Memory access |
|---|---|---|
| claude-code | HOOK (output-verifiable) | memory wired |
| codex | RULES (instruction-only) | memory wired |
| opencode | RULES (instruction-only) | memory wired |
| cursor | RULES (instruction-only) | memory wired |
| gemini-cli | RULES (instruction-only) | memory wired |

Stop hook registered: .claude/settings.json
Memory seeded: 2496 items (agent_config=6, mcp=5, skill=2477, tool=8).
Database: C:\Users\AFZAAL KHAN\.agentmesh\memory.db
```

The PowerShell wrapper showed `Exit code: 1` plus an
`ExperimentalWarning: SQLite is an experimental feature` stderr record.
The CLI itself exits **0** (`node src/cli.js status; echo $LASTEXITCODE` → `0`);
the non-zero wrapper status is PowerShell treating the stderr warning as a
`NativeCommandError`. The warning is expected on Node 22's built-in SQLite.

## 4. Post-install verification (real files)

- `~/.claude.json` → `mcpServers.agentmesh`: command `node.exe`, 5 args
  (`mcp-server.js --db <db> --agent claude-code`).
- `~/.cursor/mcp.json` → `mcpServers.agentmesh` present (Cursor uses the
  `mcpServers` shape — an initial `flat` adapter assumption was corrected
  before the real install).
- `~/.gemini/settings.json` → `mcpServers.agentmesh` present.
- `~/.config/opencode/opencode.json` → `mcp.servers.agentmesh` present with a
  6-element command array; pre-existing `mcp.servers.*` and the V1
  `mcp.blender` entry preserved.
- `~/.claude/settings.json` → `hooks.Stop` contains `hook-stop.js`; existing
  Stop hook preserved.
- `~/.codex/config.toml` parses with Python `tomllib`;
  `mcp_servers.agentmesh` present, 5 args, last arg `codex`.
- Install manifest snapshotted **11 files**; `agents` results for 5 agents.
- Rules block injected into the real `~/.claude/CLAUDE.md`,
  `~/.config/opencode/AGENTS.md`, `~/AGENTS.md` (Codex rules file),
  `~/.cursor/rules/agentmesh.mdc`, `~/.gemini/GEMINI.md` (created where absent).

## 5. Live MCP handshake through the exact registered command

Spawned the exact `command` + `args` from `~/.claude.json`:

```
[1] registered server: C:\Program Files\nodejs\node.exe ...\mcp-server.js --db ... --agent claude-code
[2] initialize -> agentmesh-memory 0.0.1
[3] memory_inventory -> { "agent_config": 6, "mcp": 5, "skill": 2477, "tool": 8 }
[4] memory_search 'git' -> count: 13
```

## 6. Stop hook block through the exact registered command

The exact hook command from `~/.claude/settings.json` was fed a transcript
whose last assistant message had no report:

```
[5] registered hook: "node.exe" "hook-stop.js" --db "...memory.db" --agent claude-code
[6] hook missing-report exit code: 2 (expect 2)
T16 LIVE VERIFY OK
```

Exit 2 is Claude Code's "block and feed stderr back to the model" signal.
The structural failure path writes no claim row, so the real DB was not
polluted by the negative test (`claims=0, audit=0` afterwards).

## 7. Retrieval telemetry observed in the real DB

After install, OpenCode hot-reloaded its config (its MCP client connected
without a restart) and its agent used the server. Querying `retrieval_log`:

```
events by agent: [{"agent":"claude-code","n":2},{"agent":"opencode","n":18}]
claude events: [
  {"tool":"memory_inventory","query":""},
  {"tool":"memory_search","query":"git"}
]
```

The 18 `opencode` events (13 `memory_search`, 3 `memory_list`, 2
`memory_inventory`) were produced by the live OpenCode session after the
config reload, with real queries (e.g. `composio`, `video editing film`,
`github gh repo`). This is observed DB evidence, not a simulated run.

## 8. Bugs the real run caught and fixed

1. **Cursor shape** — adapter wrote a top-level `agentmesh` key; real Cursor
   uses `mcpServers`. Fixed to the shared `mcp-servers` shape.
2. **OpenCode shape** — adapter wrote `mcp.agentmesh` with a string command;
   OpenCode v2.7.0 uses `mcp.servers.<name>` with a command **array**. Fixed;
   V1 direct entries (`mcp.blender`) are preserved.
3. **Codex gap** — Codex was rules-only (TOML not written). Added a managed
   `[mcp_servers.agentmesh]` block writer with marker-based idempotency and
   Windows-safe string escaping.
4. **Dishonest `status` table** — `agentmesh status` showed "—" (not wired)
   for agents that were in fact wired, because it only checked presence.
   Fixed with `isWired()` which inspects each real config; regression tests
   added.

## 9. Reproduce

```powershell
cd C:\Users\AFZAAL KHAN\agentmesh
npm test                      # 62 tests, 62 pass
node src/cli.js status        # coverage table + counts (exit 0)
node src/cli.js install       # idempotent; safe to run repeatedly
node src/cli.js uninstall --purge-data   # full rollback (tested: tree diff == 0)
```
