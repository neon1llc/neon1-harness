#!/usr/bin/env node
// chaos/kc.mjs - Chaos test of the Knowledge Center's forms and templates: whatever happens, the page holds the whole document, shows
// every page of it, and takes writing. Read only against the site.
//
// Usage: node kc.mjs --base https://dev.neon1.tech --state .auth/gate.json [--engine webkit,chromium,firefox] [--vp iphone,pixel,desk]
//   [--net wifi,fast4g,slow3g] [--docs intake,proposal] [--only substr]
import path from 'node:path'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const pw = await import(process.env.PLAYWRIGHT || 'playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(HERE, '../out/kc'); fs.mkdirSync(OUT, { recursive: true });
const A = Object.fromEntries(process.argv.slice(2).join(' ').split(/(?:^| )--/).filter(Boolean).map((s) => { const [k, ...v] = s.trim().split(/\s+/); return [k, v.join(' ')]; }));
const BASE = A.base || 'http://127.0.0.1:8812', STATE = BASE.includes('127.') ? undefined : A.state;
const ALL = ['forms/change-request', 'forms/discovery', 'forms/incident-and-restore', 'forms/intake', 'forms/publication-permission', 'forms/release-and-handover', 'forms/service-and-recovery-profile', 'templates/baa-request', 'templates/business-associate-agreement', 'templates/care-plan', 'templates/decision-review', 'templates/proposal'];
const docs = A.docs ? ALL.filter((d) => A.docs.split(',').some((x) => d.includes(x))) : ALL;
const phone = (name) => { const { defaultBrowserType, ...d } = pw.devices[name]; return d; };
const VP = { iphone: phone('iPhone 15'), pixel: phone('Pixel 7'), phone: { viewport: { width: 393, height: 700 }, isMobile: true, hasTouch: true }, desk: { viewport: { width: 1440, height: 900 } } };
// Round trip in ms and bytes a second, applied by holding each response, so all three engines are slowed alike
const NET = { wifi: null, fast4g: [150, 500_000], slow3g: [500, 50_000] };
const slow = (c, net) => c.route('**/*', async (r) => {
  if (r.request().method() !== 'GET') return r.abort();
  if (!net) return r.fallback();
  try { const res = await r.fetch({ maxRedirects: 0 }); const body = await res.body(); await sleep(net[0] + (body.length / net[1]) * 1000); await r.fulfill({ response: res, body }); } catch { await r.abort().catch(() => {}); }
});
// Words typed into the first place to write are on screen
const has = (p, text) => p.evaluate((t) => document.querySelector('.ProseMirror')?.innerText.includes(t) || [...document.querySelectorAll('.ProseMirror :is(input, textarea)')].some((i) => i.value.includes(t)), text);
const ready = (p) => p.locator('.ProseMirror[contenteditable="true"]').first().waitFor({ timeout: 60_000 });
const kept = async (p, text) => { await ready(p); await sleep(600); return (await has(p, text)) ? [] : [`lost "${text}"`]; };
// Scrolls hard in both directions
const thrash = async (p) => { for (const y of [9e5, 0, 1200, 300, 9e5, 0]) { await p.evaluate((n) => window.scrollTo(0, n), y).catch(() => {}); await sleep(60); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;

// What must always hold. text: every word of the document as built, in order of first appearance
const health = (want) => {
  const f = [], sheet = [...document.querySelectorAll('.kc-sheet')].find((s) => s.getClientRects().length), q = (s) => [...sheet.querySelectorAll(s)];
  if (!sheet) return ['no sheet on screen'];
  const wrap = sheet.parentElement, stage = wrap.matches('.kc-stage'), /* writing on a phone: the sheet scrolls full screen */ w = wrap.getBoundingClientRect(), s = sheet.getBoundingClientRect();
  if (!stage && s.bottom > w.bottom + 2) f.push(`cut off: the sheet runs ${Math.round(s.bottom - w.bottom)}px past its frame`);
  if (!stage && w.bottom > s.bottom + 40) f.push(`empty: ${Math.round(w.bottom - s.bottom)}px of blank frame under the sheet`);
  if (!stage && s.width > w.width + 2 && getComputedStyle(wrap).overflowX !== 'auto') f.push('the sheet is wider than its frame');
  const flow = wrap.matches('.kc-flow'), pagesEl = q('.sheet-page'); if (!flow && !pagesEl.length) f.push('no pages drawn');
  if (flow !== Boolean(want.column && wrap.clientWidth < 600)) f.push(flow ? 'one column without being asked' : 'draws pages though one column was chosen');
  /* A table's heads are there for a screen reader only, clipped to nothing */ if (flow) { const out = q('*').filter((e) => { const r = e.getBoundingClientRect(); return r.width > 2 && e.tagName !== 'TH' && !e.closest('th') && (r.right > w.right + 1 || r.left < w.left - 1); }); if (out.length) f.push(`${out.length} parts run past the side, first: ${out[0].tagName}.${out[0].className}`); const small = q('.f-answer, input.blank, input.check, .kc-head-field').filter((e) => e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) < 16 && !e.matches('.check, h1')); if (small.length) f.push(`${small.length} places to write under 16px`); }
  const doc = q('.ProseMirror')[0]; const editable = doc?.isContentEditable;
  if (want.editable && !editable) f.push('not writable');
  if (want.editable === false && editable) f.push('writable when it should not be');
  const said = (doc ?? q('.doc')[0])?.innerText.replace(/\s+/g, ' ') ?? '';
  if (want.words) { const miss = want.words.filter((x) => !said.includes(x)); if (miss.length) f.push(`missing ${miss.length} of ${want.words.length} passages, first: "${miss[0].slice(0, 60)}"`); }
  const last = doc?.lastElementChild?.getBoundingClientRect(), lastPage = pagesEl.at(-1)?.getBoundingClientRect();
  if (!flow && last && lastPage && last.bottom > lastPage.bottom + 2) f.push(`text runs ${Math.round(last.bottom - lastPage.bottom)}px past the last page`);
  if (want.fields != null) { const n = q('.f-answer, input.blank, textarea.blank').length; if (n !== want.fields) f.push(`${n} places to write, ${want.fields} expected`); }
  // Every place to write shows as one: a wash or a line
  const plain = q('.f-answer, input.blank').filter((e) => { const c = getComputedStyle(e); return /rgba\(0, 0, 0, 0\)|transparent/.test(c.backgroundColor) && c.backgroundImage === 'none'; });
  if (want.editable && plain.length) f.push(`${plain.length} places to write carry no wash`);
  if (document.documentElement.matches('.kc-printing, .kc-paper')) f.push('stuck in its printing layout');
  const toc = [...document.querySelectorAll('.kc-toc-fold a[href^="#"]')].filter((a) => !document.getElementById(decodeURIComponent(a.hash.slice(1)))); if (want.toc !== false && toc.length) f.push(`On this page: ${toc.length} links lead nowhere`);
  // Nothing drawn over anything else: labels, answers, and lines of text
  const boxes = q('.f-label, .f-answer, .sign-party, .colophon, h2, td[data-label]').filter((e) => e.getClientRects().length && e.textContent.trim() + e.className).map((e) => [e, e.getBoundingClientRect()]);
  let over = 0, firstOver = ''; for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < Math.min(boxes.length, i + 12); j++) { const [a, x] = boxes[i], [b, y] = boxes[j]; if (a.contains(b) || b.contains(a)) continue; if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 4 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 8) { over++; firstOver ||= a.textContent.trim().slice(0, 30) + ' / ' + b.textContent.trim().slice(0, 30); } }
  if (over) f.push(`${over} parts drawn over each other, first: ${firstOver}`);
  // A long empty stretch inside a flowing document reads as a page that stopped loading
  if (document.documentElement.scrollWidth > innerWidth + 1) f.push('page wider than the screen');
  return f;
};
// The document as built, read with scripts off
const built = {};
async function truth(b, u) {
  if (built[u]) return built[u]; const c = await b.newContext({ javaScriptEnabled: false, storageState: STATE, ...VP.desk }); const p = await c.newPage(); await p.goto(BASE + u);
  built[u] = await p.evaluate(() => { const d = document.querySelector('.kc-sheet > .doc'); return { words: [...d.querySelectorAll('h2,h3,p,li,th,.f-label')].filter((e) => !e.querySelector('h2,h3,p,li,input,.blank')).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter((x) => x.length > 3), }; });
  await c.close(); const d = await b.newContext({ storageState: STATE, ...VP.desk }); const q = await d.newPage(); await q.goto(BASE + u); await ready(q); built[u].fields = await q.locator('.ProseMirror .f-answer, .ProseMirror input.blank, .ProseMirror textarea.blank').count(); await d.close(); return built[u];
}
const type = async (p, text) => { const a = p.locator('.ProseMirror .f-answer, .ProseMirror input.blank, .ProseMirror textarea.blank').first(); await a.scrollIntoViewIfNeeded(); await a.click({ force: true }); await p.keyboard.type(text); await sleep(500); };
const key = (u) => 'neon1.fill.' + u.split('/').filter(Boolean).slice(1).join('-');
const blockJs = (re) => async (c) => c.route('**/*', (r) => (re.test(r.request().url()) ? r.abort() : r.fallback()));

