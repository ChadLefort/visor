# Read-only usage JSON API v2

`visor --ai-usage-json` queries account limits without a TUI, in either build. Use the flag alone. This interface does not use the managed workspace protocol, scheduler or config wizard. The interactive `visor usage` view is separate.

The app and visor share one definition of the contract in [`packages/shared/src/models/provider-usage.ts`](../../packages/shared/src/models/provider-usage.ts): the request schema, the families and their labels, the limit and reset label patterns, the limit cap and the credential sources. visor reads each family through one entry in `USAGE_READERS`, in `packages/cli-shared/src/features/ai-usage/providers.ts`.

## Send a request

Send one JSON object, then close stdin:

```sh
printf '%s\n' '{"protocolVersion":2,"family":"codex"}' | visor --ai-usage-json
```

| Field             | Values                                                |
| ----------------- | ----------------------------------------------------- |
| `protocolVersion` | `2`                                                   |
| `family`          | `anthropic`, `claude-code`, `codex`, `github-copilot` |

A request selects one family, not all configured providers. Families disabled in visor's config, `~/.config/visor/default/config.json`, return no account; a visor of your own reads the config under its own id. A selector does not guarantee credentials or quota data are available.

The API rejects unknown fields, credentials, unsupported families/versions, extra arguments, multiple JSON values, input over 4096 bytes and stdin left open for more than two seconds.

Source installs can run `bin/visor.ts` with Bun; its shebang uses `bun --no-env-file`. Do not wrap this API in `pnpx` or substitute a stale compiled install.

## Read existing credentials safely

