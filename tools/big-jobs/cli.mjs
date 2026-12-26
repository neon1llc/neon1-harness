// tools/big-jobs/cli.mjs - Runs one job on a short-lived spot machine: price it, send it, collect results, leave nothing behind.
// Usage: n1 job run jobs/render.json --cap 1

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, mkdtempSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { launch, price, recipe as parse, startScript } from "./plan.mjs";

const HELP = `n1 job - one job on a short-lived AWS spot machine

  n1 job price <recipe.json>                    What it would cost; nothing starts
  n1 job run <recipe.json> [--cap 1] [--dry-run] [--resume <id>] [--root <dir>]
      Refused when the worst case is over --cap dollars. --dry-run checks permissions and starts nothing.
  n1 job watch <id>                             Follow a job again and collect its results
  n1 job stop <id>                              End its machine now
  n1 job check                                  Anything still running, scheduled, or stored

A recipe: { "name", "instance", "limitMinutes", "minutes", "diskGb", "include": [...], "run", "results" }.
Paths are relative to the recipe's Git checkout. See tools/big-jobs/README.md.`;

const env = { ...process.env, AWS_REGION: "us-east-1", AWS_DEFAULT_REGION: "us-east-1" };
if (!env.AWS_PROFILE && !env.AWS_ACCESS_KEY_ID) env.AWS_PROFILE = "neon1";

/** One AWS CLI call, parsed; stderr comes back on the error */
function aws(...args) {
  const out = execFileSync("aws", [...args, "--output", "json"], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return out.trim() ? JSON.parse(out) : {};
}
/** A file transfer, which prints no JSON */
const copy = (...args) => void execFileSync("aws", ["s3", ...args, "--only-show-errors"], { env, stdio: "inherit" });

const config = () => JSON.parse(aws("ssm", "get-parameter", "--name", "/neon1-harness/jobs/config").Parameter.Value);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const s3 = (cfg, id) => `s3://${cfg.bucket}/jobs/${id}`;

/** Today's spot price in each zone that has a subnet */
function spotPrices(cfg, instance) {
  const found = aws("ec2", "describe-spot-price-history", "--instance-types", instance, "--product-descriptions", "Linux/UNIX", "--start-time", new Date().toISOString()).SpotPriceHistory;
  return found.filter((p) => cfg.subnets[p.AvailabilityZone]).map((p) => ({ zone: p.AvailabilityZone, hourly: Number(p.SpotPrice) }));
}

const machines = (...filters) => aws("ec2", "describe-instances", "--filters", "Name=tag:neon1:job,Values=true", "Name=instance-state-name,Values=pending,running,shutting-down,stopping,stopped", ...filters).Reservations.flatMap((r) => r.Instances);
const exists = (cfg, key) => (aws("s3api", "list-objects-v2", "--bucket", cfg.bucket, "--prefix", key).Contents ?? []).length > 0;

const schedules = (prefix) => aws("scheduler", "list-schedules", "--name-prefix", prefix).Schedules ?? [];

/** Results and log so far, into <root>/<results> and <root>/.jobs/<id>.log */
function collect(cfg, id, job) {
  copy("sync", `${s3(cfg, id)}/results`, join(job.root, job.results));
  if (exists(cfg, `jobs/${id}/job.log`)) copy("cp", `${s3(cfg, id)}/job.log`, join(job.root, ".jobs", `${id}.log`));
}

/** Waits for the machine to end, collecting as it goes; then clears storage if the job succeeded */
async function watch(cfg, id) {
  const job = JSON.parse(execFileSync("aws", ["s3", "cp", `${s3(cfg, id)}/job.json`, "-"], { env, encoding: "utf8" }));
  while (machines(`Name=tag:neon1:job-id,Values=${id}`).length) {
    collect(cfg, id, job);
    await sleep(30_000);
  }
  collect(cfg, id, job);
  // With the machine gone, its outside shutoff has nothing left to do
  for (const s of schedules(`neon1-job-${id}-`)) aws("scheduler", "delete-schedule", "--name", s.Name);
  const code = exists(cfg, `jobs/${id}/done`) ? Number(execFileSync("aws", ["s3", "cp", `${s3(cfg, id)}/done`, "-"], { env, encoding: "utf8" })) : undefined;
  const hours = (Date.now() - Date.parse(job.started)) / 3_600_000;
  console.log(`cost about $${(Math.min(hours, job.limitMinutes / 60) * job.hourly).toFixed(2)} (${job.instance}, ${Math.round(hours * 60)} min at $${job.hourly}/h)`);
  if (code !== 0) {
    console.error(code === undefined ? `The machine ended before the job did (spot taken back or time limit). Rerun with --resume ${id}; finished results are kept.` : `The job failed (exit ${code}); see .jobs/${id}.log`);
    process.exitCode = 1;
    return;
  }
  copy("rm", s3(cfg, id), "--recursive");
  console.log(`done: results in ${join(job.root, job.results)}`);
  check(cfg);
}

/** Lists what a job could leave behind; storage expires by itself, machines must be none */
function check(cfg) {
  const running = machines().map((i) => `machine ${i.InstanceId} ${i.State.Name} since ${i.LaunchTime}`);
  const stored = (aws("s3api", "list-objects-v2", "--bucket", cfg.bucket).Contents ?? []).map((o) => `file ${o.Key}`);
  const disks = aws("ec2", "describe-volumes", "--filters", "Name=tag:neon1:job,Values=true", "Name=status,Values=available").Volumes.map((v) => `loose disk ${v.VolumeId}`);
  const waiting = schedules("neon1-job-").map((s) => `shutoff ${s.Name}`);
  const left = [...running, ...disks, ...stored, ...waiting];
  console.log(left.length ? left.join("\n") : "nothing running or stored");
  return left;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { cap: { type: "string", default: "1" }, "dry-run": { type: "boolean" }, resume: { type: "string" }, root: { type: "string" }, help: { type: "boolean", short: "h" } },
});
const [command, target] = positionals;

