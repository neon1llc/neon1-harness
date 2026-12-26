// test/still.test.mjs - The stillness probe's page measures, run on a page built to be wrong in each way. Skipped where no browser is installed
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../chaos/still.mjs", import.meta.url), "utf8");
// A measure's source, as the probe sends it to the page
const measure = (n) => { const i = src.indexOf(`const ${n} = () => {`); return src.slice(i + `const ${n} = `.length, src.indexOf("\n};\n", i) + 2); };
const pw = await import(process.env.PLAYWRIGHT || "playwright").catch(() => null);

test("the probe finds unequal controls, a left edge off by 2px, and a gap off by 1.5px", { skip: !pw && "playwright is not installed" }, async () => {
  const b = await pw.chromium.launch();
  try {
    const p = await b.newPage();
    await p.setContent(`<main><div><p style="width:200px;height:20px">a</p><p style="width:200px;height:20px;margin-left:2px">b</p></div>
      <div style="display:flex"><span style="width:40px;height:20px;margin-right:8px">a</span><span style="width:40px;height:20px;margin-right:9.5px">b</span><span style="width:40px;height:20px">c</span></div>
      <div><button style="height:28px;border:1px solid">x</button><button style="height:44px;border:1px solid">y</button></div></main>`);
    const near = await p.evaluate(`(${measure("near")})()`), rows = await p.evaluate(`(${measure("rows")})()`);
    assert.deepEqual(near.map((f) => [f.kind, f.off]), [["left-edges", 2], ["gaps", 1.5]]);
    assert.deepEqual(rows.map((f) => [f.kind, f.off]), [["heights", 16]]);
  } finally { await b.close(); }
});
