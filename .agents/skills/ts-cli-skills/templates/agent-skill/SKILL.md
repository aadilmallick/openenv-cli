---
name: { { name } }
description: Read and update project configuration through {{name}} without editing files by hand. Use whenever a task needs a configured endpoint, key, or credential, or when asked to add, list, or remove configuration.
---

# {{name}}

`{{name}}` manages the `{{name}}.json` at the project root. Commands discover it by walking upward
from the working directory, so they work from any subdirectory.

## Golden rules

1. **Never edit `{{name}}.json` by hand.** Use the commands; they validate and write atomically.
2. **Never pass a secret as an argument.** Arguments leak into shell history, process listings, and
   logs. Pipe values on stdin.
3. **Never print a value you do not need.** If the task only needs to know whether a key exists, use
   `list --json` or `get --json` and inspect the key, not the value.
4. **Ask before removing.** `unset` is destructive; confirm the key name with the user.

## Step 1: see what exists

```bash
{{name}} list --json
```

The payload is `{ "config": "<path>", "entries": { "KEY": "value" } }`. If the command exits 2,
there is no config in this project; run `{{name}} init` only after confirming the project root with
the user.

## Step 2: read one value

```bash
{{name}} get API_URL            # prints the value
{{name}} get API_URL --json     # { "key": "API_URL", "value": "..." }
```

Exit 3 means the key is absent — do not guess a replacement; ask the user.

## Step 3: write a value

```bash
{{name}} set LOG_LEVEL debug
printf '%s' "$TOKEN" | {{name}} set API_TOKEN --stdin
```

`set` reports `Added` or `Updated` and never echoes the value. Values are stored verbatim minus one
trailing newline.

## Step 4: remove a value

```bash
{{name}} unset OLD_KEY
```

Removing an absent key succeeds; the payload has `removed: false`.

## Exit codes

| Code | Meaning                           |
| ---- | --------------------------------- |
| 0    | Success                           |
| 1    | Usage error                       |
| 2    | Config problem / not in a project |
| 3    | Key not found                     |
| 4    | State problem                     |
| 5    | IO or permission error            |

## Troubleshooting

- **`No {{name}}.json found` (exit 2):** pass `--root <dir>` if the project is elsewhere, or ask the
  user whether to run `init`.
- **`Config already exists` on init (exit 2):** do not pass `--force` without explicit permission;
  it overwrites the user's configuration.
- **`Unknown option` (exit 1):** run `{{name}} help <command>` and use a documented flag.
