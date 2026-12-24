// src/budget-cli.mjs - The `n1 budget` command: shows the month's limits, or runs a command inside one.
// Usage: n1 budget | n1 budget run --on evals --usd 0.20 --what "try a new judge" -- node my-eval.mjs

import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { ask, hold } from "./budget.mjs";

const cut = process.argv.indexOf("--");
const command = cut < 0 ? [] : process.argv.slice(cut + 1);
const { values, positionals } = parseArgs({
  args: process.argv.slice(3, cut < 0 ? undefined : cut),
  allowPositionals: true,
  options: { on: { type: "string" }, usd: { type: "string" }, what: { type: "string" } },
});
const usd = (micro) => `$${(micro / 1e6).toFixed(2)}`;

function show() {
  let now;
  try {
    now = ask({ do: "status" });
  } catch (error) {
    console.error(`The spending meter can't be read: ${String(error.stderr || error.message).trim().split("\n")[0]}`);
    return 3;
  }
  if (!now.ok) throw new Error(now.error ?? "the meter gave no answer");
  for (const b of now.budgets) {
    const limit = `${usd(b.base)}${b.added ? ` + ${usd(b.added)} added` : ""}`;
    console.log(`${b.name.padEnd(14)} ${usd(b.spent)} of ${limit}, ${usd(b.left)} left${b.stopped ? "  PAUSED" : ""}`);
  }
  return 0;
}

function run() {
  if (!values.on || !values.what || !(Number(values.usd) > 0) || !command.length) {
    console.error('usage: n1 budget run --on <replays|evals> --usd <estimate> --what "<job>" -- <command...>');
    return 2;
  }
  let held;
  try {
    held = hold(values.on, Number(values.usd), values.what);
  } catch (error) {
    console.error(error.message);
    return 3;
  }
  const done = spawnSync(command[0], command.slice(1), { stdio: "inherit" });
  // A command that never started used nothing
  if (done.error) console.error(`Couldn't run ${command[0]}: ${done.error.message}`);
  held.settle(done.error ? 0 : undefined);
  return done.status ?? 1;
}

function unknown() {
  console.error(`n1 budget has no "${positionals[0]}": it shows the limits, or runs a command inside one. Limits change in admin`);
  return 2;
}

process.exitCode = positionals[0] === "run" ? run() : positionals.length ? unknown() : show();
