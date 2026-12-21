# neon1-harness

Machine access to neon1's dev surfaces. Automation signs in as a test identity in about five seconds, with no email code and no passkey, and saves the session for Playwright.

```bash
npm install
AWS_PROFILE=neon1 node bin/n1.mjs signin --as neon1llc.test+acme.jdoe@gmail.com --out .auth/jdoe.json
AWS_PROFILE=neon1 node bin/n1.mjs whoami --state .auth/jdoe.json
```

In Playwright, `browser.newContext({ storageState: ".auth/jdoe.json" })` opens dev already signed in.

## How it works

Each dev Cognito pool has a custom challenge (neon1-1NEON `infra/modules/machine-auth`). The machine asks a surface to start it and gets back a one-time nonce. It answers with:

```
HMAC-SHA256(key, "machine-signin|v1|<pool>|<identity>|<nonce>")
```

The surface passes that answer to Cognito, and on success it sets its usual session cookies through its usual admission checks. Each surface accepts the machine step on its own sign-in path:

| Surface | Step | Source |
|---|---|---|
| dev.neon1.tech gate | `machine=start`, then `machine=answer`, posted to the keyed `/__signin` address | neon1-aws-core `site/functions/dev-auth.mjs` |
| 1NEON | `POST /1NEON/api/auth/machine` | neon1-1NEON `apps/api/src/machine.ts` |

## Why it's safe with the code public

The design holds even when every line here is read by an attacker. What protects dev is kept outside the repository:

- **The key.** A 256-bit secret in SSM (`/1neon/dev/machine_key`) and the operator's Keychain, never in code, logs, or Terraform state. Without it, no answer can be computed.
- **Who may sign in.** The trigger admits only the test inboxes Terraform passes to it, and their plus-aliases. Real people's accounts are refused even with the key.
- **Where it runs.** Only dev pools get the trigger, and only dev app clients allow `CUSTOM_AUTH`. A production build of 1NEON doesn't contain the machine route at all. `npm run check` fails if it ever does, and a dev build refuses to start in production.
- **One use per challenge.** Each nonce is random and single-use. An answer is bound to one pool, one identity, and one nonce, so a captured answer can't be replayed or moved.
- **Same doors as people.** A machine session goes through the same invite check and session record as a person's. The gate still requires membership in `dev-access`.
- **An audit trail.** Every attempt is logged by the trigger with its pool and result, never with the address or the answer.

## Configuration

Settings live in one SSM SecureString, `/neon1-harness/<env>/config` (`N1_ENV`, default `dev`). Set `N1_CONFIG_FILE` to use a JSON file instead:

```json
{ "site": "dev.example", "gateIdentity": "<a dev-access member>", "params": { "machineKey": "<ssm name>", "gateLink": "<ssm name>" }, "keychain": { "machineKey": "<keychain service>" } }
```

The key is taken from `N1_MACHINE_KEY`, then the Keychain, then SSM. Sessions are written with mode 600, and `.auth/` is ignored by git.

To rotate the key, put a new value in SSM and the Keychain. The trigger picks it up within five minutes.
