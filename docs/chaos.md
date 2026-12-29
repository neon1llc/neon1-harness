# Chaos tests

`chaos/kc.mjs` (editable Knowledge Center pages) and `chaos/surfaces.mjs` (portal, Bright, Neo, consent banner) reload, go Back and Forward, drop the connection, and slow the network on dev, then check the page still works. Writes are refused. Sign in to `.auth/` first; options are in each file's header.

## Stillness probe

`chaos/still.mjs` measures, to a hundredth of a pixel, two things a person notices without naming: controls that sit side by side at different heights, and anything that moves when a menu, fold, or popover opens or closes. It presses every visible toggle on each page, compares each element's box before, during, and after, and prints what differed. It skips whatever moves by itself between two looks, and it waits out late styles and timed introductions first.

```bash
node chaos/still.mjs --engine chromium,webkit --vp iphone,desk --only site,kc,blog --json out/still/run.json
```

It exits 1 when it finds anything, so a run can gate a change. Read each finding before fixing: a drawer that covers the bar is reported as a move, and is one only if the drawer's own parts don't line up with what they cover.
