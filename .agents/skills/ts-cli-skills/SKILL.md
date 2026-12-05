---
name: ts-cli-skills
description: Take a one-line idea to a production-grade TypeScript/Deno CLI — OOP command pattern, end-to-end tests, cross-platform binaries, GitHub releases, curl/PowerShell/Homebrew installers, codebase and usage docs, a signature-style landing page on Netlify, and a Remotion launch video. Use when the user asks to build a CLI, ship or release a CLI, add installers to a CLI, or produce launch docs/site/video for one.
---

# ts-cli-skills — idea to production CLI

This is a phased workflow plus a working reference implementation. Follow the phases in order. Every
phase ends with a **gate** (commands that must pass) and produces an artifact the next phase uses.
Do not start phase N+1 with a red gate from phase N.

The reference implementation these files were extracted from is a zero-dependency Deno CLI with 14
command classes, 63 tests, six compiled targets, a curl installer, a Homebrew tap, a static landing
page, and a silent 24-second launch film. Copy its shape, not its domain.

## Phase 0 — intake (2 minutes, no code)

Ask only what you cannot infer. Batch the questions; do not drip them.

| Question                       | Why it matters                         | Default if unanswered            |
| ------------------------------ | -------------------------------------- | -------------------------------- |
| CLI name                       | binary, package, formula, site copy    | derive from the idea             |
| One sentence: what it does     | README, site hero, video scene 2       | write it yourself and confirm    |
| First 3–6 commands             | command classes and tests              | propose a CRUD-shaped set        |
| `owner/repo`                   | release URLs, installers, formula      | ask — cannot guess               |
| Stores secrets?                | masking, stdin writes, encryption      | assume yes, defend accordingly   |
| Site + video wanted?           | phases 4 and 5                        | yes unless the user opts out     |

Then write these down in `PLAN.md` (or the first commit message body). Every later artifact must
agree with that file: names, tagline, command list, exit codes.

**Hard rule:** one version string, one source of truth. `deno.json` carries it; `src/version.ts`
reads or mirrors it; a test asserts they match.

## Phase map

| Phase | Artifact                                                    | Read first                    | Gate                                                       |
| ----- | ----------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------- |
| 0     | `PLAN.md` with name, job, commands, repo                    | this file                     | user confirmed the 5 answers                               |
| 1     | Deno project, command classes, tests                        | `01`–`04`                     | `deno fmt --check && deno lint && deno task check && test` |
| 2     | `README.md`, `docs/`, `--help`, JSON schema, agent `SKILL.md` | `08`, `11`                    | help output snapshot test passes; docs commands are real    |
| 3     | tag, 6 binaries, `SHA256SUMS`, curl + PowerShell + Homebrew  | `06`, `07`                    | clean-machine install of the real release                   |
| 4     | `site/index.html` on Netlify                                | `09`                          | production URL returns 200 and the install snippet          |
| 5     | `video/out/*.mp4` + YouTube embed on the site               | `10`                          | ffprobe reports expected duration, resolution, fps          |

## Phase 1 — build the CLI

Fast path, once this suite is installed:

```bash
deno run -A .agents/skills/ts-cli-skills/scripts/new-cli.ts \
  --name mycli --repo owner/mycli --tagline "Does one thing well" \
  --dest ../mycli
cd ../mycli && deno task test
```

That writes a working skeleton with the OOP command pattern, tests, installers, workflow, site, and
video scaffold. If you are retrofitting an existing project instead, read `01`–`04` and port the
pattern by hand.

Non-negotiables for this phase:

1. **One class per command**, no logic in `switch`. Each class owns `name`, `summary`, `usage`,
   `examples`, `options`, and `execute(ctx)`.
2. **Commands never read `Deno.args` or write to stdout directly.** They receive a context and return
   `{ text, data, exitCode }`. That is what makes them reusable over MCP later.
3. **Stable exit codes**, defined once and documented: `0` ok, `1` usage, `2` config, `3` not found,
   `4` state/vault, `5` IO.
4. **`--json` on every command that returns data**, and `data` shaped like a public API.
5. **Tests at three levels**: pure unit, in-process command, spawned-binary end-to-end. See `03`.

