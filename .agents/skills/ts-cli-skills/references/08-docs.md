# 08 — Documentation

Documentation is part of the product, and for a CLI it has a strict order of importance:

1. `--help` (the thing people actually run)
2. README (the thing people skim before installing)
3. `docs/` (the thing people read when something breaks)
4. CHANGELOG (the thing upgraders read)
5. `SKILL.md` (the thing agents read)

## `--help`

Generated from the command objects in `02-command-pattern.md`. Rules:

- First line: `<name> <version> — <one sentence>`.
- Usage block with both `<command>` and `help <command>` forms.
- Command table: name padded to a column, then the summary. No descriptions over ~80 chars.
- Global options after commands.
- A command page includes details, aliases, 2–3 runnable examples, and the option table.
- One line at the bottom about the safety model, if there is one.
- Works with no config, no network, no TTY.

Test help from an empty temp dir, and snapshot one command page (not root help, which churns).

## README skeleton

````markdown
# name

One sentence: what it does, for whom. No marketing adjectives in the first line.

```bash
name <the one command that shows the value>
```

## Why

3–5 bullets, each a concrete behavior, not a benefit adjective. This is where you state the opinions
the tool enforces.

## Install

macOS / Linux (curl, verifies checksum):

```bash
curl -fsSL https://raw.githubusercontent.com/owner/name/main/install.sh | sh
```

Homebrew:

```bash
brew tap owner/name
brew trust owner/name
brew install name
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/owner/name/main/install.ps1 | iex
```

Prebuilt binaries: link to releases. From source: `deno task compile`.

## Quick start

5–8 commands, in the order a new user runs them, with comments explaining the outcome.

## Commands

| Command | What it does |
| ------- | ------------ |

Then the flags, the exit-code table, and `name help <command>`.

## Configuration

The full config example with `$schema`, plus a field table. State the discovery rule ("searches upward
from the working directory") and the path-safety rule.

## Security model (if it touches secrets)

What is protected, how (algorithm, KDF, key resolution order), and what is explicitly out of scope.
No hand-waving.

## SDK (if exported)

A 10-line example, with a comment marking which calls return real values.

## Agent skill / MCP (if applicable)

Where the skill lives, how to register the MCP server, and the tool list.

## Development

`deno task test|check|lint|fmt|compile`, the layout in five lines, and where commands live.

## Status

What is shipped, what is next. Honest, short.
````

## `docs/`

Add only when the README would exceed ~250 lines. Suggested split:

```
docs/commands.md          full reference, generated or hand-checked
docs/configuration.md     schema, migrations, examples
docs/security.md          threat model, key management, rotation
docs/releasing.md         maintainer runbook (tag → verify → tap)
docs/architecture.md      why commands are objects, where state lives
```

Keep the runbook, because release knowledge is the first thing lost when a maintainer changes.

## CHANGELOG

Keep a Changelog format, newest first:

```markdown
## [0.1.0] - 2026-01-01

### Added
- ...

### Fixed
- ...

[0.1.0]: https://github.com/owner/name/releases/tag/v0.1.0
```

Update it in the same commit as the version bump. The release workflow can use it as notes.

## JSON Schema

Ship `<name>.schema.json` next to the example config and reference it with `"$schema"`. Validate the
example against the schema in a test so the docs cannot describe a file the parser rejects.

## Docs as tests

- Help/version from an empty directory.
- Every command in the README's quick start executed in a temp project in a test (or a scripted
  `docs_test.ts` using the runner helper). This catches renamed flags faster than review does.
- Every documented exit code asserted somewhere.
- Links checked before release (`curl -fsI` on the install URLs, repo, site).

## Agent-facing `SKILL.md`

If agents should use the tool, write one. It is not a README summary; it is a contract: golden rules,
safe discovery commands, the one correct way to consume a value, exit codes, and troubleshooting.
Template: `templates/agent-skill/SKILL.md`. Details in `11-agent-surfaces.md`.

## Voice

- Imperative, present tense: "Run", "Returns", "Refuses".
- Name the failure and the fix: "No config found at /x. Run `name init`."
- No "simply", "just", "easy". If it were easy the docs would not be needed.
- Show real output, trimmed, with the unimportant middle removed.