The caller never sends credentials. The API never calls login or logout, and the only credentials it refreshes or writes are a [Codex CLI login](#refresh-a-codex-cli-login) and [Claude Code's credentials file](#refresh-claude-codes-credentials-file). Other expired or unauthorized credentials may return unavailable usage; authenticate separately through the provider's normal workflow.

Two families may run read-only helpers:

- GitHub Copilot runs `gh auth token` to read the owner's existing login without refreshing it.
- Claude Code on macOS may run `security find-generic-password` to read its Keychain entry. macOS may ask for access once; **Always Allow** keeps later reads quiet. Nothing else prompts.

### Credential sources by family

| Family         | Machine-mode sources                                                                 | Limits                                                                                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anthropic      | Existing Pi OAuth file                                                               | Pi login only, separate from Claude Code. No refresh, writes or interactive cache reuse.                                                                                                  |
| Claude Code    | Credentials file, or Keychain fallback on macOS                                      | Linux uses the file, refreshed as below. The macOS Keychain entry is only read: no refresh, Keychain writes or interactive cache reuse.                                                   |
| Codex          | Pi's `openai-codex` OAuth login, or an older `openai` one; otherwise the Codex CLI's | API keys are not subscription quotas. Pi direct OAuth cannot query ChatGPT usage, so it falls back to the Codex CLI login, labelled `codex-cli`. A Codex CLI login is refreshed as below. |
| GitHub Copilot | Existing `gh` login                                                                  | GitHub billing rejects Pi's Copilot token. The adapter reports organization AI-credit usage against a configured allowance, not a verified personal quota.                                |

### Credential file rules

Machine credential files must be owned regular files, at most 256 KiB. Nonblocking, no-follow opens and post-open checks reject FIFOs, symlinks, devices and unowned files before reading. Byte limits apply before parsing.

### Refresh a Codex CLI login

Codex refreshes `~/.codex/auth.json`, or the one under `CODEX_HOME`, only while it runs, so a machine that rarely opens Codex would otherwise lose usage once the access token expires. When that token is within five minutes of its expiry, or the usage API answers 401, the API refreshes it the way Codex does:

1. Reads `auth.json` again under a lock beside it. If Codex or another reader already refreshed it, that login is used instead.
2. Posts Codex's refresh grant to `https://auth.openai.com/oauth/token`, or the issuer the login records, with Codex's client ID.
3. Writes the rotated tokens back through a temporary file and a rename, keeping every other field and the file's mode and updating `last_refresh`. OpenAI rotates refresh tokens, so skipping the write would sign Codex out. A login that changed on disk during the refresh wins, and the file must still have a single link.

Reads in one process share a refresh, and other `visor` processes wait on the lock. The refresh counts toward the query deadline. A refresh token that's expired, reused or revoked reports the account with `errorCode: "SIGN_IN_REQUIRED"` and leaves `auth.json` alone; run `codex login`. Other refresh failures keep the login and report unavailable usage.

### Refresh Claude Code's credentials file

Claude Code's file login, `~/.claude/.credentials.json` or the one under `CLAUDE_CONFIG_DIR`, lasts about eight hours and is refreshed only while Claude Code runs. When its `expiresAt` is within five minutes, or the usage API answers 401, the API refreshes it the way Claude Code does, with the same lock, re-read, compare and single-link rules as the Codex login:

1. Posts the refresh grant as JSON to `https://platform.claude.com/v1/oauth/token` with Claude Code's client ID.
2. Writes `claudeAiOauth.accessToken`, `refreshToken` and `expiresAt`, in milliseconds, back through a temporary file and a rename. Scopes, plan and every other field stay as they were, and so does the file's mode. A response without a new refresh token keeps the old one.

An `invalid_grant` answer, for a refresh token that's expired or revoked, reports the account with `errorCode: "SIGN_IN_REQUIRED"` and leaves the file alone; run `claude` and `/login`. The macOS Keychain entry is never refreshed or written.

Discovery checks only fixed supported locations, never walks ancestor directories. Unsafe or malformed files return sanitized unavailable results. Human credential readers are unchanged.

## Read a response

Stdout contains exactly one UTF-8 JSON object and a newline. A completed observation exits 0, even when the account is unavailable or missing. Protocol, deadline and transport failures exit 1 with a fixed sanitized error. Stderr and raw provider errors are not response fields.

```json
{
  "protocolVersion": 2,
  "ok": true,
  "family": "codex",
  "account": {
    "label": "Codex",
    "credentialSource": "codex-cli",
    "status": "success",
    "observedAt": "2026-01-01T00:00:00.000Z",
    "cacheAgeMs": 0,
    "stale": false,
    "limits": [
      {
        "label": "5-hour limit",
        "percentage": 25,
        "percentageMeaning": "used",
        "resetLabel": "01-02 3:00 PM",
        "resetAt": null
      }
    ]
  }
}
```

### Account and status

Each family has one account at most. `account` is `null` when the family has no login or its config switch is off.

- `label` is the family's fixed name: `Anthropic`, `Claude Code`, `Codex` or `GitHub Copilot`. It never carries raw metadata, emails, tokens, account identifiers or credential paths.
- `credentialSource` is `pi-oauth`, `claude-code`, `codex-cli`, `gh-cli` or `unknown`.
- `status` is `success`, `error` or `not-configured`. An error account has an empty `limits` array, no raw error text and `errorCode: "USAGE_UNAVAILABLE"`, or `"SIGN_IN_REQUIRED"` when the login has to be signed in again.

### Limits and reset times

All adapters report used percentages, not task tokens or context-window usage: Anthropic utilization, Codex used percent, and Copilot credits used / configured allowance. `percentageMeaning` is always `used`.

Missing percentages stay `null`; zero means a reported zero. The machine layer preserves adapter values above 100.

Unrecognized limit labels become numbered limits. Anthropic paid monthly credits appear as `Extra usage` only when enabled. Machine mode does not invent their reset dates. A Claude subscription that counts Fable's use in a weekly window of its own reports it as `Fable Weekly limit`, after `Weekly limit`; an account without one has no such limit. Other models' own windows become numbered limits. The usage API reports no banked resets for Claude subscriptions, so their accounts never carry `banked`.

`resetLabel` is the adapter's human-formatted time in the process timezone, or null. `resetAt` is always null because adapters do not retain the absolute timestamp. Do not parse the label into an invented ISO instant. Optional Codex `banked: {count, expiresLabel}` reports banked rate-limit resets and the next expiry label, or null when no expiry is available. It is absent when the account has none; there is no zero count.

### Freshness

Machine observations are freshly fetched; they neither read nor write the human Anthropic cache. `observedAt` records completion. `cacheAgeMs: 0` and `stale: false` describe that exchange, including errors. Caller caches must advance age and mark retained observations stale after failure.

### Errors

```json
{
  "protocolVersion": 2,
  "ok": false,
  "error": { "code": "USAGE_UNAVAILABLE", "message": "Usage is unavailable." }
}
```

Malformed input uses `INVALID_REQUEST` and `Invalid usage JSON request.`. Do not fall back to a TUI or another private interface on error.

## Bounds and cancellation

| Limit              | Value                                 |
| ------------------ | ------------------------------------- |
| Stdin              | 4096 bytes, closed within two seconds |
| Credential file    | 256 KiB                               |
| Query deadline     | Ten seconds after stdin validation    |
| Provider response  | 1 MiB; redirects rejected             |
| Limits per account | 32                                    |
| Output             | 65536 bytes                           |

Excess limit counts fail rather than return an arbitrary subset. Fetches use the query cancellation signal. SIGINT/SIGTERM cancels the owned query. Machine mode starts no detached children; only the two credential helpers described above may run.

## Validate without real credentials

From Visor's root:

```sh
bun --no-env-file test --isolate \
  ./packages/cli-shared/src/features/ai-usage/json.test.ts \
  ./apps/cli/src/index.usage.test.ts \
  ./packages/cli-shared/src/features/ai-usage/auth/codex-refresh.test.ts \
  ./packages/cli-shared/src/features/ai-usage/auth/claude-code-refresh.test.ts
```

The smoke tests create a temporary HOME with fake OAuth references and helpers, preload fake fetch, and invoke the source entry point. They check bounded invalid requests, the Codex account's percentages, FIFO/symlink/oversize rejection and pre-aborted queries. They verify unchanged auth files and no unexpected helper calls, then remove fixtures. The Codex and Claude Code refresh tests write fixture logins into the temporary HOME and refresh against a local token endpoint. No real credentials or providers are needed.

See the [request and response types](../../packages/cli-shared/src/features/ai-usage/json-protocol.ts) and [machine implementation](../../packages/cli-shared/src/features/ai-usage/json.ts).
