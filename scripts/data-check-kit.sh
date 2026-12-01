#!/usr/bin/env bash
# Pack the data check (and the optional migration) to run on the server,
# beside the live data. Run from the project root:
#
#   bash scripts/data-check-kit.sh [output.tar.gz]
#
# A release carries no source - it is a standalone bundle (release.sh) - and
# the check reads records through the app's own readers in src/lib. So this
# packs those readers, the two scripts, the resolver that lets Node load .ts
# files, and the one library they need (zod). No data, no secrets: everything
# in it is already in the public repository.
#
# On the server it needs Node 22.18 or newer, which runs TypeScript as it is.
# docs/rollout-f01-f03.md says how to run it.

set -euo pipefail

out="${1:-/tmp/aloudli-data-check.tar.gz}"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

mkdir -p "$stage/scripts" "$stage/src" "$stage/node_modules"
cp scripts/check-data.mjs scripts/migrate-data.mjs scripts/ts-resolve.mjs "$stage/scripts/"
cp -R src/lib "$stage/src/lib"
cp -R node_modules/zod "$stage/node_modules/zod"
# Says the .ts files are modules, so Node does not guess (and warn) for each one.
printf '{ "private": true, "type": "module" }\n' > "$stage/package.json"

# Nothing from data/ may ever be in it: refuse rather than ship one by mistake.
if find "$stage" -name '*.json' -path '*/data/*' | grep -q .; then
	echo "!!! the kit contains records - refusing" >&2
	exit 1
fi

COPYFILE_DISABLE=1 tar --no-xattrs -czf "$out" -C "$stage" .
echo "kit: $out ($(du -h "$out" | cut -f1))"
