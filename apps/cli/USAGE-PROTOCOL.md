# Read-only usage JSON API v4

`visor --ai-usage-json` queries account usage without a TUI, in either build. Use the flag alone. This interface does not use the managed workspace protocol, scheduler or config wizard. The interactive `visor usage` view is separate.

The app and visor share one definition of the contract in [`packages/shared/src/models/provider-usage.ts`](../../packages/shared/src/models/provider-usage.ts): the request schema, the families and their labels, the limit and reset label patterns, the limit and reading caps and the credential sources. visor reads each family through one entry in `USAGE_READERS`, in `packages/cli-shared/src/features/ai-usage/providers.ts`.

Version 4 added each limit's `kind`, and `model` for a model's own window. Version 3 replaced version 2's `codex` and `github-copilot` families with one family per Pi provider, and added `amount`, `readings` and a filled `resetAt`. A request in an older version gets `INVALID_REQUEST`, so a Visor and a visor from either side of a change don't read each other's usage. Rebuild the CLI with the app.

## Send a request

Send one JSON object, then close stdin:

```sh
printf '%s\n' '{"protocolVersion":4,"family":"openai-codex"}' | visor --ai-usage-json
```

| Field             | Values                                                |
| ----------------- | ----------------------------------------------------- |
| `protocolVersion` | `4`                                                   |
| `family`          | `anthropic`, `claude-code`, or a Pi provider id below |

