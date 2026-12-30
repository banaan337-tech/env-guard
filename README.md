# env-guard

Validate a project's `.env` against `.env.example` before deployment. Requires Node.js 18 or newer and has no npm dependencies.

## Installation

From the tool's directory, run `npm link` to install the local command. You can also run the script directly with `node env-guard.mjs`.

Run `env-guard` from the project directory containing your environment files, or pass their paths explicitly.

```sh
env-guard
env-guard --env .env.production --example config/.env.example --strict
env-guard --sync
```

## Flags

| Flag | Behavior |
| --- | --- |
| `--env <path>` | Read the environment file at this path. Defaults to `.env`. |
| `--example <path>` | Read the template at this path. Defaults to `.env.example`. |
| `--strict` | Fail validation on extra keys. By default, extra keys produce warnings. |
| `--sync` | Append missing keys as empty assignments to the existing environment file. Existing file contents are preserved. Run validation separately after filling in the new values. |
| `--help` | Print usage. |

The template defines which keys are required. The parser accepts single-line assignments, optional `export` prefixes, surrounding quotes, and comments. Duplicate assignments use the last value.

Validation checks every environment value for emptiness and for the case-insensitive placeholders `changeme`, `your_api_key`, `your-api-key`, `todo`, and `replace_me`. Diagnostics show key names only.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Validation passed, sync completed, or help was displayed. |
| `1` | Validation found missing keys, empty values, placeholder values, or extra keys in strict mode. |
| `2` | Invalid arguments, a missing or unreadable file, or a failed sync write. |

Run the test suite with `npm test`.
