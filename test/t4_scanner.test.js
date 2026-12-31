import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectAgents, scanSkills, scanMcpConfigs, scanRepos, scanTools } from "../src/scanner.js";

function fixture() {
  const home = mkdtempSync(join(tmpdir(), "agentmesh-home-"));
  // fake agent installs
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(join(home, ".claude/CLAUDE.md"), "# rules");
  mkdirSync(join(home, ".codex"), { recursive: true });
  writeFileSync(join(home, ".codex/config.toml"), "model = 'x'");
  mkdirSync(join(home, ".config/opencode/skills/ui-craft"), { recursive: true });
  writeFileSync(join(home, ".config/opencode/skills/ui-craft/SKILL.md"), "---\nname: ui-craft\n---");
  writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { playwright: {} } }));
  mkdirSync(join(home, "projects/cool/.git"), { recursive: true });
  mkdirSync(join(home, "projects/cool/src"), { recursive: true });
  return home;
}

test("T4: detectAgents finds installed agents and marks absent ones", (t) => {
  const home = fixture();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const agents = detectAgents(home);
  const byName = Object.fromEntries(agents.map((a) => [a.name, a]));
  assert.equal(byName["claude-code"].meta.present, true);
  assert.equal(byName["codex"].meta.present, true);
  assert.equal(byName["gemini-cli"].meta.present, false);
  assert.ok(agents.every((a) => a.path.startsWith(home)), "paths must be under the given home");
});

test("T4: scanSkills only counts dirs with SKILL.md", (t) => {
  const home = fixture();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, ".claude/skills/not-a-skill"), { recursive: true });
  const skills = scanSkills(home);
  assert.deepEqual(skills.map((s) => s.name), ["ui-craft"]);
});

test("T4: scanMcpConfigs extracts server names from JSON, flags unparsed TOML", (t) => {
  const home = fixture();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const mcps = scanMcpConfigs(home);
  const claude = mcps.find((m) => m.name === ".claude.json");
  assert.deepEqual(claude.meta.servers, ["playwright"]);
  const codex = mcps.find((m) => m.name === ".codex/config.toml");
  assert.equal(codex.meta.parsed, false);
});

test("T4: scanRepos finds .git roots, stops at repo boundary, depth-limited", (t) => {
  const home = fixture();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repos = scanRepos([home], 3);
  assert.deepEqual(repos.map((r) => r.name), ["cool"]);
});

test("T4: scanTools only returns binaries actually present on the given PATH", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agentmesh-bin-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = process.platform === "win32" ? "git.exe" : "git";
  writeFileSync(join(dir, fake), "");
  const tools = scanTools([dir, join(dir, "empty-missing")]);
  assert.deepEqual(tools.map((x) => x.name), ["git"]);
  assert.deepEqual(scanTools([]), []);
});