## Phase 2 — documentation that is also a test

`--help` is the primary documentation. It is generated from the command objects, so it cannot drift.
The README is the second. Write both before the first release tag; they are inputs to the release
notes and the landing page copy.

Read `08-docs.md` for the README skeleton and `11-agent-surfaces.md` if the tool should be drivable
by an agent (it usually should, and that means a `SKILL.md` plus, optionally, MCP).

## Phase 3 — release and installers

```bash
git tag -a v0.1.0 -m "v0.1.0" && git push origin v0.1.0
```

The tag triggers `.github/workflows/release.yml`: test, six-target compile matrix, checksum +
Homebrew formula generation, GitHub release. Then verify with a real install, on a clean directory,
using the published artifact — not a locally built binary.

Homebrew specifics that bite (see `07` for the full sequence): the tap is a separate repo named
`homebrew-<name>`, the formula class is camel-cased, and current Homebrew refuses to load a
third-party tap until the user runs `brew trust <owner>/<tap>`. Document that line or users will
report your install as broken.

## Phase 4 — landing page

Use the signature theme: near-black green ink, mint accent, acid highlight, grid + noise, Space
Grotesk + JetBrains Mono, terminal card, numbered workflow, three install cards. The token table and
section recipe are in `09-landing-page.md`; the complete page is
`templates/site/index.html`. Deploy with:

```bash
netlify deploy --prod --dir=site --no-build
```

`--no-build` is not optional for a static page: a plain deploy makes Netlify install a build plugin
and fail on `EALLOWREMOTE` when it cannot fetch it.

## Phase 5 — launch video

Remotion, 1920×1080, 30fps, five scenes, silent by design unless you have licensed audio. See
`10-launch-video.md`. Render, upload, then embed the YouTube iframe in the site's video section and
redeploy.

## Execution rules

- **Record commands, not intentions.** Keep a `LAUNCH.md` scratch log of every command run per
  phase; that becomes the release notes and the video script.
- **Gate before moving on.** Run the phase gate yourself; never report a phase done off a compile.
- **No secrets in CI logs, shell history, or video.** Pipe values on stdin; mask by default.
- **Version pins:** Deno `2.x` (pin the exact minor in CI), Node `20.19+/22.13+/24` for the video,
  Remotion `4.x`, Tailwind CDN `3.4.x`.
- **Cross-platform is a test, not a claim.** Paths via `node:path`, no `chmod` on Windows, `.exe`
  suffix, `HOME`/`USERPROFILE`. Read `04`.
- **Do not tag until the tree is clean and CI is green on `main`.** If you must move a tag, no
  release may exist yet; otherwise publish a patch.

## Definition of done

A stranger can read the README, install with one command, run the tool, and find the source of every
behavior. Concretely:

- [ ] `deno fmt --check`, `deno lint`, `deno task check`, `deno test -A` pass locally and in CI
- [ ] `--help` and `--version` work with no project present
- [ ] every documented exit code has a test
- [ ] tag `vX.Y.Z` has six targets + `SHA256SUMS` + `{{name}}.rb`
- [ ] curl install, PowerShell install, and `brew install` each verified from the published release
- [ ] site is live, uses the theme, and shows the correct install command
- [ ] video rendered at the expected duration and embedded on the site (if in scope)
- [ ] `LAUNCH.md` lists every URL, tag, and account touched

## Files in this skill

```
SKILL.md                     this workflow
references/00-toolchain.md   install CLIs, accounts, versions, verification
references/01-scaffold.md    repo layout, deno.json, config discovery
references/02-command-pattern.md
references/03-testing.md
references/04-cross-platform.md
references/05-config-and-secrets.md
references/06-release.md
references/07-installers.md
references/08-docs.md
references/09-landing-page.md
references/10-launch-video.md
references/11-agent-surfaces.md
references/12-checklist.md   printable end-to-end checklist
scripts/new-cli.ts           scaffolds templates/ into a new project
scripts/preflight.sh         local release gate
templates/                   working code, installers, workflow, site, video
```
