// test/core.test.mjs - The answer binds key, pool, identity, and nonce; the jar round-trips cookies to storageState.
// Usage: node --test


import assert from "node:assert/strict";
import { test } from "node:test";
import { answer, SCHEME } from "../src/challenge.mjs";
import { Jar } from "../src/jar.mjs";

const KEY = "k".repeat(40);
const C = { pool: "us-east-1_p", nonce: "n", scheme: SCHEME };


test("an answer changes with any of pool, identity, nonce, or key, and ignores identity case", () => {
  const a = answer(KEY, "Test+A@example.com", C);
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, answer(KEY, "test+a@example.com", C));
  assert.notEqual(a, answer(KEY, "test+a@example.com", { ...C, pool: "other" }));
  assert.notEqual(a, answer(KEY, "test+b@example.com", C));
  assert.notEqual(a, answer(KEY, "test+a@example.com", { ...C, nonce: "m" }));
  assert.notEqual(a, answer("j".repeat(40), "test+a@example.com", C));
});

test("a short key, an unknown scheme, or a challenge without a nonce is refused before anything is sent", () => {
  assert.throws(() => answer("short", "a@example.com", C), /32/);
  assert.throws(() => answer(KEY, "a@example.com", { ...C, scheme: "v0" }), /scheme/);
  assert.throws(() => answer(KEY, "a@example.com", { pool: "p" }), /nonce/);
});

test("the jar keeps Set-Cookie attributes, drops Max-Age=0, and sends only cookies for the path", () => {
  const jar = new Jar("dev.example");
  const res = (lines) => ({ headers: { getSetCookie: () => lines } });
  jar.take(res(["gate=1; Max-Age=60; Path=/; HttpOnly; Secure; SameSite=Lax", "at=2; Path=/api; HttpOnly; Secure; SameSite=Strict"]));
  assert.equal(jar.header("/api/me"), "gate=1; at=2");
  assert.equal(jar.header("/page"), "gate=1");
  const [gate, at] = jar.state().cookies;
  assert.equal(gate.httpOnly, true);
  assert.ok(gate.expires > Date.now() / 1000);
  assert.equal(at.sameSite, "Strict");
  jar.take(res(["at=; Max-Age=0; Path=/api"]));
  assert.equal(jar.header("/api/me"), "gate=1");
});
