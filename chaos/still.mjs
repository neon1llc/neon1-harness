#!/usr/bin/env node
// chaos/still.mjs - Stillness probe: on each page, controls that sit side by side should be one height and level, and
// opening or closing anything (a menu, a fold, a popover) should move nothing but what it opens. Measures to a hundredth
// of a pixel and reports every difference. Read only: writes are refused.
//
// Usage: node chaos/still.mjs [--base https://dev.neon1.tech] [--engine chromium,webkit] [--vp iphone,desk]
//                             [--only site,kc] [--org <slug>] [--max 12] [--json out/still.json]
//                             [--skip "#pfStrip"] (a selector for parts that move by themselves, such as a ticker)
//                             [--url name=/path[@state]]... (extra pages; state is gate, op, or bright)
// Sessions come from .auth/{gate,op,bright}.json (n1 signin).


import { parseArgs } from "node:util";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";


// Playwright: the one named, this repo's own, or the 1NEON checkout's beside this one (whose browsers are already installed)
const pw = await import(process.env.PLAYWRIGHT || "playwright").catch(() => import(new URL("../../neon1-1NEON/node_modules/playwright/index.mjs", import.meta.url).href));
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "out/still");
mkdirSync(OUT, { recursive: true });
const { values: A } = parseArgs({ options: {
  base: { type: "string", default: "https://dev.neon1.tech" }, engine: { type: "string", default: "chromium,webkit" },
  vp: { type: "string", default: "iphone,desk" }, only: { type: "string" }, org: { type: "string", default: "matris" },
  max: { type: "string", default: "12" }, json: { type: "string" }, url: { type: "string", multiple: true }, skip: { type: "string", default: "#pfStrip" },
} });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { defaultBrowserType, ...iphone } = pw.devices["iPhone 15"];
const VP = { iphone, tablet: { viewport: { width: 900, height: 1100 } }, desk: { viewport: { width: 1440, height: 900 } } };

// Each page: where it is and who is signed in
const org = `/1NEON/o/${A.org}`;
const PAGES = [
  { n: "site", state: "gate", url: "/" },
  { n: "kc", state: "gate", url: "/knowledge/" },
  { n: "blog", state: "gate", url: "/blog/" },
  { n: "portal-home", state: "op", url: `${org}` },
  { n: "portal-projects", state: "op", url: `${org}/projects` },
  { n: "portal-updates", state: "op", url: `${org}/updates` },
  { n: "bright", state: "bright", url: "/bright/" },
  // --url name=/path[@state] adds a page; state defaults to gate
  // name=/path[@state]: the path may hold its own "=" (a query), so split on the first "=" and the last "@"
  ...(A.url ?? []).map((u) => { const i = u.indexOf("="), n = u.slice(0, i), rest = u.slice(i + 1), j = rest.lastIndexOf("@"); return { n, state: j < 0 ? "gate" : rest.slice(j + 1), url: j < 0 ? rest : rest.slice(0, j) }; }),
];


// --- In the page ------------------------------------------------------------