if (values.help || !command) {
  console.log(HELP);
} else if (command === "price" || command === "run") {
  if (!target) throw new Error(`${command} needs a recipe file`);
  const job = parse(JSON.parse(readFileSync(target, "utf8")));
  const root = resolve(values.root ?? execFileSync("git", ["-C", dirname(resolve(target)), "rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim());
  for (const path of [...job.include, job.run]) if (!existsSync(join(root, path))) throw new Error(`recipe names ${path}, which isn't in ${root}`);
  const cfg = config();
  const quote = price(job, spotPrices(cfg, job.instance));
  console.log(`${job.name}: ${job.instance} in ${quote.zone} at $${quote.hourly}/h; about $${quote.expected.toFixed(2)} for ${job.minutes} min, at most $${quote.worst.toFixed(2)} (${job.limitMinutes} min limit)`);
  if (command === "run") {
    const cap = Number(values.cap);
    if (!(cap > 0) || quote.worst > cap) throw new Error(`worst case $${quote.worst.toFixed(2)} is over the $${values.cap} cap; raise --cap on purpose or shorten the job`);
    const id = values.resume ?? `${job.name}-${randomUUID().slice(0, 8)}`;
    const template = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "worker.sh"), "utf8");
    const request = launch({ cfg, job, quote, id, script: startScript(template, job, s3(cfg, id)), dryRun: values["dry-run"] });
    if (values["dry-run"]) {
      try {
        aws(...request);
      } catch (error) {
        if (!String(error.stderr).includes("DryRunOperation")) throw error;
      }
      console.log("dry run: AWS would accept this launch; nothing started");
    } else {
      if (machines(`Name=tag:neon1:job-id,Values=${id}`).length) throw new Error(`${id} is still running: n1 job watch ${id}`);
      const tmp = mkdtempSync(join(tmpdir(), "n1-job-"));
      try {
        // Credentials and dependencies never travel
        const skip = [".git", "node_modules", ".env*", ".auth", "*.pem", ".expected-account", "*.tfstate*"].flatMap((p) => ["--exclude", p]);
        execFileSync("tar", ["--no-xattrs", "-czf", join(tmp, "input.tar.gz"), ...skip, "-C", root, "--", ...new Set([...job.include, job.run])], { env: { ...env, COPYFILE_DISABLE: "1" }, stdio: "inherit" });
        copy("cp", join(tmp, "input.tar.gz"), `${s3(cfg, id)}/input.tar.gz`);
        // An earlier run's end marker would read as this one's
        if (values.resume) copy("rm", `${s3(cfg, id)}/done`);
        const started = new Date();
        aws("s3api", "put-object", "--bucket", cfg.bucket, "--key", `jobs/${id}/job.json`, "--body", writeJson(tmp, { ...job, root, hourly: quote.hourly, started: started.toISOString() }));
        const instance = aws(...request).Instances[0].InstanceId;
        // A new machine can take a few seconds to be listed, and watching must not miss it
        aws("ec2", "wait", "instance-exists", "--instance-ids", instance);
        // The second, outside shutoff: a few minutes after the machine's own
        try {
          const at = new Date(started.getTime() + (job.limitMinutes + 5) * 60_000).toISOString().slice(0, 19);
          aws("scheduler", "create-schedule", "--name", `neon1-job-${id}-${Date.now()}`, "--schedule-expression", `at(${at})`, "--flexible-time-window", "Mode=OFF", "--action-after-completion", "DELETE",
            "--target", JSON.stringify({ Arn: "arn:aws:scheduler:::aws-sdk:ec2:terminateInstances", RoleArn: cfg.stopRole, Input: JSON.stringify({ InstanceIds: [instance] }) }));
        } catch (error) {
          aws("ec2", "terminate-instances", "--instance-ids", instance);
          throw error;
        }
        console.log(`started ${id} on ${instance}. Follow again: n1 job watch ${id}`);
        await watch(cfg, id);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
  }
} else if (command === "watch") {
  if (!target) throw new Error("watch needs a job id");
  await watch(config(), target);
} else if (command === "stop") {
  if (!target) throw new Error("stop needs a job id");
  const ids = machines(`Name=tag:neon1:job-id,Values=${target}`).map((i) => i.InstanceId);
  if (ids.length) aws("ec2", "terminate-instances", "--instance-ids", ...ids);
  console.log(ids.length ? `ending ${ids.join(", ")}` : `no machine for ${target}`);
} else if (command === "check") {
  check(config());
} else {
  console.log(HELP);
  process.exitCode = 1;
}

/** A JSON file for the CLI's --body */
function writeJson(dir, value) {
  const file = join(dir, "job.json");
  writeFileSync(file, JSON.stringify(value));
  return file;
}
