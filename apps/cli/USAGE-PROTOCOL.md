# Read-only usage JSON API v4

`visor --ai-usage-json` queries account usage without launching a TUI. Pass the flag alone. It skips the managed workspace protocol, scheduler, and config wizard, and is separate from `visor usage`.

The app and CLI share the contract in [`packages/shared/src/models/provider-usage.ts`](../../packages/shared/src/models/provider-usage.ts). Each family maps to one reader in `USAGE_READERS` (`packages/cli-shared/src/features/ai-usage/providers.ts`).

Version 4 added `kind` and per-model `model`. Version 3 replaced v2's `codex` and `github-copilot` families with per-Pi-provider families and added `amount`, `readings`, and `resetAt`. Older versions return `INVALID_REQUEST`, so rebuild the CLI with the app.

## Send a request

Write one JSON object to stdin and close it:

```sh
printf '%s\n' '{"protocolVersion":4,"family":"openai-codex"}' | visor --ai-usage-json
```

| Field             | Values                                                |
| ----------------- | ----------------------------------------------------- |
| `protocolVersion` | `4`                                                   |
| `family`          | `anthropic`, `claude-code`, or a Pi provider id below |

`visor` reads `anthropic` (Pi's Anthropic sign-in) and `claude-code` directly. Other families go through [pi-usage](https://github.com/narumiruna/pi-extensions/tree/main/packages/pi-usage), limited to `openai-codex`, `openai`, `github-copilot`, `openrouter`, `fireworks`, `vercel-ai-gateway`, `opencode-go`, and `xai`.

Disabling `anthropic` or `claude-code` in `~/.config/visor/default/config.json` (or a custom CLI's config dir) returns no account. The CLI rejects unknown fields, passed credentials, unsupported families/versions, extra args, multiple JSON values, input over 4096 bytes, and stdin open past two seconds. Source installs run `bin/visor.ts` with `bun --no-env-file`; never wrap in `pnpx` or use a stale binary.

## Read existing credentials safely

Callers never pass credentials, and this mode never runs login or logout. It refreshes only Pi sign-ins (via Pi) and [Claude Code's credentials file](#refresh-claude-codes-credentials-file). The only external helpers run are `security find-generic-password` for Claude Code on macOS (pick **Always Allow** to stop repeat prompts) and `gh auth token` for [organization Copilot pools](#github-copilot-from-an-organizations-pool).

### Pi's sign-ins and pi-usage

`visor` starts an isolated Pi session on `~/.pi/agent` (or `PI_CODING_AGENT_DIR`) loading only `pi-usage` and its listener, with no tools, skills, context files, MCP servers, user extensions, or child processes, inside an empty shared temp dir (`visor-usage`). It selects a placeholder model and queries `usage:query:v1` with `refresh: true` ([usage API](https://github.com/narumiruna/pi-extensions/blob/main/packages/pi-usage/docs/api/usage-v1.md)).

Pi refreshes OAuth tokens within five minutes of expiry under lock, updating `auth.json`. `pi-usage` checks provider origins before sending credentials, `visor` disables HTTP redirects for usage requests, and non-regular credential files fail immediately. For `anthropic`, `visor` reads plan windows and Claude extra usage (monthly spend and limit) in one request using Pi's token.

| Family       | Credential                     | Reports                                                       |
| ------------ | ------------------------------ | ------------------------------------------------------------- |
| Anthropic    | Pi's `anthropic` OAuth sign-in | Plan windows and extra usage spend against its monthly limit  |
| Claude Code  | File, or macOS Keychain        | Plan windows                                                  |
| Pi providers | Pi's sign-in or key            | Windows, allowances, balances, and spend reported by pi-usage |
| Copilot pool | GitHub CLI login               | Organization included credits and additional usage spend      |

API keys instead of OAuth sign-ins for `anthropic`, `openai-codex`, `github-copilot`, or `xai` return no account. `openai` reports plan status only unless `pi-usage`'s Codex companion setting is enabled.

### GitHub Copilot from an organization's pool

Organization-paid Copilot seats share one included AI credit pool. Settings, Providers saves the org in `usage-accounts.json` under `$XDG_CONFIG_HOME/visor` or `~/.config/visor`. `visor` reads it only as a regular file you own, never through a link:

```json
{ "github-copilot": { "organization": "acme" } }
```

Without a valid `github-copilot` entry, `visor` falls back to the personal seat via `pi-usage`. For org pools, `visor` runs `gh auth token` (requires an org owner or billing manager) against GitHub API version `2026-03-10`:

- `/organizations/{org}/settings/billing/usage/summary?product=Copilot` returns monthly `copilot_ai_unit` credits (`grossQuantity` used, `netAmount` USD beyond the pool).
- `/orgs/{org}/copilot/billing` returns the plan and seat count (1,900 credits per Business seat, 3,900 per Enterprise seat; other plans or zero seats omit `limit` and set `percentage` to `null`).

The account sets `accountName` to the org and `credentialSource` to `github-cli`, with limit `Included credits` (`amount: {used, limit, unit: "count"}`, `resetAt` midnight UTC on the 1st of next month) and readings `Your credits` (`count`, the `gh` login's own this month, left out when GitHub doesn't answer) and `Additional usage` (`usd`). Missing/rejected `gh` logins return `SIGN_IN_REQUIRED`; permission or `gh` errors return `USAGE_UNAVAILABLE` with `errorReason: "provider-error"`.

### Refresh Claude Code's credentials file

Claude Code's file token (`~/.claude/.credentials.json` or under `CLAUDE_CONFIG_DIR`) expires in ~8 hours. Within five minutes of `expiresAt` or on HTTP 401, `visor` refreshes it under a file lock, re-reads it, and writes back only when the login is still the one it used and the file is a regular file with a single link:

1. POST the refresh grant JSON to `https://platform.claude.com/v1/oauth/token` with Claude Code's client ID.
2. Atomically write `claudeAiOauth.accessToken`, `refreshToken` (keeping the old one if omitted), and `expiresAt` (ms) via temp file and rename, preserving mode and other fields.

An `invalid_grant` response leaves the file alone and returns `SIGN_IN_REQUIRED` (run `claude` and `/login`). On macOS, `visor` reads Claude Code's Keychain entry first, as it is, giving up after five seconds, and never refreshes or writes it; Claude Code refreshes its own. There the file is read only when the Keychain has no login, since a file beside a Keychain login is one a rejected Keychain write left. Discovery checks only fixed paths without walking ancestors, and unsafe or malformed files return sanitized unavailable errors.

## Read a response

Stdout emits one UTF-8 JSON object and a newline. Completed observations exit 0 even when missing or unavailable; protocol, deadline, and transport errors exit 1 with a sanitized error. Stderr and raw provider errors never appear in responses.

```json
{
  "protocolVersion": 4,
  "ok": true,
  "family": "openrouter",
  "account": {
    "label": "OpenRouter",
    "credentialSource": "pi",
    "status": "success",
    "observedAt": "2026-01-01T00:00:00.000Z",
    "cacheAgeMs": 0,
    "stale": false,
    "limits": [
      {
        "label": "Key limit",
        "kind": "credits",
        "percentage": 60,
        "percentageMeaning": "used",
        "resetLabel": null,
        "resetAt": null,
        "amount": { "used": 6, "remaining": 4, "limit": 10, "unit": "usd" }
      }
    ],
    "readings": [{ "label": "Usage this month", "value": 6, "unit": "usd" }]
  }
}
```

### Account and status

Each family returns one account at most, or `null` if unconfigured or disabled.

- `label` is the fixed family name (`Anthropic`, `Claude Code`, `Codex`) without metadata, tokens, IDs, or paths.
- `accountName` (optional) holds the email or org from Anthropic's OAuth profile, `.claude.json`, or the Copilot org pool.
- `credentialSource` is `pi-oauth`, `claude-code`, `pi`, `github-cli`, or `unknown`.
- `status` is `success`, `error`, or `not-configured`. Errors set `limits: []`, omit raw text, and set `errorCode` to `SIGN_IN_REQUIRED` or `USAGE_UNAVAILABLE`.
- Definite auth refusals (`invalid_grant`, token refresh 400/401/403, or Anthropic rejecting a freshly refreshed token) return `SIGN_IN_REQUIRED`, clearing caller caches. Transient errors return `USAGE_UNAVAILABLE` with `errorReason` (`network`, `timeout`, `rate-limited`, `provider-error`), letting callers keep stale data.

### Limits, amounts and readings

`limits` describe allowances (`windowMinutes` picks client icons). `percentage` is always used share (`percentageMeaning: "used"`), `null` without a limit, and preserved above 100.

`amount` carries optional `used`, `remaining`, `limit`, and `unit` (`usd`, `currency`, `count`, plus ISO `currency` when known), used by monetary/unit limits including Anthropic's `Extra usage`. `readings` report extra metrics (balances, monthly spend, plan status) without combining across providers or currencies.

`kind` is `window`, `model` (sets `model`), `extra` (Anthropic extra usage), or `credits`. Optional `covers` lists, in lower case, the model families and tiers that share a limit (such as `["gemini", "flash"]`) when a provider splits its limits by family; readers scope a model's limits by it and never by a label's wording. Window labels follow patterns like `5-hour limit`, `Weekly limit`, `Fable Weekly limit`, or `GPT-Codex-Spark Weekly limit`; provider labels strip control chars and cap at 80 chars. `resetLabel` is formatted in the process timezone or `null`, `resetAt` is ISO when known (absent on Anthropic windows), and optional `banked: {count, expiresLabel}` reports banked Codex resets.

### Freshness

Queries always fetch fresh data and never touch the human Anthropic cache. `observedAt` records completion; `cacheAgeMs: 0` and `stale: false` describe the exchange, including errors. Caller caches track age and mark retained entries stale after failures.

### Errors

```json
{
  "protocolVersion": 4,
  "ok": false,
  "error": { "code": "USAGE_UNAVAILABLE", "message": "Usage is unavailable." }
}
```

Malformed input returns `INVALID_REQUEST` with `Invalid usage JSON request.`. Never fall back to a TUI or private interface on error.

## Bounds and cancellation

| Limit              | Value                                                                |
| ------------------ | -------------------------------------------------------------------- |
| Stdin              | 4096 bytes, closed within two seconds                                |
| Credential file    | 256 KiB                                                              |
| Query deadline     | Ten seconds after stdin validation                                   |
| Provider response  | 1 MiB for visor's readers, 64 KiB for pi-usage's; redirects rejected |
| Limits per account | 32                                                                   |
| Readings           | 16                                                                   |
| Output             | 65536 bytes                                                          |

Exceeding any limit fails the query without truncation. Fetches honor the query abort signal, SIGINT/SIGTERM cancel queries and close the Pi session before exit, and no detached children spawn.

## Validate without real credentials

From the repository root:

```sh
bun --no-env-file test --isolate \
  ./packages/cli-shared/src/features/ai-usage/json.test.ts \
  ./packages/cli-shared/src/features/ai-usage/pi-usage \
  ./apps/cli/src/index.usage.test.ts \
  ./packages/cli-shared/src/features/ai-usage/auth/claude-code-refresh.test.ts \
  ./packages/cli-shared/src/features/ai-usage/providers/copilot-organization.test.ts
```

Tests run against a temp `HOME` with fake Pi sign-ins and a preloaded fake `fetch`, covering request bounds, `pi-usage` Codex reads, Anthropic OAuth refresh, invalid/symlink/FIFO credentials, and pre-aborted queries.

See the [request and response types](../../packages/shared/src/models/provider-usage.ts), [machine implementation](../../packages/cli-shared/src/features/ai-usage/json.ts), and [pi-usage host](../../packages/cli-shared/src/features/ai-usage/pi-usage/host.ts).