// Controls with a drawn box (a border or a fill) that share a parent and overlap in height: their heights and
// centers should agree. Returns one finding for each row that doesn't
const rows = () => {
  const out = [];
  const drawn = (e) => { const s = getComputedStyle(e); return parseFloat(s.borderTopWidth) > 0 || (s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== "transparent"); };
  const name = (e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ""}${typeof e.className === "string" && e.className ? `.${e.className.trim().split(/\s+/).slice(0, 2).join(".")}` : ""}`;
  const seen = new Set();
  for (const e of document.querySelectorAll("button, a.btn, [role=switch], [role=tab], select, input:not([type=hidden]):not([type=checkbox]):not([type=radio])")) {
    const parent = e.parentElement;
    if (!parent || seen.has(parent)) continue;
    seen.add(parent);
    const kids = [...parent.children].filter((k) => k.matches("button, a.btn, [role=switch], [role=tab], select, input:not([type=hidden]):not([type=checkbox]):not([type=radio])") && k.getClientRects().length && drawn(k));
    if (kids.length < 2) continue;
    const boxes = kids.map((k) => { const r = k.getBoundingClientRect(); return { name: name(k), top: r.top, h: r.height, mid: r.top + r.height / 2 }; });
    // Only controls on one line: each overlaps the first in height
    const line = boxes.filter((b) => b.top < boxes[0].top + boxes[0].h && b.top + b.h > boxes[0].top);
    if (line.length < 2) continue;
    const hs = line.map((b) => b.h), mids = line.map((b) => b.mid);
    const dh = Math.max(...hs) - Math.min(...hs), dm = Math.max(...mids) - Math.min(...mids);
    if (dh > 0.5 || dm > 0.5) out.push({ kind: dh > 0.5 ? "heights" : "centers", in: name(parent), off: Math.round(Math.max(dh, dm) * 100) / 100, controls: line.map((b) => `${b.name} ${Math.round(b.h * 100) / 100}`) });
  }
  return out;
};

// Near misses: siblings stacked in a column whose left edges differ by a little (a quarter of a pixel to four), and
// siblings in a row whose gaps differ by a little. A large difference is a design; a small one is a slip
const near = () => {
  const out = [];
  const name = (e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ""}${typeof e.className === "string" && e.className ? `.${e.className.trim().split(/\s+/).slice(0, 2).join(".")}` : ""}`;
  const r2 = (n) => Math.round(n * 100) / 100;
  for (const parent of document.querySelectorAll("header, nav, main, section, article, form, ul, ol, div, footer")) {
    const kids = [...parent.children].filter((k) => { if (!k.getClientRects().length) return false; const s = getComputedStyle(k); return s.position !== "absolute" && s.position !== "fixed" && s.visibility !== "hidden" && k.getBoundingClientRect().width > 8 && k.getBoundingClientRect().height > 8; });
    if (kids.length < 2 || kids.length > 40) continue;
    const b = kids.map((k) => { const r = k.getBoundingClientRect(); return { k, l: r.left, t: r.top, r: r.right, b: r.bottom }; });
    if (b[0].b < 0 || b[0].t > innerHeight * 3) continue;
    const column = b.every((x, i) => i === 0 || x.t >= b[i - 1].b - 0.5);
    const row = b.every((x, i) => i === 0 || (x.l >= b[i - 1].r - 0.5 && x.t < b[i - 1].b && x.b > b[i - 1].t));
    if (column) {
      const ls = b.map((x) => x.l), d = Math.max(...ls) - Math.min(...ls);
      // Indented text (a list, a quote) and centered children are designs, so only same-kind children are compared
      const same = kids.every((k) => k.tagName === kids[0].tagName) && getComputedStyle(parent).textAlign !== "center" && !/center/.test(getComputedStyle(parent).alignItems + getComputedStyle(parent).justifyItems);
      if (same && d > 0.25 && d < 4) out.push({ kind: "left-edges", in: name(parent), off: r2(d), lefts: [...new Set(ls.map(r2))].slice(0, 5), first: name(kids[0]) });
    } else if (row && b.length >= 3) {
      const gaps = b.slice(1).map((x, i) => x.l - b[i].r), d = Math.max(...gaps) - Math.min(...gaps);
      const st = getComputedStyle(parent);
      if (d > 0.25 && d < 4 && !/space-(between|around|evenly)/.test(st.justifyContent) && !kids.some((k) => /auto/.test(k.style.marginLeft + k.style.marginRight) || getComputedStyle(k).flexGrow !== "0")) out.push({ kind: "gaps", in: name(parent), off: r2(d), gaps: gaps.map(r2).slice(0, 8), first: name(kids[0]) });
    }
  }
  return out;
};

