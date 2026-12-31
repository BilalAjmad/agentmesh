# Tasks (strict order — one completes, verified, then next)

Rule: har task tabhi complete hai jab uska verify step green ho. Phir hi agla task.

- [x] T1 Repo scaffold — verify: `npm test` runs, repo inits
- [x] T2 Spec final — verify: `docs/spec.md` + this file exist, checklist reviewed
- [x] T3 memory-core: SQLite schema + CRUD + markdown export — verify: unit tests green
- [x] T4 Scanner (skills/repos/MCPs/tools/configs, win/mac/linux path matrix) — verify: real-machine counts
- [x] T5 MCP server exposing memory read/write/search — verify: client call round-trip
- [x] T6 Agent registry: config paths + adapter templates — verify: template snapshot tests
- [x] T7 Installer: detect → backup → inject → idempotent — verify: 2x run = no dupes
- [x] T8 Seed: post-install scan fills memory — verify: scan count == DB rows
- [x] T9 Watcher: config dirs → auto-add — verify: new MCP install produces DB row
- [x] T10 Rules injection: USAGE REPORT instruction per agent — verify: rendered config contains text
- [x] T11 Stop hook (Claude Code): missing footer → retry/block — verify: negative test blocks
- [ ] T12 Telemetry: retrieval event log — verify: one event row per memory call
- [ ] T13 Cross-check: claim vs log mismatch → block + audit — verify: lying-report test fails
- [ ] T14 Coverage report: per-agent enforcement table — verify: table printed at install end
- [ ] T15 Uninstall: reverse + restore backups — verify: diff == zero
- [ ] T16 Windows primary run + no-key check — verify: real run log
- [ ] T17 README setup + honest limitations — verify: instructions followable
- [ ] T18 GitHub publish (BilalAjmad) + Status % on every push — verify: repo URL live