A request selects one family. `anthropic` is Pi's Anthropic sign-in and `claude-code` is Claude Code's own. visor reads both itself. Every other family is a Pi provider read through the [pi-usage](https://github.com/narumiruna/pi-extensions/tree/main/packages/pi-usage) extension: `openai-codex`, `openai`, `github-copilot`, `openrouter`, `fireworks`, `vercel-ai-gateway`, `opencode-go` and `xai`. pi-usage reads more providers than these. visor asks only for these.

`anthropic` and `claude-code` switched off in visor's config, `~/.config/visor/default/config.json`, return no account. A visor of your own reads the config under its own id. A selector does not guarantee credentials or usage data are available.

The API rejects unknown fields, credentials, unsupported families or versions, extra arguments, multiple JSON values, input over 4096 bytes and stdin left open for more than two seconds.

Source installs can run `bin/visor.ts` with Bun. Its shebang uses `bun --no-env-file`. Do not wrap this API in `pnpx` or substitute a stale compiled install.

## Read existing credentials safely

The caller never sends credentials. The API never calls login or logout. It refreshes and writes only Pi's own sign-ins, through Pi, and [Claude Code's credentials file](#refresh-claude-codes-credentials-file). Claude Code on macOS may run `security find-generic-password` to read its Keychain entry. macOS may ask for access once, and **Always Allow** keeps later reads quiet. `github-copilot` read from an organization's pool runs `gh auth token`, [below](#github-copilot-from-an-organizations-pool). No other helper runs.

### Pi's sign-ins and pi-usage

visor starts one Pi session of its own for usage: Pi's model runtime over `~/.pi/agent`, or `PI_CODING_AGENT_DIR`, with only pi-usage and visor's listener loaded. It loads no tools, skills, context files, MCP servers or the owner's other extensions. It starts no child processes, never prompts and writes nothing to its working folder. That folder is one shared empty folder, `visor-usage` in the system temp folder, so none is left behind however the process ends. The session selects a placeholder model so pi-usage reads only the provider it's asked about. visor asks pi-usage over its process-local `usage:query:v1` channel with `refresh: true`, as its [usage API](https://github.com/narumiruna/pi-extensions/blob/main/packages/pi-usage/docs/api/usage-v1.md) defines.

Pi resolves each provider's credential and refreshes an OAuth sign-in within five minutes of its expiry, under its own lock, writing `auth.json` as Pi in a terminal would. pi-usage sends a credential only to its provider's official usage endpoint and checks the provider's resolved origin first. visor turns redirects off for those endpoints, for the usage session's own requests only. A credentials file that isn't a regular file fails the read rather than block.

For `anthropic`, visor reads the plan windows and Claude extra usage itself in one request to Anthropic's usage endpoint, with the access token Pi resolves. Extra usage carries this month's spend and the monthly limit.

| Family       | Credential                     | Reports                                                        |
| ------------ | ------------------------------ | -------------------------------------------------------------- |
| Anthropic    | Pi's `anthropic` OAuth sign-in | Plan windows, and extra usage spend against its monthly limit  |
| Claude Code  | File, or macOS Keychain        | Plan windows                                                   |
| Pi providers | Pi's sign-in or key            | What pi-usage reports: windows, allowances, balances and spend |
| Copilot pool | The GitHub CLI login           | An organization's included credits, and additional usage spend |

An API key in place of an OAuth sign-in for `anthropic`, `openai-codex`, `github-copilot` or `xai` has no usage to read, and returns no account. The newer `openai` sign-in reports a plan status reading and no windows unless pi-usage's own Codex companion setting is on.

### GitHub Copilot from an organization's pool

When an organization pays for the owner's Copilot seat, the seat itself reports no limit. The organization's seats share one pool of included AI credits. Visor's Settings, Providers saves which organization to read in `usage-accounts.json` in Visor's shared config folder, `$XDG_CONFIG_HOME/visor` or `~/.config/visor`, which every visor build reads:

```json
{ "github-copilot": { "organization": "acme" } }
```

No file, no `github-copilot` key, or a file that isn't a small regular file of this shape reads the owner's own seat through pi-usage. The request doesn't change with the choice.

Pi's Copilot sign-in can't read an organization's billing, so visor reads it with the GitHub CLI's login, from `gh auth token`, which needs an owner or billing manager of the organization. It asks GitHub, with API version `2026-03-10`:

- `/organizations/{org}/settings/billing/usage/summary?product=Copilot`, for the month's `copilot_ai_unit` credits. `grossQuantity` is what's used and `netAmount` the dollars spent beyond the pool.
- `/orgs/{org}/copilot/billing`, for the plan and the seats. GitHub doesn't report the pool's size, so visor counts 1,900 credits for each Copilot Business seat and 3,900 for each Enterprise seat. Without seats, or for another plan, the limit has no `limit` amount and a null percentage.

The account has `accountName` set to the organization and `credentialSource` `github-cli`. Its one limit is `Included credits`, with `amount` `{used, limit, unit: "count"}` and `resetAt` at midnight UTC on the first of next month, and its one reading is `Additional usage` in `usd`. No GitHub CLI login, or one GitHub rejects, is `SIGN_IN_REQUIRED`. A login that can't read the organization's billing, or a `gh` that can't run, is `USAGE_UNAVAILABLE` with `provider-error`.

### Refresh Claude Code's credentials file

Claude Code's file login, `~/.claude/.credentials.json` or the one under `CLAUDE_CONFIG_DIR`, lasts about eight hours, and Claude Code refreshes it only while it runs. When its `expiresAt` is within five minutes, or the usage API answers 401, the API refreshes it the way Claude Code does, with the same lock, re-read, compare and single-link rules as the Codex login:

1. Posts the refresh grant as JSON to `https://platform.claude.com/v1/oauth/token` with Claude Code's client ID.
2. Writes `claudeAiOauth.accessToken`, `refreshToken` and `expiresAt`, in milliseconds, back through a temporary file and a rename. Scopes, plan and every other field stay as they were, and so does the file's mode. A response without a new refresh token keeps the old one.

An `invalid_grant` answer, for a refresh token that's expired or revoked, reports the account with `errorCode: "SIGN_IN_REQUIRED"` and leaves the file alone. Run `claude` and `/login`. The macOS Keychain entry is never refreshed or written.

Discovery checks only fixed supported locations and never walks ancestor directories. Unsafe or malformed files return sanitized unavailable results.

## Read a response

Stdout contains exactly one UTF-8 JSON object and a newline. A completed observation exits 0, even when the account is unavailable or missing. Protocol, deadline and transport failures exit 1 with a fixed sanitized error. Stderr and raw provider errors are not response fields.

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

Each family has one account at most. `account` is `null` when the family has no sign-in, or its config switch is off.

- `label` is the family's fixed name, such as `Anthropic`, `Claude Code` or `Codex`. It never carries raw metadata, tokens, account identifiers or credential paths.
- `accountName`, when present, says which account it is for the owner's own views: the email, or else the organization, from Anthropic's OAuth profile for `anthropic`, or from Claude Code's own `.claude.json` for `claude-code`, or the organization whose Copilot pool `github-copilot` reads.
- `credentialSource` is `pi-oauth` for Pi's Anthropic sign-in, `claude-code`, `pi` for a pi-usage provider, `github-cli` for an organization's Copilot pool, or `unknown`.
- `status` is `success`, `error` or `not-configured`. An error account has an empty `limits` array, no raw error text and `errorCode: "USAGE_UNAVAILABLE"`, or `"SIGN_IN_REQUIRED"` when the sign-in has to be renewed. Only a definite refusal is `SIGN_IN_REQUIRED`: a token endpoint answering `invalid_grant`, 400, 401 or 403, or Anthropic refusing a token Pi had just refreshed. A failure a later read may get past keeps `USAGE_UNAVAILABLE` and says why in `errorReason`: `network`, `timeout`, `rate-limited` or `provider-error`. Caller caches keep their last good reading through those, marked stale, and drop it for `SIGN_IN_REQUIRED`.

### Limits, amounts and readings

`limits` are allowances. `windowMinutes`, when present, is how long a window runs, and the apps pick its icon by it. `percentage` is the used share, never inferred from a balance. It's a window's own percentage, or used against limit for an allowance counted in money or units. It's `null` when the provider gave no limit. Zero means a reported zero. `percentageMeaning` is always `used`. The machine layer preserves values above 100.

`amount` appears on an allowance counted in money or units: `used`, `remaining` and `limit` as reported, missing when not reported, with `unit` `usd`, `currency` or `count`. A `currency` amount also carries `currency`, an ISO code, when known. Anthropic's `Extra usage` carries its spend and monthly limit this way.

`readings` are what an account reports beside its limits, like a prepaid balance, spend this month or a plan's status. Each keeps its own label, unit and currency. They're never combined across providers or currencies.

`kind` says what a limit counts. `window` is a window of time and `model` is one model's own window, with the model's name in `model`. `extra` is Anthropic's extra usage, and `credits` is an allowance counted in money or units. Visor's own Anthropic readers name windows from a fixed list, like `5-hour limit`, and put the model first in a model's window, like `Fable Weekly limit`. pi-usage names its windows by their length, like `5-hour limit` or `Weekly limit`, with the model first for a model's own, like `GPT-Codex-Spark Weekly limit`. Other names are the provider's, cleaned of control characters and cut to 80 characters.

`resetLabel` is the human-formatted time in the process timezone, or null. `resetAt` is the same instant as an ISO time when the reader knows it, and null otherwise. Anthropic's own windows give only the label. Optional `banked: {count, expiresLabel}` reports Codex rate limit resets banked for later; it is absent when the account has none.

### Freshness

visor fetches machine observations fresh. They neither read nor write the human Anthropic cache. `observedAt` records completion. `cacheAgeMs: 0` and `stale: false` describe that exchange, including errors. Caller caches must advance age and mark retained observations stale after failure.

### Errors

```json
{
  "protocolVersion": 4,
  "ok": false,
  "error": { "code": "USAGE_UNAVAILABLE", "message": "Usage is unavailable." }
}
```

Malformed input uses `INVALID_REQUEST` and `Invalid usage JSON request.`. Do not fall back to a TUI or another private interface on error.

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

Excess counts fail rather than return an arbitrary subset. Fetches use the query cancellation signal, and pi-usage's requests end with it. SIGINT or SIGTERM cancels the owned query, and the usage session closes before the process exits. Machine mode starts no detached children.

## Validate without real credentials

From Visor's root:

```sh
bun --no-env-file test --isolate \
  ./packages/cli-shared/src/features/ai-usage/json.test.ts \
  ./packages/cli-shared/src/features/ai-usage/pi-usage \
  ./apps/cli/src/index.usage.test.ts \
  ./packages/cli-shared/src/features/ai-usage/auth/claude-code-refresh.test.ts \
  ./packages/cli-shared/src/features/ai-usage/providers/copilot-organization.test.ts
```

The smoke tests create a temporary HOME with fake Pi sign-ins, preload a fake fetch, and invoke the source entry point. They check bounded invalid requests, a Codex account read through pi-usage, Pi renewing an expired Anthropic sign-in and saving it, malformed, oversize, symlinked and FIFO credentials, and pre-aborted queries. No real credentials or providers are needed.

See the [request and response types](../../packages/shared/src/models/provider-usage.ts), the [machine implementation](../../packages/cli-shared/src/features/ai-usage/json.ts) and [the pi-usage host](../../packages/cli-shared/src/features/ai-usage/pi-usage/host.ts).
