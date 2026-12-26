# Changelog

Versions follow [Semantic Versioning](https://semver.org).

## v0.1.0 (unreleased)

- Machine sign-in and free sign-up for dev test identities
- Dev mail reading, test-organization clock and reset
- Scenario case replay and chaos tests
- `chaos/still.mjs`: a stillness probe that finds side-by-side controls of unequal height and anything that moves when something opens or closes
- `n1 budget`, and dev replays that take room from the month's replay limit before they spend
- `replay --dev --reset` asks the meter before it archives anything, and `clock --advance` asks it too
- `n1 budget` refuses a subcommand it doesn't have, and `budget run` counts nothing for a command that never started
- `n1 job`: one big job on a short-lived spot machine, with its Terraform (`tools/big-jobs`), a dollar cap, and a time limit
