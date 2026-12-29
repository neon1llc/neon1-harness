// src/secrets.mjs - Where the harness finds its key and settings: the environment, then the macOS Keychain, then
// SSM. Nothing secret or identifying lives in this repository; see docs/signin.md, "Settings".


import { execFileSync } from "node:child_process";


/** A Keychain item's value, or undefined where there is no Keychain or no such item */
function keychain(service) {
  if (process.platform !== "darwin" || !service) return undefined;
  try {
    return execFileSync("security", ["find-generic-password", "-s", service, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined;
  } catch {
    return undefined;
  }
}

/** SSM SecureString values by name, decrypted, using the ambient AWS credentials (AWS_PROFILE) */
async function ssm(names) {
  const { SSMClient, GetParametersCommand } = await import("@aws-sdk/client-ssm");
  const out = await new SSMClient({ region: process.env.AWS_REGION ?? "us-east-1" }).send(new GetParametersCommand({ Names: names, WithDecryption: true }));
  return Object.fromEntries((out.Parameters ?? []).map((p) => [p.Name, p.Value]));
}


/**
 * The environment's settings: one JSON SecureString (N1_CONFIG_PARAM, default /neon1-harness/<env>/config) or a
 * JSON file (N1_CONFIG_FILE). Shape: { site, gateIdentity, pool, params: { machineKey, gateLink }, keychain: { machineKey } }
 */
export async function settings(env = process.env.N1_ENV ?? "dev") {
  if (process.env.N1_CONFIG_FILE) {
    const { readFileSync } = await import("node:fs");
    return JSON.parse(readFileSync(process.env.N1_CONFIG_FILE, "utf8"));
  }
  const name = process.env.N1_CONFIG_PARAM ?? `/neon1-harness/${env}/config`;
  const v = (await ssm([name]))[name];
  if (!v) throw new Error(`no harness settings at SSM ${name} (or set N1_CONFIG_FILE)`);
  return JSON.parse(v);
}

/** The machine key: N1_MACHINE_KEY, the Keychain item the settings name, or the SSM parameter they name */
export async function machineKey(cfg) {
  const fromEnv = process.env.N1_MACHINE_KEY ?? keychain(cfg.keychain?.machineKey);
  if (fromEnv) return fromEnv;
  const v = (await ssm([cfg.params.machineKey]))[cfg.params.machineKey];
  if (!v) throw new Error("no machine key in the environment, Keychain, or SSM");
  return v;
}

/** The gate's private link key: N1_GATE_LINK or the SSM parameter the settings name */
export async function gateLink(cfg) {
  if (process.env.N1_GATE_LINK) return process.env.N1_GATE_LINK;
  const v = (await ssm([cfg.params.gateLink]))[cfg.params.gateLink];
  if (!v) throw new Error("no gate link key in the environment or SSM");
  return v;
}
