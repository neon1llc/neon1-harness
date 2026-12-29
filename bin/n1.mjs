#!/usr/bin/env node
// bin/n1.mjs - Signs automation in to neon1's dev surfaces as a test identity and saves the session for Playwright.
// Usage: n1 signin --as test+acme.jdoe@example.com --out .auth/jdoe.json


import { parseArgs } from "node:util";
import { readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
import { Jar } from "../src/jar.mjs";
import { settings, machineKey, gateLink } from "../src/secrets.mjs";
import { gate } from "../src/surfaces/gate.mjs";
import { signIn, api } from "../src/surfaces/app.mjs";
import { hold } from "../src/budget.mjs";


// Each app surface and where its API lives; the gate is always passed first
const APPS = { "1neon": "/1NEON/api", bright: "/bright/api" };

const HELP = `n1 - machine access to neon1's dev surfaces

  n1 signin --as <email> [--surface 1neon|bright|gate] [--out <file>]
      Pass the dev gate, then sign in to the surface as <email> (a listed test identity).
      Writes Playwright storageState to <file> (mode 600), or prints only who signed in.
  n1 signup --as <email> --name <name> [--kind individual|small|medium|large|tech|nonprofit|public|other] [--org <name>] [--out <file>]
      Sign a test alias with no account up for a free 1NEON account, with no emailed code.
      --form '<json>' passes any other sign-up fields (place, link, found, ...).
  n1 clock --state <file> --org <tid> [--advance 3d]
      A test organization's own clock: read it, or move it forward (m, h, d) and run its timed passes
      (quiet-prospect and inactivity emails, decision and invoice reminders, held requests).
  n1 whoami --state <file>
      Who a saved session is, according to 1NEON.
  n1 mail --state <file> [--to <email>] [--limit <n>]
      Mail 1NEON dev kept for a test alias instead of sending it (newest first, with links).
  n1 reset --state <super session> --org <slug> [--keep people,settings,files] [--days <n>] [--note <text>]
      Reset a test organization for a scenario re-run. What it clears stays restorable from Clients >
      Archived for --days (default 14). Refuses organizations not marked as tests.

  n1 replay <CASE-ID> [--clock] [--to N] [--app <1NEON checkout>]
  n1 replay --all [-j N]
      Replay scenario cases (docs/cases/<lane>/<ID>.jsonl) as each person, against dev 1NEON running in this
      process: no network, no cost. --dev (or N1_TARGET=dev) replays one against dev.neon1.tech. See docs/replay.md.
  n1 job price|run|watch|stop|check
      One big job on a short-lived spot machine, with a dollar cap and time limit. n1 job --help.
  n1 budget
      This month's spending limits: spent, left, and what is stopped.
  n1 budget run --on <replays|evals> --usd <estimate> --what "<job>" -- <command...>
      Take room for a command that costs money and doesn't ask by itself, run it, and count the estimate.

Settings come from SSM /neon1-harness/<N1_ENV>/config (default dev) or N1_CONFIG_FILE; see docs/signin.md.`;


/** Saved session, readable only by this user */
function save(file, state) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(state, null, 2), { mode: 0o600 });
  // The mode above applies only to a new file
  chmodSync(file, 0o600);
}

/** A jar rebuilt from a saved storageState */
function load(file, site) {
  const jar = new Jar(site);
  for (const c of JSON.parse(readFileSync(file, "utf8")).cookies) jar.cookies.set(`${c.name}|${c.path}`, c);
  return jar;
}


// replay has its own options; hand it everything after the command
if (process.argv[2] === "replay") {
  process.argv.splice(2, 1);
  await import("../src/replay.mjs");
  process.exit(process.exitCode ?? 0);
}

// And job
if (process.argv[2] === "job") {
  process.argv.splice(2, 1);
  await import("../tools/big-jobs/cli.mjs");
  process.exit(process.exitCode ?? 0);
}

// So does budget, whose command comes after --
if (process.argv[2] === "budget") {
  await import("../src/budget-cli.mjs");
  process.exit(process.exitCode ?? 0);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { as: { type: "string" }, surface: { type: "string", default: "1neon" }, out: { type: "string" }, state: { type: "string" }, name: { type: "string" }, kind: { type: "string", default: "individual" }, org: { type: "string" }, form: { type: "string" }, org: { type: "string" }, advance: { type: "string" }, to: { type: "string" }, limit: { type: "string" }, keep: { type: "string" }, days: { type: "string" }, note: { type: "string" }, help: { type: "boolean", short: "h" } },
});
const [command] = positionals;

if (values.help || !command) {
  console.log(HELP);
  process.exit(0);
}

const cfg = await settings();
const site = cfg.site;

