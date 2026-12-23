// src/local.mjs - The 1NEON checkout a local replay runs: its apps/api/src/cases/local-site.ts, loaded with its own tsx.


import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";


const SITE_FILE = "apps/api/src/cases/local-site.ts";
// Where to look when neither --app nor N1_1NEON_DIR names a checkout: the main one, then the branch that added it
const CHECKOUTS = ["code/business/neon1/org/neon1-1NEON", "code/business/neon1/_handoff/2026-12-23-local-replay/neon1-1NEON"];


/** The checkout to run: `dir` when given, else the first usual one that has the local site */
export function localApp(dir) {
  const tried = dir ? [resolve(dir)] : CHECKOUTS.map((c) => resolve(homedir(), c));
  const found = tried.find((d) => existsSync(`${d}/${SITE_FILE}`) && existsSync(`${d}/node_modules/tsx`));
  if (!found) throw new Error(`no 1NEON checkout with ${SITE_FILE} and node_modules (tried ${tried.join(", ")}). Pass --app <checkout> or set N1_1NEON_DIR, after npm ci there`);
  const git = (...a) => execFileSync("git", ["-C", found, ...a], { encoding: "utf8" }).trim();
  const sha = `${git("rev-parse", "--short", "HEAD")}${git("status", "--porcelain", "--untracked-files=no") ? " with local edits" : ""}`;
  return {
    dir: found,
    sha,
    /** Starts an empty dev in this process; returns { fetch, origin } */
    async load() {
      // Should anything reach for the AWS SDK, it must not find the operator's credentials
      delete process.env.AWS_PROFILE;
      Object.assign(process.env, { AWS_ACCESS_KEY_ID: "local", AWS_SECRET_ACCESS_KEY: "local", AWS_EC2_METADATA_DISABLED: "true" });
      const { tsImport } = await import(pathToFileURL(`${found}/node_modules/tsx/dist/esm/api/index.mjs`).href);
      const m = await tsImport(pathToFileURL(`${found}/${SITE_FILE}`).href, import.meta.url);
      const site = await m.localSite();
      return { fetch: site.fetch, origin: m.ORIGIN };
    },
  };
}