// Each: before(context) sets the conditions, run(page) acts, want overrides what must hold after
const CASES = [
  { n: 'load' },
  { n: 'one-column', seed: () => ['neon1.fill.view', 'column'], want: { column: true }, run: async (p) => { await type(p, 'narrow'); await p.reload(); return kept(p, 'narrow'); } },
  { n: 'type-reload', run: async (p) => { await type(p, 'Chaos words'); await p.reload(); await p.waitForTimeout(1500); if (!(await p.evaluate(() => document.querySelector('.ProseMirror').innerText.includes('Chaos words') || [...document.querySelectorAll('.ProseMirror :is(input, textarea)')].some((i) => i.value.includes('Chaos words'))))) return ['the writing was lost on reload']; } },
  { n: 'draft-older-schema', seed: (u) => [key(u), JSON.stringify({ v: 3, doc: { type: 'doc', content: [{ type: 'oldBlock', content: [{ type: 'text', text: 'x' }] }] }, head: {} })] },
  { n: 'draft-v2-head-missing', seed: (u) => [key(u), JSON.stringify({ v: 2, doc: { type: 'doc', content: [{ type: 'paragraph' }] } })] },
  // Answers written on an earlier edition move into this one; one with no place left keeps the draft as it was, or, unreadable, lands at the end
  { n: 'draft-earlier-edition', seed: (u) => [key(u), 'EARLIER'], run: async (p) => p.evaluate(() => { const t = document.querySelector('.ProseMirror').innerText + [...document.querySelectorAll('.ProseMirror :is(input, textarea)')].map((i) => i.value).join(' '); return t.includes('Carried answer') ? [] : ['an answer from the earlier edition is gone']; }) },
  { n: 'draft-unreadable-with-answers', seed: (u) => [key(u), JSON.stringify({ v: 3, doc: { type: 'doc', content: [{ type: 'oldBlock' }, { type: 'fields', content: [{ type: 'field', content: [{ type: 'fieldLabel', content: [{ type: 'text', text: 'Gone label' }] }, { type: 'fieldAnswer', content: [{ type: 'text', text: 'Kept words' }] }] }] }] }, head: {} })], run: async (p) => p.evaluate(() => document.querySelector('.ProseMirror').innerText.includes('Gone label: Kept words') ? [] : ['an unreadable draft lost its answers']) },
  { n: 'two-tabs', run: async (p) => { const q = await p.context().newPage(); await q.goto(p.url()); await q.waitForTimeout(1000); await type(p, 'From one'); await sleep(500); const seen = await q.evaluate(() => document.querySelector('.ProseMirror').innerText.includes('From one') || [...document.querySelectorAll('.ProseMirror :is(input, textarea)')].some((i) => i.value.includes('From one'))); await q.close({ runBeforeUnload: false }); await sleep(300); const kept = await p.evaluate((k) => localStorage.getItem(k)?.includes('From one'), key(new URL(p.url()).pathname)); return [...(seen ? [] : ['the other tab shows older writing']), ...(kept ? [] : ['closing the other tab deleted the writing'])]; } },
  // Printing an untouched page leaves what another tab saved since
  { n: 'print-keeps-newer-draft', run: async (p) => { const k = key(new URL(p.url()).pathname); const kept = await p.evaluate(async (k) => { localStorage.setItem(k, '{"v":4,"mark":"newer"}'); dispatchEvent(new Event('beforeprint')); await new Promise((r) => setTimeout(r, 400)); dispatchEvent(new Event('afterprint')); const v = localStorage.getItem(k); localStorage.removeItem(k); return v?.includes('newer'); }, k); await sleep(400); return kept ? [] : ['printing deleted another tab\'s draft']; } },
  { n: 'untouched-leaves-no-draft', run: async (p) => { await p.locator('.ProseMirror .f-answer, .ProseMirror input.blank, .ProseMirror textarea.blank').first().click({ force: true }); await p.reload(); await p.waitForTimeout(900); return p.evaluate((k) => (localStorage.getItem(k) ? ['a draft was saved with nothing written'] : []), key(new URL(p.url()).pathname)); } },
  { n: 'draft-broken-json', seed: (u) => [key(u), '{"v":3,"doc":'] },
  { n: 'draft-null-doc', seed: (u) => [key(u), '{"v":3,"doc":{},"head":null}'] },
  { n: 'storage-blocked', init: () => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } }); } },
  { n: 'storage-full', init: () => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; }, run: (p) => type(p, 'abc') },
  { n: 'editor-script-slow', before: async (c) => c.route(/tiptap/, async (r) => { await sleep(4000); r.fallback(); }), run: (p) => p.waitForTimeout(4500) },
  { n: 'editor-script-fails-once', before: async (c) => { let n = 0; await c.route(/tiptap/, (r) => (n++ ? r.fallback() : r.abort())); }, run: (p) => p.waitForTimeout(4000) },
  { n: 'fonts-blocked', before: blockJs(/\.woff2?/) },
  { n: 'sheet-css-late', before: async (c) => c.route(/sheet\.css|fill\.css/, async (r) => { await sleep(2500); r.fallback(); }), run: (p) => p.waitForTimeout(3000) },
  { n: 'print-never-ends', run: async (p) => { await p.evaluate(() => dispatchEvent(new Event('beforeprint'))); await sleep(600); await p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); dispatchEvent(new Event('focus')); }); await p.mouse.move(100, 300); await p.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))); await sleep(900); } },
  { n: 'print-twice', run: async (p) => { for (let i = 0; i < 2; i++) { await p.evaluate(() => { dispatchEvent(new Event('beforeprint')); dispatchEvent(new Event('beforeprint')); dispatchEvent(new Event('afterprint')); }); await sleep(400); } } },
  { n: 'leave-and-back', run: async (p) => { await type(p, 'kept'); await p.goto(BASE + '/knowledge/'); await p.goBack(); await p.waitForTimeout(2000); } },
  { n: 'rotate-twice', run: async (p) => { const v = p.viewportSize(); for (const s of [{ width: v.height, height: v.width }, v, { width: 320, height: 568 }, v]) { await p.setViewportSize(s); await sleep(350); } await sleep(500); } },
  { n: 'look-and-mode-mid-writing', run: async (p) => { await type(p, 'abc'); await p.evaluate(() => { document.querySelectorAll('.theme-sw button, .theme-sw input').forEach((b) => b.click()); }); await sleep(900); } },
  { n: 'long-answer', want: { }, run: async (p) => { await type(p, 'A long answer that keeps going. '.repeat(60)); await sleep(700); } },
  { n: 'select-all-delete-undo', run: async (p) => { /* Backspace outside the editor is the browser's Back */ await p.locator('.ProseMirror').focus(); for (let i = 0; i < 3; i++) await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.press('Backspace'); await sleep(500); const bad = await p.evaluate(() => (document.querySelector('.ProseMirror').isContentEditable ? [] : ['emptied document takes no writing'])); for (let i = 0; i < 3; i++) await p.keyboard.press('ControlOrMeta+z'); await sleep(700); return bad; } },
  { n: 'start-over-undo', run: async (p) => { await type(p, 'abc'); const b = p.locator('.kc-clear'); await b.click({ force: true }); await sleep(400); await b.click({ force: true }); await sleep(600); } },
  { n: 'example-fast-back', run: async (p) => { const e = p.locator('.kc-example'); if (!(await e.count())) return; const n = await e.count(); await e.first().click({ force: true }); await e.nth(n - 1).click({ force: true }); await p.waitForTimeout(1200); const two = await p.locator('.kc-example-wrap').count(); await p.locator('.kc-viewing .btn').click({ force: true }); await sleep(800); if (two !== 1) return [`${two} examples shown at once`]; } },
  { n: 'example-back-before-it-arrives', before: async (c) => c.route(/sheet\.json/, async (r) => { await sleep(900); r.fallback(); }), run: async (p) => { const e = p.locator('.kc-example'); if (!(await e.count())) return; await e.first().click({ force: true }); await type(p, 'still writing'); await sleep(1400); await p.evaluate(() => document.querySelector('.kc-viewing .btn')?.click()); await sleep(700); } },
  { n: 'reload-storm', run: async (p) => { await ready(p); await type(p, 'Survives'); for (const ms of [0, 80, 300, 700, 40]) { await p.reload({ waitUntil: 'commit' }).catch(() => {}); await sleep(ms); } await p.reload(); return kept(p, 'Survives'); } },
  { n: 'type-and-reload-at-once', run: async (p) => { await ready(p); const a = p.locator('.ProseMirror .f-answer, .ProseMirror input.blank, .ProseMirror textarea.blank').first(); await a.scrollIntoViewIfNeeded(); await a.click({ force: true }); await p.keyboard.type('Instant'); await p.reload(); return kept(p, 'Instant'); } },
  { n: 'back-forward-rounds', run: async (p) => { await ready(p); await type(p, 'Round'); const here = p.url(); await p.goto(BASE + '/knowledge/'); for (let i = 0; i < 4; i++) { await p.goBack(); await thrash(p); await p.goForward(); await sleep(150); } await p.goBack(); if (p.url() !== here) await p.goto(here); return kept(p, 'Round'); } },
  { n: 'back-before-loaded', run: async (p) => { await ready(p); const here = p.url(); for (let i = 0; i < 3; i++) { await p.goto(BASE + '/knowledge/', { waitUntil: 'commit' }); await sleep(100); await p.goBack({ waitUntil: 'commit' }); await sleep(250); } if (p.url() !== here) await p.goto(here); await ready(p); } },
  { n: 'scroll-while-loading', run: async (p) => { await p.reload({ waitUntil: 'commit' }); for (let i = 0; i < 8; i++) { await thrash(p); await sleep(120); } await ready(p); } },
  { n: 'offline-writing', run: async (p) => { await ready(p); await p.context().setOffline(true); await type(p, 'Offline'); await thrash(p); await p.context().setOffline(false); await p.reload(); return kept(p, 'Offline'); } },
  { n: 'offline-reload-then-online', run: async (p) => { await ready(p); await type(p, 'Before'); await p.context().setOffline(true); await p.reload().catch(() => {}); await sleep(500); await p.context().setOffline(false); await p.goto(BASE + new URL(p.url().startsWith('http') ? p.url() : BASE).pathname).catch(() => {}); if (!p.url().includes('/knowledge/')) await p.goBack(); await p.reload(); return kept(p, 'Before'); } },
  { n: 'script-drops-then-network-returns', before: async (c) => { let n = 0; await c.route(/\.js(\?|$)/, (r) => (n++ < 6 ? r.abort() : r.fallback())); }, run: async (p) => { await sleep(3000); await p.reload(); await ready(p); } },
  { n: 'tabs-taking-turns', run: async (p) => { await ready(p); const q = await p.context().newPage(); await q.goto(p.url()); await ready(q); // Headless tabs all claim focus; a real tab in the background does not
 await p.bringToFront(); await type(p, 'One '); await p.evaluate(() => { document.hasFocus = () => false; }); await q.bringToFront(); await sleep(600); await type(q, 'Two '); await p.evaluate(() => { delete document.hasFocus; }); await p.bringToFront(); await sleep(900); const out = [...(await kept(p, 'Two')), ...((await has(p, 'One')) ? [] : ['the first tab\'s words are gone'])]; await q.close(); return out; } },
  { n: 'every-tool', run: async (p) => { await type(p, 'x'); for (const b of await p.locator('.kc-tool:not([aria-label="Add link"])').all()) { if (await b.isVisible() && await b.isEnabled()) await b.evaluate((x) => x.click()); await sleep(40); } await sleep(600); }, want: { words: null, fields: null, toc: false } },
];
const engines = (A.engine || 'webkit,chromium,firefox').split(','), vps = (A.vp || 'iphone,desk').split(','), nets = (A.net || 'wifi').split(',');
for (const e of engines) for (const v of vps) for (const net of nets) {
  const b = await pw[e].launch();
  for (const d of docs) {
    const u = `/knowledge/${d}/`, t = await truth(b, u);
    for (const k of CASES) {
      if (A.only && !A.only.split(',').some((x) => k.n.includes(x))) continue;
      const { isMobile, ...plain } = VP[v]; const c = await b.newContext({ storageState: STATE, ...(e === 'firefox' ? plain : VP[v]) }), id = `${e}/${v}/${net}/${d.split('/')[1]}/${k.n}`; let res = [];
      await slow(c, NET[net]);
      try {
        await c.addInitScript(() => { window.print = () => {}; });
        if (k.seed && k.seed(u)[1] === 'EARLIER') await c.addInitScript(([a]) => { if (sessionStorage.getItem('seeded')) return; addEventListener('DOMContentLoaded', () => {}, { once: true }); const name = { run() { const el = document.querySelector('.kc-sheet .f-label'), l = el?.textContent; if (!l) return false; const party = el.closest('.sign')?.querySelector('.sign-party')?.textContent; sessionStorage.setItem('seeded', '1'); localStorage.setItem(a, JSON.stringify({ v: 3, doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Old words of an earlier edition' }] }, ((f) => party ? { type: 'signBlocks', content: [{ type: 'sign', content: [{ type: 'signParty', content: [{ type: 'text', text: party }] }, f] }] } : { type: 'fields', content: [f] })({ type: 'field', attrs: { lines: 1, kind: '' }, content: [{ type: 'fieldLabel', content: [{ type: 'text', text: l }] }, { type: 'fieldAnswer', content: [{ type: 'text', text: 'Carried answer' }] }] })] }, head: {} })); return true; } }; const mo = new MutationObserver(() => { if (name.run()) mo.disconnect(); }); mo.observe(document, { childList: true, subtree: true }); }, k.seed(u));
        else if (k.seed) await c.addInitScript(([a, z]) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem(a, z); } }, k.seed(u));
        if (k.init) await c.addInitScript(k.init); await k.before?.(c);
        const p = await c.newPage(); const errs = []; // WebKit reports a fetch cut off by leaving the page as an access error
 p.on('pageerror', (x) => { if (!/access control checks/.test(x.message)) errs.push(x.message); }); p.setDefaultTimeout(net === 'wifi' ? 8000 : 60_000);
        await p.goto(BASE + u, { waitUntil: 'load' }).catch(() => {}); await p.waitForTimeout(1100);
        res = (await k.run?.(p)) || [];
        res.push(...await p.evaluate(health, { editable: true, ...t, ...k.want })); if (errs.length) res.push('script error: ' + errs[0].slice(0, 140));
        if (res.length) await p.screenshot({ path: `${OUT}/${id.replace(/\//g, '_')}.png` });
      } catch (x) { res.push('harness: ' + String(x.message).split('\n')[0].slice(0, 160)); }
      await c.close();
      if (res.length) { fail++; console.log('FAIL ' + id + '\n   ' + res.join('\n   ')); } else { pass++; if (A.v) console.log('pass ' + id); }
    }
  }
  await b.close();
}
console.log(`${pass} passed, ${fail} failed`);