// Every visible element's box inside the nearest bar around a toggle (or the whole page's fixed parts), keyed by a path
const boxes = ([sel, skip]) => {
  const t = document.querySelector(sel);
  if (!t) return null;
  // What the toggle opens: the element it names, or the fold a summary belongs to
  const panel = t.tagName === "SUMMARY" ? t.parentElement : t.getAttribute("aria-controls") ? document.getElementById(t.getAttribute("aria-controls")) : null;
  const root = t.closest("header, nav, [role=toolbar], [role=tablist], .card-top") || t.parentElement;
  const path = (e) => { const bits = []; for (let x = e; x && x !== root; x = x.parentElement) bits.unshift(`${x.tagName.toLowerCase()}${x.id ? `#${x.id}` : ""}:${[...x.parentElement.children].indexOf(x)}`); return bits.join(">"); };
  const out = { "(self-top)": [Math.round((t.getBoundingClientRect().top + scrollY) * 100) / 100] };
  for (const e of [root, ...root.querySelectorAll("*")]) {
    if (panel && (e === panel || panel.contains(e))) continue;
    if (t.contains(e) && e !== t) continue;
    if (!e.getClientRects().length) continue;
    // Something that is animating on its own (a ticker, a spinner) is not moved by the toggle
    if ((skip && e.closest(skip)) || [...(e.getAnimations?.() ?? [])].some((x) => x.playState === "running")) continue;
    const r = e.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) continue;
    // Page coordinates, so a scroll the toggle causes is not read as a move
    out[path(e) || "(bar)"] = [r.left + scrollX, r.top + scrollY, r.width, r.height].map((n) => Math.round(n * 100) / 100);
  }
  return out;
};

// Toggles worth pressing: visible, enabled buttons that say whether something is open
const toggles = (max) => [...document.querySelectorAll("button[aria-expanded], [role=button][aria-expanded], summary")].filter((e) => e.getClientRects().length && !e.disabled && e.getBoundingClientRect().top < innerHeight && e.getBoundingClientRect().bottom > 0).slice(0, max).map((e) => {
  if (!e.dataset.still) e.dataset.still = Math.random().toString(36).slice(2, 8);
  return { sel: `[data-still="${e.dataset.still}"]`, label: (e.getAttribute("aria-label") || e.textContent || e.id || "").trim().slice(0, 40) };
});


// --- The run ------------------------------------------------------------------

// Left, top, or width changed. A box that only grew taller holds what opened, so it is not a move
const moved = (a, b) => Object.keys(a).filter((k) => b[k] && a[k].slice(0, 3).some((n, i) => Math.abs(n - b[k][i]) > 0.01)).map((k) => ({ what: k, from: a[k], to: b[k] }));
const pick = (list, names) => (names ? list.filter((x) => names.split(",").includes(x.n)) : list);
const findings = [];
let pages = 0;
for (const e of A.engine.split(",")) {
  const b = await pw[e].launch();
  for (const v of A.vp.split(",")) for (const s of pick(PAGES, A.only)) {
    const id = `${e}/${v}/${s.n}`;
    const c = await b.newContext({ storageState: join(ROOT, `.auth/${s.state}.json`), ...VP[v] });
    const note = (f) => { findings.push({ id, ...f }); console.log(`FOUND ${id} ${f.kind}: ${JSON.stringify(f).slice(0, 420)}`); };
    try {
      await c.route("**/*", (r) => (r.request().method() !== "GET" && !/\/api\/auth\//.test(r.request().url()) ? r.abort() : r.fallback()));
      const p = await c.newPage();
      await p.goto(A.base + s.url, { waitUntil: "load" });
      await p.evaluate(() => document.querySelector('dialog[aria-label^="Welcome"]')?.remove()).catch(() => {});
      // Late styles and timed introductions (Neo's label shows for its first five seconds) settle first
      await p.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
      await sleep(5500);
      pages++;
      for (const f of await p.evaluate(rows)) note(f);
      for (const f of await p.evaluate(near)) note(f);
      const press = await p.evaluate(toggles, Number(A.max));
      console.log(`${id}: ${press.length} toggles, at ${new URL(p.url()).pathname}`);
      for (const t of press) {
        const first = await p.evaluate(boxes, [t.sel, A.skip]);
        if (!first) continue;
        await sleep(300);
        // Whatever moves by itself between two looks (a ticker, late content) is left out of this toggle's comparison
        const shut = await p.evaluate(boxes, [t.sel, A.skip]);
        if (!shut) continue;
        for (const k of Object.keys(shut)) if (!first[k] || first[k].some((n, i) => n !== shut[k][i])) delete shut[k];
        // Open or shut, for a button that says so and for a fold's summary
        const state = () => p.locator(t.sel).evaluate((e) => (e.tagName === "SUMMARY" ? String(e.parentElement.open) : e.getAttribute("aria-expanded"))).catch(() => null);
        const was = await state();
        // Pressed in the page, not by pointer: a pointer press can scroll the page to reach the control, which reads as a move
        await p.locator(t.sel).evaluate((e) => e.click()).catch(() => {});
        await p.mouse.move(0, 0).catch(() => {});   // a pointer left on the control keeps its hover look
        await sleep(700);
        const open = await p.evaluate(boxes, [t.sel, A.skip]);
        if (!open) continue;   // the press left the page or removed the control
        // A "show all" button under its own list goes down with the list: what opened is above it, so nothing is compared
        if (open["(self-top)"][0] !== shut["(self-top)"]?.[0]) { await p.locator(t.sel).evaluate((e) => e.click()).catch(() => {}); continue; }
        const m1 = moved(shut, open);
        if (m1.length) note({ kind: "moved-on-open", toggle: t.label, moved: m1.slice(0, 4), count: m1.length });
        if ((await state()) !== was) await p.locator(t.sel).evaluate((e) => e.click()).catch(() => p.keyboard.press("Escape"));
        await p.mouse.move(0, 0).catch(() => {});
        await sleep(700);
        const again = await p.evaluate(boxes, [t.sel, A.skip]);
        const m2 = again ? moved(shut, again) : [];
        if (m2.length) note({ kind: "not-back-on-close", toggle: t.label, moved: m2.slice(0, 4), count: m2.length });
      }
    } catch (x) {
      note({ kind: "harness", error: String(x.message).split("\n")[0].slice(0, 160) });
    }
    await c.close();
  }
  await b.close();
}
if (A.json) writeFileSync(A.json, `${JSON.stringify(findings, null, 2)}\n`);
console.log(`${pages} pages measured, ${findings.length} findings`);
process.exit(findings.some((f) => f.kind !== "harness") ? 1 : 0);
