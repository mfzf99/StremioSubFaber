#!/bin/sh
# Run these checks through Git, or opt in with: sh .githooks/pre-commit.sh --install
set -eu

ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"

if [ "${1-}" = '--install' ] && [ "$#" -eq 1 ]; then
    # Do not replace another hook manager's configuration (including an inherited setting).
    if git config --get core.hooksPath >/dev/null; then
        echo '[pre-commit] Refusing installation: core.hooksPath is already configured.' >&2
        exit 1
    else
        status=$?
        [ "$status" -eq 1 ] || exit "$status"
    fi
    hook=$(git rev-parse --git-path hooks/pre-commit)
    mkdir -p "$(dirname "$hook")"
    if [ -e "$hook" ] || [ -L "$hook" ]; then
        echo '[pre-commit] Refusing installation: a pre-commit hook already exists. Keep or integrate it explicitly.' >&2
        exit 1
    fi
    if ! (set -C; printf '%s\n' '#!/bin/sh' 'exec sh .githooks/pre-commit.sh "$@"' > "$hook"); then
        echo '[pre-commit] Could not create the launcher without overwriting a file.' >&2
        exit 1
    fi
    chmod +x "$hook"
    echo '[pre-commit] Installed the repo-local launcher.'
    exit 0
fi

if [ "$#" -ne 0 ]; then
    echo '[pre-commit] Unrecognized arguments.' >&2
    exit 2
fi

node scripts/relay-state-gate.js
node scripts/floor-guard.js --staged ${FLOOR_GUARD_APPROVE_EXCEPTIONS:+--approve-exceptions "$FLOOR_GUARD_APPROVE_EXCEPTIONS"}
node scripts/check-governance.js --staged
node scripts/ui-evidence-gate.js --staged
node scripts/run-tracked-tests.js
