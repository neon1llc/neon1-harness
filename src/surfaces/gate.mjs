// src/surfaces/gate.mjs - dev.neon1.tech's private gate: the machine step on the keyed /__signin address sets the
// 30-day gate cookie (neon1-aws-core site/functions/dev-auth.mjs). The identity must be in the pool's dev-access group.


import { answer } from "../challenge.mjs";


/** Passes the gate as `identity`, leaving its cookie in the jar */
export async function gate({ jar, site, link, key, identity }) {
  const url = `https://${site}/__signin?k=${encodeURIComponent(link)}`;
  const post = (fields) => fetch(url, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ username: identity, ...fields }),
  });
  const started = await post({ machine: "start" });
  if (started.status !== 200) throw new Error(`gate refused the machine start (${started.status})`);
  const c = await started.json();
  const done = await post({ machine: "answer", session: c.session, answer: answer(key, identity, c) });
  jar.take(done);
  if (done.status !== 303 || !jar.header("/").includes("n1dev=")) throw new Error(`gate refused the machine answer (${done.status})`);
}
