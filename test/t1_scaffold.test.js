import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("T1: package manifest exposes the agentmesh CLI", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.name, "agentmesh");
  assert.ok(pkg.bin.agentmesh, "bin.agentmesh missing");
});

test("T1: README carries an honest Status percentage", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, /\*\*Progress: \d+% complete\*\* \(\d+ of 18 tasks done\)/);
});
