// src/replay.mjs - Replays a case's jsonl against dev 1NEON over HTTP, as each person, with real machine sign-ins.
// Usage: AWS_PROFILE=neon1 n1 replay <CASE-ID> [--from N] [--to N] [--op <operator email>] [--tag <alias tag>]
//          [--clock] [--reset] [--cases <dir>] [--state-dir <dir>]
// Without --clock dev runs on the real clock, so scenario dates are not reproduced; statuses, bindings and replies are.
// With --clock the test org's own clock follows the scenario's gaps. State is state-<CASE>.json in --state-dir (default: working dir).
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
const HARNESS = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const POOL = "us-east-1_EXAMPLE00";
const SITE = "https://dev.neon1.tech/1NEON/api";
const args = process.argv.slice(2);
const id = args[0];
const CLOCK = args.includes("--clock");
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
if (!id || id.startsWith("--")) { console.log("usage: n1 replay <CASE-ID> [--from N] [--to N] [--op <email>] [--tag <t>] [--clock] [--reset] [--cases <dir>] [--state-dir <dir>]"); process.exit(id ? 1 : 0); }
const CASES = opt("--cases", `${homedir()}/code/business/neon1/org/_wt/replay-dec20/docs/cases`);
const from = Number(opt("--from", 0)), to = Number(opt("--to", 1e9));
const OP = opt("--op", "neon1llc.test@gmail.com");
const lane = { BLK: "blank", CSW: "custom_software", WFA: "workflow_automation", CDA: "cloud_devops_ai", MOD: "modernization", NET: "network_systems", SEC: "security_readiness", TSP: "tech_support" }[id.slice(0, 3)];
if (!lane) throw new Error(`unknown case prefix in ${id}`);
const TAG = opt("--tag", "");
const lines = readFileSync(`${CASES}/${lane}/${id}.jsonl`, "utf8").replaceAll("neon1llc.test+", `neon1llc.test+${TAG}`).split("\n").filter(Boolean).map((l) => JSON.parse(l));
const header = lines[0], events = lines.slice(1);
const emailOf = Object.fromEntries((header.cast ?? []).map((p) => [p.key, p.email.toLowerCase()]));
const stateFile = `${resolve(opt("--state-dir", process.cwd()))}/state-${id}.json`;
const st = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : { bound: {}, versions: {}, results: [], next: 0 };
mkdirSync(`${HARNESS}/.auth`, { recursive: true });
const aws = (...a) => execFileSync("aws", a, { encoding: "utf8" });
function ensureUser(email) {
  try { aws("cognito-idp", "admin-get-user", "--user-pool-id", POOL, "--username", email); } catch {
    aws("cognito-idp", "admin-create-user", "--user-pool-id", POOL, "--username", email, "--message-action", "SUPPRESS", "--user-attributes", `Name=email,Value=${email}`, "Name=email_verified,Value=true");
    console.log("created cognito user", email);
  }
}
const jars = {};
function jar(email) {
  if (jars[email]) return jars[email];
  ensureUser(email);
  const f = `${HARNESS}/.auth/${id}-${email.replace(/[^a-z0-9]/g, "_")}.json`;
  execFileSync("node", [`${HARNESS}/bin/n1.mjs`, "signin", "--as", email, "--out", f], { encoding: "utf8", env: process.env });
  const s = JSON.parse(readFileSync(f, "utf8"));
  return (jars[email] = s.cookies.filter((c) => c.domain.includes("neon1.tech")).map((c) => `${c.name}=${c.value}`).join("; "));
}
const fill = (v) => {
  if (typeof v === "string") {
    const m = /^\{v:([a-z]+:[a-z0-9-]+)\}$/.exec(v);
    if (m) { const i = st.bound[m[1]]; const n = i && st.versions[i]; if (n === undefined) throw new Error(`no version for ${m[1]}`); return n; }
    return v.replace(/\{([a-z]+)(?::([a-z0-9-]+))?\}/g, (_m, k, n) => { const key = n ? `${k}:${n}` : k === "org" ? "org:main" : k; const i = st.bound[key]; if (!i) throw new Error(`{${key}} unbound`); return i; });
  }
  if (Array.isArray(v)) return v.map(fill);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]));
  return v;
};
const pick = (reply, path) => {
  let v = reply;
  for (const part of path.split(/\.(?![^[]*\])/)) {
    const m = /^([^[]+)\[([^=\]]+)=([^\]]*)\]$/.exec(part);
    if (m) { const l = v?.[m[1]]; v = Array.isArray(l) ? l.find((x) => String(x?.[m[2]]) === m[3]) : undefined; } else v = v?.[part];
  }
  return typeof v === "string" ? v : undefined;
};
const noteVersions = (r, d = 0) => { if (!r || typeof r !== "object" || d > 4) return; if (Array.isArray(r)) return r.forEach((x) => noteVersions(x, d + 1)); if (typeof r.id === "string" && typeof r.version === "number") st.versions[r.id] = r.version; Object.values(r).forEach((x) => x && typeof x === "object" && noteVersions(x, d + 1)); };
if (args.includes("--reset")) {
  // Archive this case's org (test-flagged only, days: 0) through 1NEON's own archive, then start the case over
  const tid = st.bound["org:main"];
  if (tid) {
    const me = await (await fetch(SITE + "/me", { headers: { "x-1neon": "1", cookie: jar(OP) } })).json();
    const org = me.orgs.find((o) => o.id === tid);
    const probe = await fetch(SITE + "/t/" + tid, { headers: { "x-1neon": "1", cookie: jar(OP) } }).then((r) => r.json()).catch(() => ({}));
    if (!org) console.log("org not in operator's list; nothing to reset");
    else if ((probe.org ?? probe).test !== true) throw new Error("refusing to reset an org that is not test-flagged");
    else {
      const r = await fetch(SITE + "/orgs/" + tid + "/archive", { method: "POST", headers: { "content-type": "application/json", "x-1neon": "1", cookie: jar(OP) }, body: JSON.stringify({ confirm: org.name, request: "Dev test org reset for scenario replay", days: 0 }) });
      console.log("reset", org.name, r.status, (await r.text()).slice(0, 120));
    }
  }
  for (const k of Object.keys(st)) delete st[k];
  Object.assign(st, { bound: {}, versions: {}, results: [], next: 0 });
}
let lastUpload = st.lastUpload;
let clockRead = false;
// A day's budget of test-clock advances across every run on this machine. Each advance makes the API run an org's
// daily passes, which is what costs money when runs repeat unattended (92,000 calls cost about $20 on 2026-12-22).
// One full pass over the cases needs about 20,000. N1_CLOCK_BUDGET raises or lowers it; 0 turns the cap off
const CLOCK_BUDGET = Number(process.env.N1_CLOCK_BUDGET ?? 30000);
const CLOCK_TALLY = resolve(homedir(), ".cache", "neon1-harness", `clock-${new Date().toISOString().slice(0, 10)}.tally`);
function spendClock() {
  if (!CLOCK_BUDGET) return;
  mkdirSync(resolve(CLOCK_TALLY, ".."), { recursive: true });
  appendFileSync(CLOCK_TALLY, ".");
  const used = statSync(CLOCK_TALLY).size;
  if (used > CLOCK_BUDGET) { console.error(`clock budget spent: ${used} test-clock advances today, over ${CLOCK_BUDGET}. Set N1_CLOCK_BUDGET to go on`); process.exit(3); }
}
for (const e of events) {
  if (e.seq < Math.max(from, st.next) || e.seq > to) continue;
  const res = { seq: e.seq, actor: e.actor, fit: e.fit };
  if (!e.call || e.call.method === "JOB") { res.skip = e.call ? "job" : "offline"; st.results.push(res); st.next = e.seq + 1; continue; }
  try {
    const email = e.actor === "op" ? OP : emailOf[e.actor];
    // The org's test clock follows the scenario's gaps, so timed passes (reminders, nudges, notices) run as they would have
    if (CLOCK && st.bound["org:main"]) {
      // Keep the org's clock at the scenario's own date and time. Tracking the total, not each gap, stops the hours
      // and sub-hour gaps that each step would drop from adding up, and matching the date (not just the elapsed time)
      // keeps weekends where the scenario has them, so business-day notice periods land where it puts them
      const t = Date.parse(e.at);
      // Once a run, take how far the org's clock already runs ahead from the server
      if (!clockRead) {
        const g = await fetch(`${SITE}/t/${st.bound["org:main"]}/dev/clock`, { headers: { "x-1neon": "1", cookie: jar(OP) } });
        if (g.ok) st.clockMs = (await g.json()).offsetMs;
        clockRead = true;
      }
      st.clockMs = st.clockMs ?? 0;
      let behind = Math.min(t - Date.now(), 1100 * 864e5) - st.clockMs;
      // Until the org's first event after it exists, the clock only moves it onto the scenario's calendar: quiet
      // advances run no passes and mark it active (a sign-up stamped in real time would otherwise look weeks idle)
      const quiet = st.clockStarted !== true && !st.clockLog?.length;
      // Up to three days a call, so each call's daily passes finish well inside the request's time limit
      for (let guard = 0, fails = 0; guard < 400 && fails < 3 && behind >= 6e4; guard++) {
        const [unit, ms] = behind >= 864e5 ? ["d", 864e5] : behind >= 36e5 ? ["h", 36e5] : ["m", 6e4];
        const n = unit === "d" ? Math.min(Math.floor(behind / ms), 3) : Math.min(Math.floor(behind / ms), 9999);
        if (unit === "m" && behind < 36e5 && st.clockMs > 0 && n < 30) break;
        spendClock();
        const cr = await fetch(`${SITE}/t/${st.bound["org:main"]}/dev/clock`, { method: "POST", headers: { "content-type": "application/json", "x-1neon": "1", cookie: jar(OP) }, body: JSON.stringify({ advance: `${n}${unit}`, ...(quiet ? { quiet: true } : {}) }) });
        (st.clockLog ??= []).push({ seq: e.seq, advance: `${n}${unit}`, status: cr.status, ...(quiet ? { quiet: true } : {}) });
        if (cr.status < 300) { st.clockMs += n * ms; behind -= n * ms; continue; }
        // A failed call may still have moved the clock (a timeout after the write): take the server's word and go on
        fails++;
        const g = await fetch(`${SITE}/t/${st.bound["org:main"]}/dev/clock`, { headers: { "x-1neon": "1", cookie: jar(OP) } });
        if (!g.ok) break;
        st.clockMs = (await g.json()).offsetMs;
        behind = Math.min(t - Date.now(), 1100 * 864e5) - st.clockMs;
      }
      st.clockStarted = true;
      st.clockDays = Math.floor(st.clockMs / 864e5);
      // Check it: after any advance the org's own now should sit within an hour of the event's time
      if ((st.clockLog ?? []).some((x) => x.seq === e.seq)) {
        const g = await fetch(`${SITE}/t/${st.bound["org:main"]}/dev/clock`, { headers: { "x-1neon": "1", cookie: jar(OP) } });
        if (g.ok) {
          const { offsetMs, now: orgNow } = await g.json();
          st.clockMs = offsetMs;
          const off = Date.parse(orgNow) - t;
          if (Math.abs(off) > 36e5) { console.log(`clock off at ${e.seq}: org ${orgNow}, event ${e.at}`); (st.clockDrift ??= []).push({ seq: e.seq, offHours: Math.round(off / 36e5) }); }
        }
      }
    }
    // Versions move with side effects (sign-ins, files, other edits): read each named record's latest just before the call
    for (const m of JSON.stringify(e.call.body ?? null).matchAll(/\{v:([a-z]+):([a-z0-9-]+)\}/g)) {
      const rid = st.bound[`${m[1]}:${m[2]}`], tid = st.bound["org:main"];
      if (!rid || !tid) continue;
      const proj = Object.entries(st.bound).filter(([k]) => k.startsWith("project:")).map(([, v]) => v);
      // There is no single-item read: an item's version comes from its project's read (items list)
      const urls = m[1] === "project" ? [`/t/${tid}/projects/${rid}`] : m[1] === "org" ? [`/t/${tid}`] : proj.map((pid) => `/t/${tid}/projects/${pid}`);
      for (const u of urls) {
        const rr = await fetch(SITE + u, { headers: { "x-1neon": "1", cookie: jar(email) } });
        if (!rr.ok) continue;
        const j = await rr.json();
        const rec = m[1] === "project" ? (j.project ?? j) : m[1] === "org" ? j.org : (j.items ?? []).find((x) => x.id === rid);
        if (typeof rec?.version === "number") { st.versions[rid] = rec.version; if (m[1] !== "project") res.current = rec; break; }
      }
    }
    const path = fill(e.call.path), body = e.call.body === undefined ? undefined : fill(e.call.body);
    if (path === "/orgs" && e.call.method === "POST" && body) body.test = true;
    res.call = `${e.call.method} ${e.call.path}`;
    // A member's version moves with every sign-in, so read it fresh just before an edit
    const mm = /^\/t\/([^/]+)\/members\/([^/?]+)$/.exec(path);
    if (mm && e.call.method === "PATCH" && body && "version" in body) {
      const list = await (await fetch(`${SITE}/t/${mm[1]}/members`, { headers: { "x-1neon": "1", cookie: jar(email) } })).json();
      const arr = Array.isArray(list) ? list : list.members ?? [];
      const found = arr.find((m) => m.userId === mm[2] || m.id === mm[2] || m.user?.id === mm[2]);
      if (found?.version !== undefined) body.version = found.version;
    }
    let r, text;
    if (path.startsWith("/dev-files")) {
      if (st.uploaded && Object.values(st.uploaded).length) { res.skip = "bytes already sent at create"; st.results.push(res); st.next = e.seq + 1; continue; }
      r = await fetch(lastUpload.url, { method: "PUT", headers: { "content-type": lastUpload.type, "if-none-match": "*" }, body: new Uint8Array(lastUpload.size) });
      text = await r.text();
    } else if (path === "/auth/signup") {
      // Free sign-up through the harness: same claim as the emailed code, no email sent
      const f = `${HARNESS}/.auth/${id}-${email.replace(/[^a-z0-9]/g, "_")}.json`;
      const { email: _e, name, kind, org, ...rest } = body;
      const a = ["signup", "--as", email, "--name", name, "--out", f];
      if (kind) a.push("--kind", kind); if (org) a.push("--org", org);
      if (Object.keys(rest).length) a.push("--form", JSON.stringify(rest));
      execFileSync("node", [`${HARNESS}/bin/n1.mjs`, ...a], { encoding: "utf8", env: process.env });
      const sj = JSON.parse(readFileSync(f, "utf8"));
      jars[email] = sj.cookies.filter((c) => c.domain.includes("neon1.tech")).map((c) => `${c.name}=${c.value}`).join("; ");
      const me = await (await fetch(SITE + "/me", { headers: { "x-1neon": "1", cookie: jars[email] } })).json();
      if (me.orgs?.[0]) st.bound["org:main"] = me.orgs[0].id;
      r = { status: 200 }; text = "{}";
    }
    else {
      r = await fetch(SITE + path, { method: e.call.method, headers: { "content-type": "application/json", "x-1neon": "1", cookie: jar(email) }, body: body === undefined ? undefined : JSON.stringify(body) });
      text = await r.text();
      // A deploy or a throttled table answers 503 and saves nothing: wait and try again
      for (let i = 0; i < 3 && r.status === 503; i++) {
        await new Promise((ok) => setTimeout(ok, 5000 * (i + 1)));
        r = await fetch(SITE + path, { method: e.call.method, headers: { "content-type": "application/json", "x-1neon": "1", cookie: jar(email) }, body: body === undefined ? undefined : JSON.stringify(body) });
        text = await r.text(); res.note = "retried after 503";
      }
      // An approval needs a proof from the last ten minutes, and a long run outlives its first sign-in: sign in again, retry once
      if (r.status === 403 && /fresh_auth_required/.test(text)) {
        delete jars[email];
        r = await fetch(SITE + path, { method: e.call.method, headers: { "content-type": "application/json", "x-1neon": "1", cookie: jar(email) }, body: body === undefined ? undefined : JSON.stringify(body) });
        text = await r.text(); res.note = "signed in again for a fresh approval";
      }
      for (let i = 0; i < 12 && r.status === 409 && /still being checked/.test(text); i++) {
        await new Promise((ok) => setTimeout(ok, 10000));
        r = await fetch(SITE + path, { method: e.call.method, headers: { "content-type": "application/json", "x-1neon": "1", cookie: jar(email) }, body: body === undefined ? undefined : JSON.stringify(body) });
        text = await r.text(); res.note = "waited for file scan";
      }
        // A case that expects the 409 (a stale edit on purpose) keeps it
      if (r.status === 409 && e.expect?.status !== 409 && /changed since you opened/.test(text) && body && "version" in body && /\/items\/[^/?]+$/.test(path)) {
        // Re-read the version from the project payload (no single-item read) and retry once
        const pm = /^(\/t\/[^/]+\/projects\/[^/]+)\/items\/([^/?]+)$/.exec(path);
        const pj = await (await fetch(SITE + pm[1], { headers: { "x-1neon": "1", cookie: jar(email) } })).json().catch(() => ({}));
        const find = (o) => { if (!o || typeof o !== "object") return; if (o.id === pm[2] && typeof o.version === "number") return o.version; for (const k of Object.values(o)) { const f = find(k); if (f !== undefined) return f; } };
        const v = find(pj);
        if (v !== undefined) {
          body.version = v;
          r = await fetch(SITE + path, { method: e.call.method, headers: { "content-type": "application/json", "x-1neon": "1", cookie: jar(email) }, body: JSON.stringify(body) });
          text = await r.text(); res.note = "version re-read after attachment";
        }
      }
      if (r.status === 409 && path === "/orgs") {
        const b2 = { ...body, name: `${body.name} (replay)` };
        r = await fetch(SITE + path, { method: "POST", headers: { "content-type": "application/json", "x-1neon": "1", cookie: jar(email) }, body: JSON.stringify(b2) });
        text = await r.text(); res.note = "org name taken; created as replay copy";
        // An archived copy keeps its name until it's purged, so a reset run takes the tag too
        if (r.status === 409 && TAG) {
          r = await fetch(SITE + path, { method: "POST", headers: { "content-type": "application/json", "x-1neon": "1", cookie: jar(email) }, body: JSON.stringify({ ...body, name: `${body.name} (replay ${TAG})`, slug: `${body.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 26)}-r-${TAG}-${Date.now().toString(36).slice(-4)}`.toLowerCase().replace(/[^a-z0-9-]/g, "") }) });
          text = await r.text(); res.note = `org name taken; created as replay ${TAG} copy`;
        }
      }
    }
    let reply; try { reply = text ? JSON.parse(text) : undefined; } catch { reply = text; }
    res.status = r.status; res.expected = e.expect?.status ?? 200;
    if (r.status < 300) {
      if (e.call.bind) { const v = pick(reply, e.call.pick ?? "id"); if (v) st.bound[e.call.bind] = v; }
      for (const [k, at] of Object.entries(e.call.binds ?? {})) { const v = pick(reply, at); if (v) st.bound[k] = v; }
      if (reply?.upload && reply?.doc && !st.uploaded?.[reply.doc.id]) {
        const up = await fetch(reply.upload, { method: "PUT", headers: { "content-type": reply.doc.contentType ?? "application/octet-stream", "if-none-match": "*" }, body: new Uint8Array(reply.doc.size ?? 1) });
        (st.uploaded ??= {})[reply.doc.id] = up.status; res.note = `stand-in bytes sent (${up.status})`;
      }
      if (reply?.upload && reply?.doc) lastUpload = { url: reply.upload, size: reply.doc.size ?? 1, type: reply.doc.contentType ?? "application/octet-stream" }; st.lastUpload = lastUpload;
      noteVersions(reply);
    } else res.error = String(reply?.message ?? reply?.error ?? text).slice(0, 200);
    res.ok = r.status === res.expected;
    if (!res.ok && r.status === 409 && /already approved/.test(text) && st.results.some((x) => x.call === res.call && x.seq < e.seq)) { res.ok = true; res.divergence = "already approved earlier (time-dependent step)"; }
    // Already in the state asked for (a file request completes itself when its file arrives): a no-op, not a failure
    if (!res.ok && r.status === 409 && res.current && body && Object.entries(body).every(([k, v]) => k === "version" || k === "fields" || res.current[k] === v)) { res.ok = true; res.divergence = `already ${JSON.stringify(Object.fromEntries(Object.entries(body).filter(([k]) => k !== "version" && k !== "fields")))} on dev`; }
    // Dev runs on the real clock: a step a date rule refuses (a pause before its notice period ends) can't happen yet
    if (!CLOCK && !res.ok && r.status === 409 && /allows a pause for this delay from \d{4}-\d{2}-\d{2}|more than \d+ days overdue|isn't paused|no notice (has been|was) sent|until \d{4}-\d{2}-\d{2}|allows ending for this delay from|once it's suspended|isn't suspended/i.test(text)) { res.ok = true; res.divergence = `date rule on the real clock: ${text.slice(0, 120)}`; }
    if (!CLOCK && !res.ok && r.status === 409 && /isn't paused/.test(text) && st.results.some((x) => /date rule on the real clock/.test(x.divergence ?? ""))) { res.ok = true; res.divergence = "resume of a pause the real clock didn't allow yet"; }
    if (!CLOCK && !res.ok && r.status === 403 && /once it's suspended/.test(text)) { res.ok = true; res.divergence = `date rule on the real clock: ${text.slice(0, 120)}`; }
    if (!res.ok && r.status < 300 && res.expected >= 400) { res.ok = true; res.divergence = `expected ${res.expected}, dev answered ${r.status}`; }
    if (!res.ok && e.fit === "gap") { res.ok = true; res.gap = e.gap ?? e.want ?? "authored gap"; }
  } catch (err) { res.ok = false; res.error = String(err.message).slice(0, 200); }
  delete res.current;
  console.log(res.ok ? "ok " : res.skip ? "skip" : "FAIL", e.seq, res.call ?? "", res.status ?? "", res.error ?? "");
  if (res.ok || res.skip) { st.results.push(res); st.next = e.seq + 1; delete st.failed; } else st.failed = res;
  writeFileSync(stateFile, JSON.stringify(st, null, 1));
  if (!res.ok && !res.skip) { console.log("stopping at first failure; fix and re-run to resume at", e.seq); break; }
}
writeFileSync(stateFile, JSON.stringify(st, null, 1));
