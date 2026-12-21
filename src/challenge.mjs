// src/challenge.mjs - The machine sign-in answer: an HMAC that binds the key to one pool, one identity, and one nonce.


import crypto from "node:crypto";


// The scheme the server's challenge names; an answer for any other is refused
export const SCHEME = "machine-signin-v1";


/**
 * The answer to one custom challenge.
 * :param key: the shared machine key (at least 32 characters)
 * :param challenge: { pool, nonce, scheme } as the challenge step returned them
 */
export function answer(key, username, challenge) {
  if (!key || key.length < 32) throw new Error("machine key missing or shorter than 32 characters");
  if (challenge.scheme && challenge.scheme !== SCHEME) throw new Error(`unknown challenge scheme ${challenge.scheme}`);
  if (!challenge.pool || !challenge.nonce) throw new Error("challenge without a pool or nonce");
  return crypto.createHmac("sha256", key).update(`machine-signin|v1|${challenge.pool}|${String(username).toLowerCase()}|${challenge.nonce}`).digest("hex");
}
