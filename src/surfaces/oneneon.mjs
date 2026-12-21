// src/surfaces/oneneon.mjs - 1NEON on dev: POST /1NEON/api/auth/machine (neon1-1NEON apps/api/src/machine.ts),
// which sets the same session cookies as any sign-in. The gate cookie must already be in the jar.


import { answer } from "../challenge.mjs";


const API = "/1NEON/api";

/** One JSON call to the 1NEON API with the jar's cookies */
export async function api(jar, site, path, init = {}) {
  const res = await fetch(`https://${site}${API}${path}`, {
    redirect: "manual",
    ...init,
    headers: { "content-type": "application/json", "x-1neon": "1", cookie: jar.header(`${API}${path}`), ...(init.headers ?? {}) },
  });
  jar.take(res);
  return res;
}

/** Signs in to 1NEON as `identity` */
export async function oneneon({ jar, site, key, identity }) {
  const call = (b) => api(jar, site, "/auth/machine", { method: "POST", body: JSON.stringify(b) });
  const started = await call({ op: "start", email: identity });
  if (started.status !== 200) throw new Error(`1NEON refused the machine start (${started.status})`);
  const c = await started.json();
  const done = await call({ op: "answer", email: identity, session: c.session, answer: answer(key, identity, c) });
  const body = await done.json().catch(() => ({}));
  if (body.step !== "done") throw new Error(`1NEON refused the machine answer (${done.status} ${body.step ?? body.error ?? ""})`);
}
