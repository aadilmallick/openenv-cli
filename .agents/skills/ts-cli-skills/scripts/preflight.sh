#!/bin/sh

# Local release gate. Run from the project root before tagging.
set -eu

if [ ! -f deno.json ]; then
  echo "preflight: run this from the project root (no deno.json here)." >&2
  exit 1
fi

name=$(sed -n 's/.*"name": *"\([^"]*\)".*/\1/p' deno.json | head -n 1)
if [ -z "$name" ]; then
  echo "preflight: could not read \"name\" from deno.json." >&2
  exit 1
fi

echo "==> format"
deno fmt --check
echo "==> lint"
deno lint
echo "==> types"
deno task check
echo "==> tests"
deno test -A
echo "==> compile"
rm -rf dist
deno task compile
echo "==> smoke test"
"dist/$name" --version

echo
echo "preflight passed for $name. Tag only from a clean tree:"
git status --short
