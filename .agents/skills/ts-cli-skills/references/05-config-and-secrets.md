# 05 — Config, state, and secrets

## A config file, not a pile of flags

If the tool has more than two recurring settings, give it a config file at the project root. It makes
defaults explicit, keeps commands short, and gives `--json` something to report.

```json
{
  "$schema": "./mycli.schema.json",
  "version": 1,
  "defaultTarget": "local",
  "targets": [
    { "path": "config/local.json", "protected": false, "tags": ["dev"] },
    { "path": "config/prod.json", "protected": true, "tags": ["prod"], "requiredKeys": ["API_URL"] }
  ]
}
```

Rules:

- **Version the schema** (`"version": 1`) and reject unknown versions with exit 2 and an actionable
  message. When the format changes, write a migration, not a silent reinterpretation.
- **Validate on load, every time.** Duplicates, missing required fields, unsafe combinations are
  config errors (exit 2), not crashes.
- **Ship a JSON Schema** next to the file and reference it with `$schema` so editors autocomplete.
- **Keep derived paths out of the file.** Compute `<path>.lock` etc. in code.
- **Serialize deterministically**: stable key order, two-space indent, trailing newline, atomic write.
- **Never rewrite the user's file to "fix" it.** Report and exit; the user decides.

## Discovery and safety

Walk up from `cwd` to the first config file, like git. Support `--root` and `--config` overrides.
Every path inside the config is relative to the config's directory, and every resolved path must
still be inside that directory (see `04` for the traversal checks).

Atomic writes:

```ts
const temporary = `${target}.tmp-${crypto.randomUUID()}`;
await Deno.writeTextFile(temporary, contents);
await Deno.rename(temporary, target);   // same directory → atomic on POSIX and Windows
```

If the process dies mid-write, the original file is intact. Never truncate-then-write in place.

## Protected/sensitive state

If the tool handles credentials, the default must be safe, not convenient:

1. **Masked by default.** Reads of protected values print a shape-preserving mask
   (`sk_••••••••3f9a`), and a note goes to stderr, not stdout. A `--reveal` flag prints the real
   value and is documented as "for humans, not agents".
2. **Writes on stdin.** `printf '%s' "$TOKEN" | mycli set prod API_TOKEN --stdin`. Positional secrets
   land in shell history, `ps`, CI logs, and transcripts. For non-secret config (URLs, ports, flags),
   a positional value is fine — say which is which in `--help`.
3. **Never echo a value back.** Confirmations name the key and the action ("Updated API_TOKEN"), not
   the value. Logs and errors must not include values.
4. **Encrypt at rest when the tool owns storage.** Envelope format, one salt and IV per file:

```json
{
  "mycli": 1,
  "alg": "AES-GCM",
  "kdf": "PBKDF2-SHA256",
  "iterations": 210000,
  "salt": "base64",
  "iv": "base64",
  "ciphertext": "base64",
  "createdAt": "2026-01-01T00:00:00.000Z"
}
```

Use Web Crypto (`crypto.subtle`), 256-bit key, 12-byte IV, PBKDF2-SHA256 with >= 210k iterations.
Store the envelope's own salt/iterations so raising the cost later does not orphan old files. Make the
envelope authoritative: if a plaintext copy exists next to it, report that state, do not read the
plaintext as truth.

5. **Key material resolution order**, documented and implemented once:

```
env var (MYCLI_PASSPHRASE) → local key file (mode 0600, gitignored) → hidden TTY prompt
```

Support a `keySource` config (`auto|keyfile|passphrase`). `auto` tries the env var then the key file
so a stale env var does not lock the user out. In non-interactive contexts never prompt: fail with
exit 4 and a hint.

6. **Detect unencrypted protected files.** If config says protected but a plaintext file exists,
   refuse to operate (exit 2) and tell the user to run the migration command. Silently encrypting on
   read surprises people; silently reading plaintext defeats the point.

## SDK surface

Expose the same core as an importable module so applications do not shell out. The SDK must default
to the safe path:

```ts
const store = await Store.load();               // non-interactive
await store.apply();                            // load values into Deno.env
const real = await store.get("prod", "TOKEN");   // real value, never log
const safe = await store.getMasked("prod", "TOKEN"); // safe to log
await store.exec("prod", "npm", ["run", "deploy"]);  // injects env, prints nothing
```

- `load()` uses `interactive: false`: missing key material throws instead of hanging.
- Provide `toJSON()` and a custom inspect that only expose metadata.
- Export types from `deno.json` `exports` so JSR consumers get them.
- Test the SDK through the same temp-project fixture as the CLI.

## Threat model, written down

State plainly what is protected: plaintext on disk, agent reads, accidental commits, log scraping,
shoulder-surfing. State what is not: an attacker holding both ciphertext and key, a compromised
machine, or a secret that the user pastes into a chat. A short honest section prevents false
confidence and support tickets.

## Agent-facing rules

If agents will drive the tool, the skill file must forbid: reading the raw files, passing `--reveal`,
passing secrets as arguments, and hand-editing config. See `11-agent-surfaces.md`.
