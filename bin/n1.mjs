#!/usr/bin/env node
// bin/n1.mjs - Signs automation in to neon1's dev surfaces as a test identity and saves the session for Playwright.
// Usage: n1 signin --as test+acme.jdoe@example.com --out .auth/jdoe.json


import { parseArgs } from "node:util";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Jar } from "../src/jar.mjs";
import { settings, machineKey, gateLink } from "../src/secrets.mjs";
import { gate } from "../src/surfaces/gate.mjs";
import { signIn, api } from "../src/surfaces/app.mjs";


// Each app surface and where its API lives; the gate is always passed first
const APPS = { "1neon": "/1NEON/api", bright: "/bright/api" };

const HELP = `n1 - machine access to neon1's dev surfaces

  n1 signin --as <email> [--surface 1neon|bright|gate] [--out <file>]
      Pass the dev gate, then sign in to the surface as <email> (a listed test identity).
      Writes Playwright storageState to <file> (mode 600), or prints only who signed in.
  n1 signup --as <email> --name <name> [--kind individual|business|...] [--org <name>] [--out <file>]
      Sign a test alias with no account up for a free 1NEON account, with no emailed code.
      --form '<json>' passes any other sign-up fields (place, link, found, ...).
  n1 whoami --state <file>
      Who a saved session is, according to 1NEON.
  n1 mail --state <file> [--to <email>] [--limit <n>]
      Mail 1NEON dev kept for a test alias instead of sending it (newest first, with links).

Settings come from SSM /neon1-harness/<N1_ENV>/config (default dev) or N1_CONFIG_FILE; see README.`;


/** Saved session, readable only by this user */
function save(file, state) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(state, null, 2), { mode: 0o600 });
}

/** A jar rebuilt from a saved storageState */
function load(file, site) {
  const jar = new Jar(site);
  for (const c of JSON.parse(readFileSync(file, "utf8")).cookies) jar.cookies.set(`${c.name}|${c.path}`, c);
  return jar;
}


const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { as: { type: "string" }, surface: { type: "string", default: "1neon" }, out: { type: "string" }, state: { type: "string" }, name: { type: "string" }, kind: { type: "string", default: "individual" }, org: { type: "string" }, form: { type: "string" }, to: { type: "string" }, limit: { type: "string" }, help: { type: "boolean", short: "h" } },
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
} else {
  console.log(HELP);
  process.exit(1);
}
