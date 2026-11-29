#!/bin/sh
# Pre-commit: run the repo lint and type-check when staged files can affect them.
cd "$(git rev-parse --show-toplevel)" || exit 1

if ! git diff --cached --name-only --diff-filter=ACMR | grep -Eq '\.(ts|mjs|json)$'; then
	exit 0
fi

echo "pre-commit: npm run lint"
npm run lint || {
	echo "pre-commit: lint failed in the step named by the last '> linkvault@... lint' or 'lint:scanner' header above" >&2
	echo "run: npm run lint:fix, review the diff, git add the changed files, commit again" >&2
	exit 1
}

echo "pre-commit: tsc -noEmit"
npx tsc -noEmit -skipLibCheck || { echo "pre-commit: type-check failed; fix the errors above and commit again" >&2; exit 1; }
