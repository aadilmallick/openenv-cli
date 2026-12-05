# Launch log — {{name}}

{{tagline}}

| Resource     | Value                                   |
| ------------ | --------------------------------------- |
| Repo         | https://github.com/{{repo}}             |
| Release      | `v0.1.0` (pending)                      |
| Homebrew tap | `{{owner}}/homebrew-{{name}}` (pending) |
| Site         | pending                                 |
| Video        | pending                                 |

## Decisions (phase 0)

- One sentence: {{description}}
- Commands: `init`, `list`, `get`, `set`, `unset`
- Exit codes: 0 ok, 1 usage, 2 config, 3 not found, 4 state, 5 IO
- Secrets in scope: TODO
- Site + video in scope: TODO

## Gates

- [ ] `deno fmt --check && deno lint && deno task check && deno test -A`
- [ ] `--help` and `--version` work in an empty directory
- [ ] README + CHANGELOG written
- [ ] tag `v0.1.0` pushed; release has 8 assets
- [ ] curl install verified from the published release
- [ ] PowerShell install verified on Windows
- [ ] Homebrew: `brew trust`, install, uninstall verified
- [ ] site deployed; `curl -fsS -o /dev/null -w "%{http_code}"` returns 200
- [ ] video rendered, uploaded, embedded, redeployed
- [ ] limitations listed in the release notes

## Commands run

```bash
# record every command, in order, with its outcome
```

## Follow-ups

- [ ] TODO
