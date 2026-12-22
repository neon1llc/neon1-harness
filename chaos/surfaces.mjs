#!/usr/bin/env node
// chaos/surfaces.mjs - Chaos test of dev's busier surfaces: after reloads, Back and Forward, lost connections, and hard
// scrolling on any engine and network, the page is still there and still works. Read only: writes are refused.
//
// Usage: node chaos/surfaces.mjs [--engine chromium,webkit,firefox] [--vp iphone,desk] [--net wifi,slow3g] [--only board,neo]
// Sessions come from .auth/{gate,op,bright}.json (n1 signin).


import { parseArgs } from "node:util";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";


const pw = await import(process.env.PLAYWRIGHT || 'playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "out/surfaces");
mkdirSync(OUT, { recursive: true });
const { values: A } = parseArgs({ options: { base: { type: "string", default: "https://dev.neon1.tech" }, engine: { type: "string", default: "chromium,webkit,firefox" }, vp: { type: "string", default: "iphone,desk" }, net: { type: "string", default: "wifi" }, only: { type: "string" }, org: { type: "string", default: "brightwater-event-co-77d207" }, item: { type: "string", default: "i01mad8t2v5k2ne6y8cr7c2" } } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Device profiles; Playwright's defaultBrowserType is dropped so every engine can use each one
const { defaultBrowserType, ...iphone } = pw.devices["iPhone 15"];
const { defaultBrowserType: _, ...pixel } = pw.devices["Pixel 7"];
const VP = { iphone, pixel, desk: { viewport: { width: 1440, height: 900 } } };
// Round trip in ms and bytes a second, applied by holding each response, so every engine is slowed alike
const NET = { wifi: null, fast4g: [150, 500_000], slow3g: [500, 50_000] };

// Each surface: where it is, who is signed in, what must be on screen, and what a person does there
const org = `/1NEON/o/${A.org}`;
const SURFACES = [
  { n: "board", state: "op", url: `${org}/projects?view=board`, has: ".flow-board" },
  { n: "item", state: "op", url: `${org}/projects/FLOW-1/needs#item-${A.item}`, has: ".item-open", act: async (p) => { await welcome(p); await p.keyboard.press("Escape"); await sleep(300); await p.locator(".item-open").first().click(); await sleep(400); await p.keyboard.press("Escape"); await sleep(300); } },
  { n: "bright", state: "bright", url: "/bright/", has: "main", act: async (p) => { await p.getByText(/^(Start|Continue) Learning$/).first().click(); await sleep(800); await p.goBack(); await sleep(500); } },
  { n: "neo", state: "gate", url: "/", has: ".n1chat-launch", act: async (p) => { const b = p.locator(".n1chat-launch"); if (!(await b.isVisible())) return; await b.click({ force: true }); await sleep(600); const box = p.locator("textarea:visible").last(); if (await box.count()) await box.fill("a draft that is never sent"); await p.keyboard.press("Escape"); await sleep(200); if (await b.isVisible()) await b.click({ force: true }); } },
  { n: "consent", state: "gate", url: "/", has: ".amplify-banner, .amplify-preferences", act: async (p) => { const c = p.locator(".amplify-banner .btn-ghost").first(); if (await c.isVisible()) { await c.click(); await sleep(300); await p.keyboard.press("Escape"); } } },
];

// A first visit's welcome covers the page, and its Skip saves, which is refused here: take it off the page
const welcome = async (p) => { await p.evaluate(() => document.querySelector('dialog[aria-label^="Welcome"]')?.remove()).catch(() => {}); };
const health = (has) => {
  const out = [];
  if (![...document.querySelectorAll(has)].some((e) => e.getClientRects().length)) out.push(`${has} is not on screen`);
  const text = document.body.innerText;
  if (text.trim().length < 30) out.push("the page is blank");
  const bad = /Something went wrong|didn.t (finish )?load|Couldn.t load/i.exec(text);
  if (bad) out.push(`shows "${bad[0]}"`);
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push("wider than the screen");
  return out;
};
const there = (p, s) => p.locator(s.has).first().waitFor({ state: "attached", timeout: 60_000 }).catch(() => {});
const thrash = async (p) => { for (const y of [9e5, 0, 1500, 9e5, 0]) { await p.mouse.wheel(0, y ? 2000 : -20000).catch(() => {}); await p.evaluate((n) => window.scrollTo(0, n), y).catch(() => {}); await sleep(60); } };

const CASES = [
  { n: "load" },
  { n: "reload-storm", run: async (p) => { for (const ms of [0, 100, 400, 1000, 50]) { await p.reload({ waitUntil: "commit" }).catch(() => {}); await sleep(ms); } await p.reload(); } },
  { n: "back-forward", run: async (p, s) => { const here = p.url(); await p.goto(`${A.base}/knowledge/`); for (let i = 0; i < 3; i++) { await p.goBack(); await sleep(200); await thrash(p); await p.goForward(); await sleep(150); } await p.goBack(); await there(p, s); if (p.url() !== here) return [`Back landed on ${p.url()}`]; } },
  { n: "scroll-while-loading", run: async (p) => { await p.reload({ waitUntil: "commit" }); for (let i = 0; i < 6; i++) { await thrash(p); await sleep(150); } } },
  { n: "offline-flaps", run: async (p, s) => { for (let i = 0; i < 4; i++) { await p.context().setOffline(true); await thrash(p); await s.act?.(p).catch(() => {}); await sleep(300); await p.context().setOffline(false); await sleep(300); } await p.reload(); } },
  { n: "act-repeatedly", run: async (p, s) => { for (let i = 0; i < 5; i++) await s.act?.(p); } },
  { n: "act-then-reload", run: async (p, s) => { await s.act?.(p); await p.reload(); await there(p, s); await s.act?.(p); } },
  { n: "resize", run: async (p) => { const v = p.viewportSize(); for (const z of [{ width: v.height, height: v.width }, { width: 320, height: 568 }, v]) { await p.setViewportSize(z); await sleep(500); } } },
];

// Runs every engine, viewport, surface and scenario, or only the named ones, and counts results
const pick = (list, names) => (names ? list.filter((x) => names.split(",").includes(x.n)) : list);
let pass = 0, fail = 0;
for (const e of A.engine.split(",")) {
  const b = await pw[e].launch();
  for (const v of A.vp.split(",")) for (const net of A.net.split(",")) for (const s of pick(SURFACES, A.only)) for (const k of CASES) {
    const { isMobile, ...plain } = VP[v];
    const c = await b.newContext({ storageState: join(ROOT, `.auth/${s.state}.json`), ...(e === "firefox" ? plain : VP[v]) });
    const id = `${e}/${v}/${net}/${s.n}/${k.n}`;
    let res = [];
    try {
      // Refuse writes other than sign-in; on a slow network, hold each response for its round trip and size
      await c.route("**/*", async (r) => {
        const q = r.request();
        if (q.method() !== "GET" && !/\/api\/auth\//.test(q.url())) return r.abort();
        if (!NET[net]) return r.fallback();
        try { const got = await r.fetch({ maxRedirects: 0 }); const body = await got.body(); await sleep(NET[net][0] + (body.length / NET[net][1]) * 1000); await r.fulfill({ response: got, body }); } catch { await r.abort().catch(() => {}); }
      });
      const p = await c.newPage();
      const errs = [];
      // WebKit reports a fetch cut off by leaving the page as an access error
      p.on("pageerror", (x) => { if (!/access control checks|Load failed|NetworkError|Unable to preload CSS|Importing a module script failed/i.test(x.message)) errs.push(x.message); });
      p.setDefaultTimeout(net === "wifi" ? 10_000 : 60_000);
      await p.goto(A.base + s.url).catch(() => {});
      await there(p, s);
      await sleep(1000);
      res = (await k.run?.(p, s)) || [];
      await there(p, s);
      await sleep(1200);
      res.push(...await p.evaluate(health, s.has));
      if (errs.length) res.push(`script error: ${errs[0].slice(0, 140)}`);
      if (res.length) await p.screenshot({ path: join(OUT, `${id.replace(/\//g, "_")}.png`) });
    } catch (x) {
      res.push(`harness: ${String(x.message).split("\n")[0].slice(0, 160)}`);
    }
    await c.close();
    if (res.length) { fail++; console.log(`FAIL ${id}\n   ${res.join("\n   ")}`); } else pass++;
  }
  await b.close();
}
console.log(`${pass} passed, ${fail} failed`);
