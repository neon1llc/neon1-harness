# neon1-harness

Test tools for neon1's apps. It signs in as a made-up person in about five seconds, with no email code or passkey, then checks pages or plays a whole project from first message to invoice.

It's built for neon1's own development site, so it won't run against yours without changes. It's public to show how a browser test can use a real sign-in safely. [Signing in](docs/signin.md) explains the design, and why it holds when an attacker can read the code.

## Run it

You need Node.js 22 or later. The tests need only a browser:

```bash
npm ci
npx playwright install chromium
npm test
```

Everything below needs neon1's AWS account, except a local replay, which needs a checkout of [1NEON](https://github.com/neon1llc/neon1-1NEON).

```bash
node bin/n1.mjs signin --as <test identity> --out .auth/jdoe.json   # save a signed-in session
node bin/n1.mjs whoami --state .auth/jdoe.json
node bin/n1.mjs mail --state .auth/jdoe.json                        # read the test person's mail
node bin/n1.mjs signup --as <unused alias> --name "Free One" --out .auth/free.json
node bin/n1.mjs replay --all                                        # play every made-up project, on this machine
```

In Playwright, `browser.newContext({ storageState: ".auth/jdoe.json" })` then opens the site already signed in.

## Layout

- `bin/`: the `n1` command.
- `src/`: sign-in, replays, spending limits, and secrets.
- `chaos/`: browser checks that reload, drop the connection, and measure what moves.
- `tools/`: [self-contained tools](tools/README.md), such as running a heavy job on a short-lived AWS machine.
- `test/`: the tests.

## Read more

- [Signing in](docs/signin.md): how the machine sign-in works, why it's safe, and the settings
- [Replaying a scenario](docs/replay.md): local and dev runs, options, spending limits, and resets
- [Chaos tests](docs/chaos.md): what they do to a page, and the stillness probe
- [Changelog](CHANGELOG.md)
- [Report a security problem](https://github.com/neon1llc/.github/blob/main/SECURITY.md)

## Source

neon1 works in a private repository and refreshes the public one from it, so a change made only in the public copy is overwritten.

Licensed under [MIT](LICENSE).
