# env-guard

[![npm version](https://img.shields.io/npm/v/@banaan337/env-guard)](https://www.npmjs.com/package/@banaan337/env-guard)
[![CI status](https://img.shields.io/github/actions/workflow/status/banaan337-tech/env-guard/ci.yml)](https://github.com/banaan337-tech/env-guard/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Validate a project's `.env` against `.env.example` before deployment. Requires Node.js 18 or newer and has no npm dependencies.

## Installation

Run directly from your project directory.

```sh
npx @banaan337/env-guard
```

To add it as a development dependency, run the following.

```sh
npm install -D @banaan337/env-guard
```

From the tool's directory, run `npm link` to install the local command. You can also run the script directly with `node env-guard.mjs`.

Run the command from the project directory containing your environment files, or pass their paths explicitly.

```sh
npx @banaan337/env-guard --env .env.production --example config/.env.example --strict
npx @banaan337/env-guard --sync
```

## Flags

| Flag | Behavior |
| --- | --- |
| `--env <path>` | Read the environment file at this path. Defaults to `.env`. |
| `--example <path>` | Read the template at this path. Defaults to `.env.example`. |
| `--strict` | Fail validation on extra keys. By default, extra keys produce warnings. |
| `--sync` | Append missing keys as empty assignments to the existing environment file. Existing file contents are preserved. Run validation separately after filling in the new values. |
| `--init-hook` | Install `npx @banaan337/env-guard` in `.git/hooks/pre-commit`. Run from the repository root. |
| `--help` | Print usage. |

The template defines which keys are required. The parser accepts single-line assignments, optional `export` prefixes, surrounding quotes, and comments. Duplicate assignments use the last value.

Validation checks every environment value for emptiness and for the case-insensitive placeholders `changeme`, `your_api_key`, `your-api-key`, `todo`, and `replace_me`. Diagnostics identify keys and failed rules without exposing values.

## Validation annotations

Place one or more annotation comments immediately above an assignment in `.env.example`.

```dotenv
# @type:number
PORT=3000
# @type:boolean
FEATURE_ENABLED=false
# @type:url
SERVICE_URL=https://example.com
# @regex:^[a-z]{3}-\d{4}$
ACCOUNT_CODE=
```

| Rule | Accepted values |
| --- | --- |
| `@type:number` | Values that convert to a finite JavaScript number, such as `3000`, `-1.5`, or `1e3`. |
| `@type:boolean` | `true`, `false`, `1`, or `0`, case-insensitive. |
| `@type:url` | Any value accepted by `new URL(value)`. |
| `@regex:<pattern>` | Values matched by a JavaScript regular expression. Write the pattern without slash delimiters or flags. Use `^` and `$` to match the entire value. |

A blank line or ordinary comment ends the annotation block. An unknown `@type` or malformed regular expression fails validation for the key. Rule errors report the key and rule name.

## Git pre-commit hook

Run `npx @banaan337/env-guard --init-hook` from a repository root with a `.git` directory. The installer creates an executable shell hook or appends `npx @banaan337/env-guard` to the existing hook. Re-running the installer leaves an existing `npx @banaan337/env-guard` line in place. The command must be available to `npx` in the project when Git runs the hook.

## GitHub Action

Add the action to a job after checkout and after the environment file is available on the runner. The runner needs Node.js 18 or newer. Omit `with` to use `.env`, `.env.example`, and `strict: 'false'`.

```yaml
steps:
  - uses: actions/checkout@v4
  - uses: banaan337-tech/env-guard@v0.2.0
    with:
      env: .env.ci
      example: .env.example
      strict: 'true'
```

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Validation passed, sync completed, the hook was installed, or help was displayed. |
| `1` | Validation found missing keys, empty values, placeholder values, violated annotations, or extra keys in strict mode. |
| `2` | Invalid arguments, a missing or unreadable file, a failed sync write, or a failed hook installation. |

Run the test suite with `npm test`.
