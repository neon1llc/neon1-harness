// test/replay-budget.test.mjs - A dev replay asks the meter before anything else, so a refusal changes nothing.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const bin = fileURLToPath(new URL("../bin/n1.mjs", import.meta.url));

test("a refused meter leaves a --reset run's organization and state as they were", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "n1-replay-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "cases", "custom_software"), { recursive: true });
  writeFileSync(join(dir, "cases", "custom_software", "CSW-E01.jsonl"), JSON.stringify({ cast: [] }) + "\n");
  const state = JSON.stringify({ bound: { "org:main": "t1" }, versions: {}, results: [], next: 4 });
  writeFileSync(join(dir, "state-CSW-E01.json"), state);
  // A stand-in AWS CLI: it notes what was asked, and the meter says no
  writeFileSync(join(dir, "aws"), `#!/bin/sh\necho "$1 $2" >> "${dir}/asked"\necho '{"ok":false,"message":"Test replays is paused"}None'\n`);
  chmodSync(join(dir, "aws"), 0o755);
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, HOME: dir, N1_POOL_ID: "us-east-1_test", AWS_PROFILE: "none", AWS_ENDPOINT_URL: "http://127.0.0.1:9" };
  const run = spawnSync(process.execPath, [bin, "replay", "CSW-E01", "--dev", "--reset", "--cases", join(dir, "cases"), "--state-dir", dir], { env, encoding: "utf8", timeout: 30_000 });
  assert.equal(run.status, 3, run.stdout + run.stderr);
  assert.match(run.stderr, /paused/);
  assert.equal(readFileSync(join(dir, "asked"), "utf8"), "lambda invoke\n");
  assert.equal(readFileSync(join(dir, "state-CSW-E01.json"), "utf8"), state);
});
