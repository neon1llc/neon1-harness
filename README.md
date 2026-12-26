# neon1-harness

Machine access to neon1's dev surfaces. Automation signs in as a test identity in about five seconds, with no email code and no passkey, and saves the session for Playwright.

```bash
npm install
AWS_PROFILE=neon1 node bin/n1.mjs signin --as <test identity> --out .auth/jdoe.json
AWS_PROFILE=neon1 node bin/n1.mjs whoami --state .auth/jdoe.json
AWS_PROFILE=neon1 node bin/n1.mjs mail --state .auth/jdoe.json
AWS_PROFILE=neon1 node bin/n1.mjs signup --as <unused test alias> --name "Free One" --out .auth/free.json
AWS_PROFILE=neon1 node bin/n1.mjs signin --surface bright --as <test identity> --out .auth/learner.json
node bin/n1.mjs replay CSW-E06 --clock
node bin/n1.mjs replay --all
AWS_PROFILE=neon1 node bin/n1.mjs reset --state .auth/super.json --org <test org slug> [--keep people,settings,files] [--days 14]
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
| Bright | `POST /bright/api/auth/machine` | neon1-bright `apps/api` |

`n1 signup` makes a free 1NEON account for a test alias that has none. The machine answer stands in for the public form's bot check, rate limits, and emailed code; the form's fields are checked the same way, and the account is made by the same claim a code would make. Its organization is marked test, and a machine session in a test organization skips 1NEON's pacing limits (change counters, chat pacing, assessment saves), so replays can compress days into minutes (`apps/api/src/replay.ts`). Content rules, quotas and permissions still apply.

`n1 clock --org <tid> --advance 3d` moves a test organization's own clock forward and runs its timed passes as of that time, once for each day it crosses (quiet-prospect and inactivity emails, the 30/45/53-day reminders and the 60-day suspension, decision and invoice reminders, held assessment requests, timed suspensions ending, archives past their keep date), after Stripe's test clocks. The clock only goes forward, at most 1,100 days, and only a machine session in a test organization can see it (`apps/api/src/clock.ts`). That session's requests there run on the clock too; everyone else and the regular passes keep real time.

admin-dev is left off this path on purpose. It can promote releases to production, so it keeps its password and authenticator-code sign-in. Automation reaches it only with AWS administrator credentials, by creating a throwaway user.

## Dev mail

In dev builds, 1NEON keeps mail to plus-aliases of the test inboxes for three days instead of sending it. `n1 mail` reads it, with its links, as that identity (`apps/api/src/devmail.ts`). The bare inboxes, and everyone else, still get real mail.

## Why it's safe with the code public

The design holds even when every line here is read by an attacker. What protects dev is kept outside the repository:

- **The key.** A 256-bit secret in SSM (`/1neon/dev/machine_key`) and the operator's Keychain, never in code, logs, or Terraform state. Without it, no answer can be computed.
- **Who may sign in.** The trigger admits only the test inboxes Terraform passes to it, and their plus-aliases. Real people's accounts are refused even with the key.
- **Where it runs.** Only dev pools get the trigger, and only dev app clients allow `CUSTOM_AUTH`. Production builds of 1NEON and Bright don't contain the machine route at all. Each repository's `npm run check` fails if one ever does, and a dev build of 1NEON refuses to start in production.
- **One use per challenge.** Each nonce is random and single-use. An answer is bound to one pool, one identity, and one nonce, so a captured answer can't be replayed or moved.
- **Same doors as people.** A machine session goes through the same invite check and session record as a person's. The gate still requires membership in `dev-access`.
- **An audit trail.** Every attempt is logged by the trigger with its pool and result, never with the address or the answer.

## Chaos tests

`chaos/kc.mjs` (editable Knowledge Center pages) and `chaos/surfaces.mjs` (portal, Bright, Neo, consent banner) reload, go Back and Forward, drop the connection, and slow the network on dev, then check the page still works. Writes are refused. Sign in to `.auth/` first; options are in each file's header.

### Stillness probe

`chaos/still.mjs` measures, to a hundredth of a pixel, two things a person notices without naming: controls that sit side by side at different heights, and anything that moves when a menu, fold, or popover opens or closes. It presses every visible toggle on each page, compares each element's box before, during, and after, and prints what differed. It skips whatever moves by itself between two looks, and it waits out late styles and timed introductions first.

```bash
node chaos/still.mjs --engine chromium,webkit --vp iphone,desk --only site,kc,blog --json out/still/run.json
```

It exits 1 when it finds anything, so a run can gate a change. Read each finding before fixing: a drawer that covers the bar is reported as a move, and is one only if the drawer's own parts don't line up with what they cover.

## Configuration

Settings live in one SSM SecureString, `/neon1-harness/<env>/config` (`N1_ENV`, default `dev`). Set `N1_CONFIG_FILE` to use a JSON file instead:

```json
{ "site": "dev.example", "gateIdentity": "<a dev-access member>", "pool": "<dev user pool ID>", "params": { "machineKey": "<ssm name>", "gateLink": "<ssm name>" }, "keychain": { "machineKey": "<keychain service>" } }
```

The key is taken from `N1_MACHINE_KEY`, then the Keychain, then SSM. Sessions are written with mode 600, and `.auth/` is ignored by git.

To rotate the key, put a new value in SSM and the Keychain. The trigger picks it up within five minutes.

## Replaying a scenario case

`n1 replay <CASE-ID>` replays a case's events (`docs/cases/<lane>/<ID>.jsonl`) as each person in its cast and stops at the first unexpected result. By default it runs locally: dev's 1NEON app runs inside the replay process, on an in-memory table, so it needs no network, AWS credentials, or keys, and costs nothing.

```bash
node bin/n1.mjs replay --all                    # the regression pass: every case, in parallel, clock on
node bin/n1.mjs replay CSW-E01 --clock          # one case, with each call
node bin/n1.mjs replay CSW-E01 --clock --dev    # against dev.neon1.tech (costs money)
```

Every run first prints its target.

### Local runs

The app comes from a 1NEON checkout's `apps/api/src/cases/local-site.ts`: the real API with dev's settings (test clock, machine sign-in, dev mail and account guards). The table, sign-in pool, mail, texts, files, payments (including the dev saved-card stand-in), records, and neon1-notify are stand-ins in memory; Trin and the AI credit ledger are off. Pass `--app <checkout>` or set `N1_1NEON_DIR` to choose which code is tested; run `npm ci` there first.

Each case starts from an empty dev, so there is no resume, `--from`, or `--reset`. State and `--all`'s per-case logs go to `~/.cache/neon1-harness/local` (or `--state-dir`).

A failure that appears only locally usually means a stand-in differs from dev: fix the stand-in, not the case. Local runs can't show what depends on AWS or Stripe themselves, such as IAM, real sign-in, DynamoDB limits and transactions, S3 links, mail delivery, or the scheduled worker.

### Dev runs

Keep dev for seeding the standing organizations once and for a smoke of one case per lane after a change that local stand-ins can't show. `--dev` (or `N1_TARGET=dev`) signs in with real machine sign-ins; run it from the directory that should hold the resume file `state-<CASE-ID>.json` (or pass `--state-dir`), and re-running continues where it stopped. Dev has a hard spend stop of $1.00 a UTC day, so test-clock advances are capped at 800 a day, under about $0.20 (`N1_CLOCK_BUDGET` raises it; 0 turns it off). The shortest case in each lane fits, at about 720 advances:

```bash
for c in BLK-E11 CDA-E03 CSW-E01 MOD-E01 NET-E02 SEC-E01 TSP-E01 WFA-E01; do AWS_PROFILE=neon1 node bin/n1.mjs replay $c --clock --dev; done
```

| Option | Effect |
|---|---|
| `--all`, `-j N` | Local only: every case, N at a time (default half the CPUs) |
| `--clock` | Advances the test org's own clock by the scenario's gaps, so timed passes run (without it, date-rule refusals are logged as divergences). On with `--all` (`--no-clock` turns it off) |
| `--to N` | Stop after event N |
| `--op <email>` | The operator identity (default `neon1llc.test@gmail.com`) |
| `--tag <t>` | Rewrites the case's `neon1llc.test+` aliases to `neon1llc.test+<t>...` for a separate run |
| `--cases <dir>`, `--state-dir <dir>` | Where cases are read and state is kept |
| `--app <dir>` | Local: the 1NEON checkout to run |
| `--dev`, `--from N`, `--reset` | Dev target; start at event N; archive the case's org (test-flagged only, `days: 0`) and clear the state |

Orgs are created with `test: true`. Stale versions are re-read before each call; uploads get stand-in bytes. `bin/replay.mjs` is the same command on its own.

## Spending limits

Work that costs money on dev first takes room from a monthly limit kept by the spending meter (neon1-aws-core `dev-guard`). A `--dev` replay asks for $0.02 at a time and gives back what it didn't use. With no room left, or a meter it can't read, it exits with code 3; run it again to resume. Local runs cost nothing and never ask.

```bash
node bin/n1.mjs budget                          # what is spent, left, and paused (N1_BUDGET_TEST=1 on any run: no phone alert)
node bin/n1.mjs budget run --on evals --usd 0.20 --what "try a new judge" -- node my-eval.mjs
```

`budget run` is for a command that doesn't ask by itself. The limits are in `dev-guard/variables.tf`, and only the owner can add to one, in admin under Financials.

## Resetting a test organization

`n1 reset` clears a test organization for a scenario re-run, as super, through 1NEON's own Reset (`POST /orgs/:tid/reset`). It keeps the organization's name, client ID, and agreements, plus whatever `--keep` names, and the cleared records stay restorable from Clients > Archived for `--days` (default 14, at most 90 for a test organization). It refuses organizations not marked as tests; a client's reset needs its written request and is done in the portal. The super session must be fresh (signed in within ten minutes).

## This repository and its public copy

`neon1-harness-private` is the source and every change lands there. `neon1-harness` is its public copy, written only by `scripts/publish-public.sh` (`--push` to publish), which leaves out machine setup and refuses account details.

## Tools

Self-contained tools live in [tools/](tools/README.md). `n1 job` runs a heavy job on a short-lived AWS machine.
