# Replaying a scenario

`n1 replay <CASE-ID>` replays a case's events (`docs/cases/<lane>/<ID>.jsonl`) as each person in its cast and stops at the first unexpected result. By default it runs locally: dev's 1NEON app runs inside the replay process, on an in-memory table, so it needs no network, AWS credentials, or keys, and costs nothing.

```bash
node bin/n1.mjs replay --all                    # the regression pass: every case, in parallel, clock on
node bin/n1.mjs replay CSW-E01 --clock          # one case, with each call
node bin/n1.mjs replay CSW-E01 --clock --dev    # against dev.neon1.tech (costs money)
```

Every run first prints its target.

## Local runs

The app comes from a 1NEON checkout's `apps/api/src/cases/local-site.ts`: the real API with dev's settings (test clock, machine sign-in, dev mail and account guards). The table, sign-in pool, mail, texts, files, payments (including the dev saved-card stand-in), records, and neon1-notify are stand-ins in memory; Trin and the AI credit ledger are off. Pass `--app <checkout>` or set `N1_1NEON_DIR` to choose which code is tested; run `npm ci` there first.

Each case starts from an empty dev, so there is no resume, `--from`, or `--reset`. State and `--all`'s per-case logs go to `~/.cache/neon1-harness/local` (or `--state-dir`).

A failure that appears only locally usually means a stand-in differs from dev: fix the stand-in, not the case. Local runs can't show what depends on AWS or Stripe themselves, such as IAM, real sign-in, DynamoDB limits and transactions, S3 links, mail delivery, or the scheduled worker.

## Dev runs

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
