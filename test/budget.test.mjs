// test/budget.test.mjs - Work that costs money starts only with room, and settles once.

import assert from "node:assert/strict";
import { test } from "node:test";
import { answer, hold } from "../src/budget.mjs";

const meter = (replies) => {
  const asked = [];
  const ask = (event) => {
    asked.push(event);
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { asked, ask };
};

test("a hold grows and settles once, in micro-dollars", () => {
  const m = meter([{ ok: true, id: "h" }, { ok: true }, { ok: true }]);
  const held = hold("replays", 0.02, "replay CSW-E01", m.ask);
  held.extend(0.02);
  held.settle(0.013);
  held.settle(0.013);
  assert.deepEqual(m.asked.map((e) => [e.do, e.micro]), [["reserve", 20000], ["extend", 20000], ["settle", 13000]]);
});

test("no room and an unreadable meter both stop the work", () => {
  assert.throws(() => hold("replays", 1, "x", meter([{ ok: false, message: "Test replays: needs about $1.00" }]).ask), /needs about/);
  assert.throws(() => hold("replays", 1, "x", meter([new Error("AccessDenied")]).ask), /can't be read, so this stops here: AccessDenied/);
});

test("a settle that fails doesn't fail the work", () => {
  const held = hold("evals", 1, "x", meter([{ ok: true, id: "h" }, new Error("offline")]).ask);
  assert.doesNotThrow(() => held.settle(0.5));
});

test("the CLI's output is read, and a crashed meter is not an answer", () => {
  assert.deepEqual(answer('{"ok":true,"id":"h"}None\n'), { ok: true, id: "h" });
  assert.throws(() => answer('{"errorType":"Error","errorMessage":"The meter is busy"}Unhandled\n'), /busy/);
});
