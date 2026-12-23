// src/surfaces/app.mjs - An app behind the dev gate that takes the machine step at <base>/auth/machine and then sets
// its own session cookies (1NEON apps/api/src/machine.ts, Bright apps/api the same). The gate cookie must be in the jar.


import { answer } from "../challenge.mjs";


/** One JSON call to an app's API with the jar's cookies; x-1neon is the CSRF header both apps require */
export async function api(jar, site, base, path, init = {}) {
  const res = await fetch(`https://${site}${base}${path}`, {
    redirect: "manual",
    ...init,
    headers: { "content-type": "application/json", "x-1neon": "1", cookie: jar.header(`${base}${path}`), ...(init.headers ?? {}) },
  });
  jar.take(res);
  return res;
}

/** Signs in to the app at `base` as `identity`. With `signup` (1NEON's sign-up form fields: name, kind, org, ...),
 * a test alias with no account signs up as a free prospect instead, with no emailed code */
export async function signIn({ jar, site, base, key, identity, signup }) {
  const call = (b) => api(jar, site, base, "/auth/machine", { method: "POST", body: JSON.stringify(b) });
  const started = await call({ op: "start", email: identity, ...(signup ? { signup: true } : {}) });
  if (started.status !== 200) throw new Error(`${base} refused the machine start (${started.status})`);
  const c = await started.json();
  const done = await call({ op: "answer", email: identity, session: c.session, answer: answer(key, identity, c), ...(signup ? { signup } : {}) });
  const body = await done.json().catch(() => ({}));
  if (body.step !== "done") throw new Error(`${base} refused the machine answer (${done.status} ${body.step ?? body.message ?? body.error ?? ""})`);
}