if (command === "signin") {
  if (!values.as) throw new Error("signin needs --as <email>");
  const key = await machineKey(cfg);
  const jar = new Jar(site);
  await gate({ jar, site, link: await gateLink(cfg), key, identity: cfg.gateIdentity });
  if (APPS[values.surface]) await signIn({ jar, site, base: APPS[values.surface], key, identity: values.as.toLowerCase() });
  else if (values.surface !== "gate") throw new Error(`unknown surface ${values.surface}`);
  if (values.out) save(values.out, jar.state());
  console.log(`signed in to ${values.surface} on ${site} as ${values.as}${values.out ? ` -> ${values.out}` : ""}`);
} else if (command === "signup") {
  if (!values.as || !values.name) throw new Error("signup needs --as <email> and --name <name>");
  const signup = { name: values.name, kind: values.kind, ...(values.org ? { org: values.org } : {}), ...(values.form ? JSON.parse(values.form) : {}) };
  const key = await machineKey(cfg);
  const jar = new Jar(site);
  await gate({ jar, site, link: await gateLink(cfg), key, identity: cfg.gateIdentity });
  await signIn({ jar, site, base: APPS["1neon"], key, identity: values.as.toLowerCase(), signup });
  if (values.out) save(values.out, jar.state());
  console.log(`signed up on ${site} as ${values.as}${values.out ? ` -> ${values.out}` : ""}`);
} else if (command === "clock") {
  if (!values.state || !values.org) throw new Error("clock needs --state <file> and --org <tid>");
  const init = values.advance ? { method: "POST", body: JSON.stringify({ advance: values.advance }) } : {};
  // An advance runs the organization's timed passes, which costs money, so it needs room like a replay's
  // $0.0002 covers up to three days; a longer advance runs the passes once for each day it crosses
  const days = Number(/^(\d+)d$/.exec(values.advance ?? "")?.[1] ?? 0);
  const held = values.advance ? hold("replays", 0.0002 * Math.max(1, Math.ceil(days / 3)), `clock ${values.advance}`) : undefined;
  const res = await api(load(values.state, site), site, APPS["1neon"], `/t/${values.org}/dev/clock`, init).finally(() => held?.settle());
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`clock refused (${res.status} ${out.error ?? ""})`);
  console.log(JSON.stringify(out));
} else if (command === "whoami") {
  if (!values.state) throw new Error("whoami needs --state <file>");
  const res = await api(load(values.state, site), site, APPS["1neon"], "/me");
  const me = await res.json().catch(() => ({}));
  console.log(res.ok ? JSON.stringify({ email: me.user?.email ?? me.email, name: me.user?.name ?? me.name, operator: me.operator ?? me.user?.operator }) : `not signed in (${res.status})`);
} else if (command === "mail") {
  if (!values.state) throw new Error("mail needs --state <file>");
  const q = new URLSearchParams({ ...(values.to ? { to: values.to } : {}), ...(values.limit ? { limit: values.limit } : {}) });
  const res = await api(load(values.state, site), site, APPS["1neon"], `/dev/mail?${q}`);
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`mail refused (${res.status} ${out.error ?? ""})`);
  for (const m of out.mail) console.log(JSON.stringify({ at: m.at, subject: m.subject, links: m.links }));
} else if (command === "reset") {
  if (!values.state || !values.org) throw new Error("reset needs --state <super session> and --org <slug>");
  const jar = load(values.state, site);
  const me = await (await api(jar, site, APPS["1neon"], "/me")).json().catch(() => ({}));
  const org = (me.orgs ?? []).find((o) => o.slug === values.org || o.id === values.org);
  if (!org) throw new Error(`no organization ${values.org} for this session (sign in as super)`);
  // Scenario re-runs reset test organizations only; a client's reset needs its written request, in the portal
  if (!org.test) throw new Error(`${org.name} isn't marked as a test organization`);
  const kept = new Set((values.keep ?? "").split(",").map((x) => x.trim()).filter(Boolean));
  for (const x of kept) if (!["people", "settings", "files"].includes(x)) throw new Error(`--keep takes people, settings, files (got ${x})`);
  const body = { confirm: org.name, days: Number(values.days ?? 14), keep: { people: kept.has("people"), settings: kept.has("settings"), files: kept.has("files") }, request: values.note ?? "harness scenario re-run" };
  const res = await api(jar, site, APPS["1neon"], `/orgs/${org.id}/reset`, { method: "POST", body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`reset refused (${res.status} ${out.error ?? ""}: ${out.message ?? ""})${out.error === "fresh_auth_required" ? " - sign in again for a fresh session" : ""}`);
  console.log(JSON.stringify({ reset: org.name, kept: [...kept], rows: out.rows, files: out.files, restorableUntil: out.purgeOn }));
} else {
  console.log(HELP);
  process.exit(1);
}
