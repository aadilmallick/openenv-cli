# 06 — Release pipeline

## Versioning

Semver, one source of truth. `deno.json` holds `"version"`; `src/version.ts` mirrors it; a test
asserts they match:

```ts
const manifest = JSON.parse(await Deno.readTextFile("deno.json"));
assertEquals(manifest.version, VERSION);
```

Bump before tagging. Tags are `vX.Y.Z` (annotated, never lightweight). Do not reuse or move a tag once
a release exists; publish a patch instead.

## Workflow structure

`.github/workflows/release.yml` has three jobs:

```
test → build (matrix) → release (tags only)
```

- **test** runs on `ubuntu-latest`: `deno fmt --check`, `deno lint`, `deno task check`, `deno test -A`.
  Everything downstream `needs: test`, so a red test blocks binaries.
- **build** is a matrix of six targets, `fail-fast: false` so one platform failure still shows the
  rest. Each job compiles one binary, smoke-tests only its native target, and uploads an artifact.
- **release** runs only for `refs/tags/v*`, downloads all artifacts merged into one directory,
  generates `SHA256SUMS` + the Homebrew formula, and publishes with
  `softprops/action-gh-release@v2`.

Key details that are easy to get wrong:

```yaml
permissions:
  contents: read          # top level: least privilege
jobs:
  release:
    permissions:
      contents: write     # only the publishing job can write
```

```yaml
- name: Smoke test
  if: matrix.target == 'x86_64-unknown-linux-gnu'   # only the runner's own platform
  run: ./${{ matrix.output }} --version
```

`deno compile` needs the same `--allow-*` flags as production. Keep them in `deno.json` `compile`
task and copy them into the workflow; a binary compiled without `--allow-env` fails at runtime, not
at build time.

Artifact naming must be identical everywhere:

```
mycli-linux-x86_64   mycli-linux-aarch64
mycli-macos-x86_64   mycli-macos-aarch64
mycli-windows-x86_64.exe   mycli-windows-aarch64.exe
```

## Generate checksums and the formula

`scripts/generate_homebrew_formula.sh` takes `VERSION OUTPUT_DIR ASSET_DIR`, computes SHA-256 for all
six assets, writes `SHA256SUMS`, and emits `<name>.rb`. Run it before publishing, and upload its
output as release assets:

```bash
sh scripts/generate_homebrew_formula.sh "$GITHUB_REF_NAME" release-assets release-assets
```

The formula must reference `releases/download/v<version>/<asset>` URLs, not `latest`, so a tap install
is reproducible.

## Cutting a release

```bash
git status                          # must be clean
git pull --rebase origin main
deno task fmt && deno task lint && deno task check && deno test -A
git tag -a v0.1.0 -m "v0.1.0"
git push origin main
git push origin v0.1.0
gh run watch                        # or: gh run list --workflow=release.yml
gh release view v0.1.0              # confirm 8 assets: 6 binaries + SHA256SUMS + formula
```

Tag push triggers CI. If the workflow fails after the tag exists, fix, delete the tag and the draft
release **only if nothing was published**, then re-tag. Otherwise ship `v0.1.1`.

Manual alternative when Actions is unavailable:

```bash
deno compile ... -o dist/mycli-macos-aarch64 main.ts
gh release create v0.1.0 dist/* --title "v0.1.0" --notes-file CHANGELOG.md
```

## Release notes

`generate_release_notes: true` gives a commit list; add the human summary yourself: what changed, the
install one-liner, breaking changes, and checksum instructions. The release page is the second thing
people read after the README.

## Post-release verification (do not skip)

```bash
# curl installer against the published release
OPENENV_VERSION=0.1.0 INSTALL_DIR=/tmp/mycli-bin \
  sh install.sh && /tmp/mycli-bin/mycli --version

# direct asset + checksum
curl -fsSLO https://github.com/owner/mycli/releases/download/v0.1.0/mycli-macos-aarch64
shasum -a 256 -c SHA256SUMS --ignore-missing
```

Run these in a clean directory with no local build artifacts on `PATH` (`command -v mycli` should
resolve to the installed copy). A release is not done because the workflow is green; it is done when
the published artifact installs and runs.

## Tag hygiene

- One tag per shipped version; no `v0.1.0-rc2` published as `latest`.
- The version inside the binary must equal the tag. Test `--version` during install verification.
- Keep `CHANGELOG.md` updated in the same commit as the version bump.
- If the tap formula changed, push it after the release assets exist — the formula's URLs and
  checksums point at the release.
