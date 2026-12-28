#!/bin/bash
# scripts/publish-public.sh - Copies this private repository to its public copy, neon1-harness, as one commit.
# Usage: scripts/publish-public.sh [--push]   without --push it only shows what would change
#
# The private repository is the source: nothing is edited in the public one except by this script.
# tools/agent-setup and tools/log-archive describe one person's machine, so they stay private.
set -euo pipefail

root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
work=$(mktemp -d)
git clone -q https://github.com/neon1llc/neon1-harness.git "$work/public"
cd "$work/public"
git rm -rqf .
git -C "$root" archive HEAD | tar x
rm -rf tools/agent-setup tools/log-archive
for file in CHANGELOG.md tools/README.md; do
  grep -vE "agent-setup|log-archive" "$file" > "$work/kept" || true
  cp "$work/kept" "$file"
done
git add -A

# Account IDs, ARNs, home folders, and secrets never leave
if git grep -nIE '(^|[^0-9])[0-9]{12}([^0-9]|$)|arn:aws:iam::[0-9]|/Users/[a-z]' -- . ':!package-lock.json' ':!*.lock.hcl' ':!scripts/publish-public.sh'; then
  echo "publish: account or machine details above; nothing published" >&2
  exit 1
fi
gitleaks dir --redact --no-banner .

git diff --cached --stat
git diff --cached --quiet && { echo "publish: the public copy is current"; exit 0; }
if [ "${1:-}" != "--push" ]; then
  echo "publish: dry run, the copy to check is in $work/public"
  exit 0
fi
git commit -qm "chore: update from the source repository ($(git -C "$root" rev-parse --short HEAD))"
git push -q origin HEAD:main
echo "publish: pushed $(git rev-parse --short HEAD)"
