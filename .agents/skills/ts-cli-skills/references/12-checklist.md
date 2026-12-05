# 12 — End-to-end checklist

Copy this into `LAUNCH.md` and tick as you go. Commands are the gate; do not mark a box from memory.

## 0. Intake

- [ ] Name, tagline, command list, `owner/repo` written down
- [ ] Exit-code table decided
- [ ] Secrets-in-scope? yes/no, and the safe default chosen
- [ ] Site + video in scope? yes/no

## 1. Build

```bash
deno fmt && deno lint && deno task check && deno test -A
```

- [ ] One class per command, registered in `commands/mod.ts`
- [ ] No `Deno.args` / `Deno.exit` / direct stdout inside a command
- [ ] `--json` on every data command, stable keys
- [ ] Exit codes: 0/1/2/3/(4)/(5) all reachable and tested
- [ ] `--help` and `--version` work in an empty directory
- [ ] Paths: `node:path`, relative config paths, traversal rejected
- [ ] Windows-safe: no unconditional `chmod`, `.exe` naming, HOME fallback
- [ ] Version matches `deno.json` (test asserts it)

## 2. Docs

- [ ] README: one-liner, why, install (curl/brew/PowerShell), quick start, command table, config, exit codes
- [ ] `--help` reviewed by reading it, not by assuming
- [ ] JSON Schema + example config validated in a test
- [ ] CHANGELOG entry for this version
- [ ] Agent `SKILL.md` if agents are in scope; leak test passes
- [ ] MCP server + tests if in scope

## 3. Release

```bash
git status                                     # clean
git tag -a v0.1.0 -m "v0.1.0"
git push origin main && git push origin v0.1.0
gh run watch
gh release view v0.1.0
```

- [ ] CI green before tagging
- [ ] Six assets + `SHA256SUMS` + `<name>.rb` on the release
- [ ] `--version` of each published binary equals the tag (at least the native one)
- [ ] curl install verified in a clean directory with a pinned version
- [ ] PowerShell install verified on Windows (or explicitly reported as untested)
- [ ] Homebrew: tap repo pushed, `brew trust`, `brew install`, `brew uninstall` verified
- [ ] README/site install commands match the real asset names

## 4. Site

```bash
netlify deploy --prod --dir=site --no-build
curl -fsS -o /dev/null -w "%{http_code}\n" https://<site>
```

- [ ] Theme tokens and fonts applied (ink/mint/acid, Space Grotesk + JetBrains Mono)
- [ ] Hero, features, workflow, install cards, footer present
- [ ] Real install commands and repo links, no placeholders
- [ ] Mobile nav works; one `h1`; focus ring visible
- [ ] Served HTML contains the embed/install strings you expect
- [ ] 200 from the production URL

## 5. Video

```bash
cd video && npx remotion render Launch out/launch.mp4
ffprobe -v error -show_entries format=duration:stream=width,height,r_frame_rate -of default=nw=1 out/launch.mp4
```

- [ ] Five scenes, 20–30s, 1920×1080, 30fps
- [ ] Stills inspected at each scene boundary (no clipped text, fonts loaded)
- [ ] Uploaded, embed inserted in `#video`, site redeployed
- [ ] Embed URL present in served HTML

## 6. Handoff

- [ ] `LAUNCH.md` lists repo, release URL, tap, site, video, and every command run
- [ ] Release notes summarize behavior changes, not just commits
- [ ] Known limitations stated (unsigned macOS binary, untested platform, silent video)

## Red flags that mean "not done"

- A tag with no verified install from the published artifact
- Installer URLs that differ from the actual asset names
- Docs showing flags the parser rejects
- "Cross-platform" claimed from a single-platform build
- A video or README that shows a secret in plaintext to demonstrate secrecy
- `--no-build` omitted from the Netlify deploy and the failure blamed on Netlify
