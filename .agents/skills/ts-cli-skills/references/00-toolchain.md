# 00 — Toolchain, accounts, and versions

Install everything before phase 1. Every command below is safe to re-run; check first, install second.

## Required CLIs

| Tool     | Version     | Check              | Install (macOS)                    | Install (Linux)                          |
| -------- | ----------- | ------------------ | ---------------------------------- | ---------------------------------------- |
| `git`    | 2.40+       | `git --version`    | `brew install git`                 | `sudo apt install git`                   |
| `deno`   | 2.9.x       | `deno --version`   | `brew install deno`                | `curl -fsSL https://deno.land/install.sh \| sh` |
| `gh`     | 2.60+       | `gh auth status`   | `brew install gh`                  | `sudo apt install gh`                    |
| `netlify`| 17+         | `netlify status`   | `npm i -g netlify-cli`             | `npm i -g netlify-cli`                   |
| `node`   | 20.19+ / 22.13+ / 24 | `node -v`   | `brew install node`                | `nvm install 22`                         |
| `npm`    | 10+         | `npm -v`           | ships with node                    | ships with node                          |
| `shasum` / `sha256sum` | any | `command -v shasum` | ships with macOS         | `sudo apt install coreutils`             |
| `ffprobe`| any         | `ffprobe -version` | `brew install ffmpeg` (optional)   | `sudo apt install ffmpeg` (optional)     |

`gh` is how you create the repo, push, tag, and publish releases without opening a browser.
`netlify` is how the site ships. `ffprobe` is only for verifying the rendered video.

Run the auth steps once:

```bash
gh auth login                      # GitHub.com → HTTPS → browser or token
gh auth status                     # must show the target account
netlify login                      # browser flow
netlify status                     # must show the team and site
```

Windows: install Deno with `irm https://deno.land/install.ps1 | iex`, and use Git Bash for the shell
scripts in this skill. The compiled binary itself needs no runtime on any platform.

## Accounts and remote resources

| Resource        | Create with                                             | Needed by        |
| --------------- | ------------------------------------------------------- | ---------------- |
| GitHub repo     | `gh repo create owner/name --public --source . --push`   | phases 3–5       |
| GitHub release  | tag push → workflow, or `gh release create`              | phase 3          |
| Homebrew tap    | `gh repo create owner/homebrew-name --public`            | phase 3 (brew)   |
| Netlify site    | `netlify sites:create --name name`                       | phase 4          |
| YouTube video   | manual upload (private until launch)                     | phase 5          |

Secrets that CI needs are automatic: `GITHUB_TOKEN` is provided per run. Nothing else is required
for a tag-driven release. Do **not** add a Homebrew token to the project repo; the formula is an
asset, and the tap is pushed from your machine (or a separate workflow with its own token).

## Skills worth installing

Agent skills are optional accelerators, not dependencies. Discover before installing:

```bash
npx skills find remotion          # video authoring guidance
npx skills find deno              # runtime conventions
npx skills add <owner/repo> --list
npx skills add <owner/repo> --skill <name> --yes
```

Only install a skill after reading what it does; community skills are not vetted. The vendored
Remotion skills used by this workflow cover composition structure, fonts, rendering, and captions —
load them before phase 5 if they are present.

## Version pinning

Pin Deno in CI to the exact minor you develop on (`v2.9.4`), because `deno compile` output and
`deno fmt`/`deno lint` rules move between minors. Pin Remotion packages to one exact version across
`remotion`, `@remotion/cli`, and `@remotion/google-fonts`; mismatched versions fail at render time.

Record the pins in `deno.json` (tasks + imports) and `video/package.json` (exact versions, no `^`).

## Preflight

```bash
git --version && deno --version && gh auth status && netlify status
```

If any of these fail, stop. A release built with a half-configured toolchain wastes a tag, and tags
are the one thing in this workflow that is painful to undo.
