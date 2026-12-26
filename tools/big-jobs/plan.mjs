// tools/big-jobs/plan.mjs - The parts of a job that need no AWS call: recipe checks, the price, and the launch request.
// Usage: import { recipe, price, launch } from "./plan.mjs"

// Plain relative paths only: these reach a shell on the machine and the tar command here
const PATH = /^(?!\/|-)(?!.*(^|\/)\.\.(\/|$))[\w./-]+$/;
const DISK_GB_MONTH = 0.08;
const ADDRESS_HOUR = 0.005;
// Spot prices drift during a run; the machine is never billed above this multiple of today's
const HEADROOM = 1.3;

/** The recipe with its defaults, or an error naming the field */
export function recipe(raw) {
  const job = { diskGb: 40, results: "out", ...raw };
  job.minutes ??= job.limitMinutes;
  const need = (ok, what) => {
    if (!ok) throw new Error(`recipe: ${what}`);
  };
  need(/^[a-z0-9-]{1,30}$/.test(job.name ?? ""), "name is lowercase letters, digits, and dashes, 30 at most");
  need(/^[a-z0-9-]+\.[a-z0-9]+$/.test(job.instance ?? ""), "instance is an EC2 type, such as c7a.4xlarge");
  need(Number.isInteger(job.limitMinutes) && job.limitMinutes >= 5 && job.limitMinutes <= 360, "limitMinutes is 5 to 360");
  need(job.minutes > 0 && job.minutes <= job.limitMinutes, "minutes (the expected time) is at most limitMinutes");
  need(Number.isInteger(job.diskGb) && job.diskGb >= 8 && job.diskGb <= 500, "diskGb is 8 to 500");
  need(Array.isArray(job.include) && job.include.every((p) => PATH.test(p)), "include is a list of paths inside the checkout");
  need(PATH.test(job.run ?? ""), "run is a script inside the checkout");
  need(PATH.test(job.results) && job.results !== ".", "results is a folder inside the checkout");
  return job;
}

/** The cheapest zone, the expected cost, and the most it can cost */
export function price(job, zones) {
  if (!zones.length) throw new Error(`no spot price for ${job.instance} in us-east-1`);
  const { zone, hourly } = zones.reduce((a, b) => (b.hourly < a.hourly ? b : a));
  const maxHourly = Math.ceil(hourly * HEADROOM * 1e4) / 1e4;
  const extras = ADDRESS_HOUR + (job.diskGb * DISK_GB_MONTH) / 730;
  // The outside shutoff runs five minutes after the machine's own
  return { zone, hourly, maxHourly, expected: (job.minutes / 60) * (hourly + extras), worst: ((job.limitMinutes + 5) / 60) * (maxHourly + extras) };
}

/** The worker script with this job's values */
export function startScript(template, job, s3) {
  const values = { LIMIT: job.limitMinutes, S3: s3, RESULTS: job.results, RUN: job.run };
  return template.replace(/@([A-Z0-9]+)@/g, (whole, key) => String(values[key] ?? whole));
}

/** The run-instances call: one one-time spot machine, capped price, tagged with the job */
export function launch({ cfg, job, quote, id, script, dryRun }) {
  const tags = [{ Key: "Name", Value: `neon1-job-${job.name}` }, { Key: "Project", Value: "neon1-jobs" }, { Key: "neon1:job", Value: "true" }, { Key: "neon1:job-id", Value: id }];
  return [
    "ec2", "run-instances", "--count", "1", "--instance-type", job.instance, "--subnet-id", cfg.subnets[quote.zone],
    "--launch-template", `LaunchTemplateName=${cfg.template}`,
    "--instance-market-options", JSON.stringify({ MarketType: "spot", SpotOptions: { SpotInstanceType: "one-time", InstanceInterruptionBehavior: "terminate", MaxPrice: String(quote.maxHourly) } }),
    "--block-device-mappings", JSON.stringify([{ DeviceName: "/dev/xvda", Ebs: { VolumeSize: job.diskGb, VolumeType: "gp3", DeleteOnTermination: true } }]),
    "--tag-specifications", JSON.stringify([{ ResourceType: "instance", Tags: tags }, { ResourceType: "volume", Tags: tags }]),
    "--user-data", script,
    ...(dryRun ? ["--dry-run"] : []),
  ];
}
