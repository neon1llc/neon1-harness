// tools/big-jobs/big-jobs.test.mjs - A job's cost is bounded, its machine ends itself, and a recipe can't reach outside its checkout.
// Usage: node --test


import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { launch, price, recipe, startScript } from "./plan.mjs";

const RAW = { name: "render", instance: "c7a.4xlarge", limitMinutes: 60, minutes: 30, include: ["jobs"], run: "jobs/render.sh" };
const template = readFileSync(new URL("./worker.sh", import.meta.url), "utf8");


test("the cheapest zone wins, and the worst case counts the full limit at the capped price", () => {
  const q = price(recipe(RAW), [{ zone: "a", hourly: 2 }, { zone: "b", hourly: 1 }]);
  assert.equal(q.zone, "b");
  assert.equal(q.maxHourly, 1.3);
  assert.ok(q.expected > 0.5 && q.expected < 0.51);
  assert.ok(q.worst > (65 / 60) * 1.3 && q.worst < 1.43);
});

test("a recipe with a path outside the checkout, a flag, shell characters, or no real limit is refused", () => {
  for (const bad of [{ include: ["../secrets"] }, { include: ["/etc"] }, { include: ["-C"] }, { run: "a.sh; rm -rf /" }, { results: "." }, { limitMinutes: 0 }, { limitMinutes: 1000 }, { minutes: 90 }])
    assert.throws(() => recipe({ ...RAW, ...bad }), /recipe:/, JSON.stringify(bad));
});

test("the start script sets its shutoff before anything else and fills every value", () => {
  const script = startScript(template, recipe(RAW), "s3://b/jobs/x");
  assert.doesNotMatch(script, /@[A-Z0-9]+@/);
  const commands = script.split("\n").filter((l) => l && !l.startsWith("#") && !l.startsWith("exec "));
  assert.equal(commands[0], "shutdown -h +60");
  execFileSync("bash", ["-n"], { input: script });
});

test("the launch is one one-time spot machine with a price ceiling and a disk that goes with it", () => {
  const job = recipe(RAW);
  const args = launch({ cfg: { template: "t", subnets: { a: "subnet-a" } }, job, quote: price(job, [{ zone: "a", hourly: 1 }]), id: "render-1", script: "#!/bin/bash" });
  const value = (flag) => JSON.parse(args[args.indexOf(flag) + 1]);
  assert.equal(value("--instance-market-options").SpotOptions.MaxPrice, "1.3");
  assert.equal(value("--instance-market-options").SpotOptions.SpotInstanceType, "one-time");
  assert.equal(value("--block-device-mappings")[0].Ebs.DeleteOnTermination, true);
  assert.ok(!args.includes("--dry-run"));
});

/** Runs the start script here, with a folder for S3 and nothing that really shuts down */
function runWorker(jobScript) {
  const dir = mkdtempSync(join(tmpdir(), "n1-worker-"));
  const at = (...p) => join(dir, ...p);
  for (const p of ["bin", "s3", "src/jobs"]) mkdirSync(at(p), { recursive: true });
  writeFileSync(at("src/jobs/render.sh"), jobScript);
  execFileSync("tar", ["-czf", at("s3/input.tar.gz"), "-C", at("src"), "jobs"]);
  // s3 cp and s3 sync against the folder, "-" being standard output
  writeFileSync(at("bin/aws"), `#!/bin/bash
shift; verb=$1; shift; [ "$1" = --only-show-errors ] && shift
if [ $verb = sync ]; then mkdir -p "$1" "$2"; cp -R "$1/." "$2/"; elif [ "$2" = - ]; then cat "$1"; else cp "$1" "$2"; fi
`);
  writeFileSync(at("bin/shutdown"), `#!/bin/bash\necho "$@" >> ${at("shutdowns")}\n`);
  for (const p of ["bin/aws", "bin/shutdown"]) chmodSync(at(p), 0o755);
  const script = startScript(template, recipe(RAW), at("s3")).replaceAll("/var/log/job.log", at("job.log")).replaceAll("/tmp/done", at("done.tmp")).replace(/\/job(?=[/ ]|$)/gm, at("work"));
  execFileSync("bash", ["-c", script], { env: { ...process.env, PATH: `${at("bin")}:${process.env.PATH}` }, stdio: "ignore" });
  const read = (p) => readFileSync(at(p), "utf8").trim();
  return { read };
}

test("the machine saves results, records how the job ended, and shuts down", () => {
  const good = runWorker('echo frame > "$JOB_RESULTS/1.txt"\n');
  assert.equal(good.read("s3/results/1.txt"), "frame");
  assert.equal(good.read("s3/done"), "0");
  assert.equal(good.read("shutdowns"), "-h +60\n-h now");
  assert.equal(runWorker("exit 3\n").read("s3/done"), "3");
});
