import * as z from 'zod/mini';

import { GITHUB_LOGIN } from '../github';
import { isDateString } from '../wire';
import { limitResetText } from './usage-labels';

/**
 * The Pi providers whose usage visor reads through the pi-usage extension, by their Pi ids. Each one
 * is a family of its own.
 */
export const PI_USAGE_FAMILIES = [
  'openai-codex',
  'openai',
  'github-copilot',
  'openrouter',
  'fireworks',
  'vercel-ai-gateway',
  'opencode-go',
  'xai',
] as const;

/** The accounts visor reads with its own readers rather than pi-usage: Anthropic's two. */
export const OWN_USAGE_FAMILIES = ['anthropic', 'claude-code'] as const;

/** Whether visor reads an account itself rather than through pi-usage. */
export const isOwnUsageFamily = (family: string): family is (typeof OWN_USAGE_FAMILIES)[number] =>
  (OWN_USAGE_FAMILIES as readonly string[]).includes(family);

/**
 * The accounts only the app reads, in its own process: their sign-in belongs to the app, so visor,
 * which runs on its own, has no way to read them.
 */
export const APP_USAGE_FAMILIES = ['antigravity'] as const;

export type AppUsageFamily = (typeof APP_USAGE_FAMILIES)[number];

export const isAppUsageFamily = (family: string): family is AppUsageFamily =>
  (APP_USAGE_FAMILIES as readonly string[]).includes(family);

/** The accounts visor reads, which its usage protocol can ask for. */
export const CLI_USAGE_FAMILIES = [...OWN_USAGE_FAMILIES, ...PI_USAGE_FAMILIES] as const;

export type CliUsageFamily = (typeof CLI_USAGE_FAMILIES)[number];

/**
 * Every account Visor shows, named by the Pi provider whose chats it counts: Anthropic through Pi's
 * sign-in, the Claude Code subscription through Claude Code's own, pi-usage's providers, then the
 * ones the app reads itself.
 */
export const PROVIDER_USAGE_FAMILIES = [...CLI_USAGE_FAMILIES, ...APP_USAGE_FAMILIES] as const;

export type ProviderUsageFamily = (typeof PROVIDER_USAGE_FAMILIES)[number];

export type PiUsageFamily = (typeof PI_USAGE_FAMILIES)[number];

const isFamily = (provider: string): provider is ProviderUsageFamily =>
  (PROVIDER_USAGE_FAMILIES as readonly string[]).includes(provider);

/** What the usage views call a provider's account: its reader's name, or else the provider's id. */
export const usageAccountLabel = (provider: string) => {
  const family = providerUsageFamily(provider);

  return family ? PROVIDER_USAGE_LABELS[family] : provider;
};

/** The account a provider's chats count against, or null for a provider no reader covers. */
export const providerUsageFamily = (provider: string): ProviderUsageFamily | null =>
  isFamily(provider) ? provider : null;

/**
 * What a limit counts: a window of time, one model's own window, Anthropic's extra usage (paid
 * credits beyond the plan, billed monthly) or an allowance counted in money or units.
 */
export const PROVIDER_USAGE_LIMIT_KINDS = ['window', 'model', 'extra', 'credits'] as const;

export type ProviderUsageLimitKind = (typeof PROVIDER_USAGE_LIMIT_KINDS)[number];

const DAY_MINUTES = 1440;

/**
 * Which icon a limit takes: a clock for a window under a day, a calendar for a day and longer, coins
 * for credits. A status line keeps to the clock windows while none is near its limit.
 */
export const usageWindowKind = ({
  windowMinutes,
  kind,
}: {
  windowMinutes?: number;
  kind: ProviderUsageLimitKind;
}) => {
  if (windowMinutes !== undefined) return windowMinutes < DAY_MINUTES ? 'clock' : 'calendar';

  return kind === 'extra' || kind === 'credits' ? 'credits' : 'gauge';
};

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** When a limit resets, as visor prints it, such as `03-14 9:30 PM`. */
export const PROVIDER_USAGE_RESET_LABEL = /^\d{2}-\d{2} \d{1,2}:\d{2} [AP]M$/;

/** A moment as a reset label, in this machine's time zone. */
export const usageResetLabel = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = date.getHours();

  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${hours % 12 || 12}:${pad(date.getMinutes())} ${hours >= 12 ? 'PM' : 'AM'}`;
};

// The one name visor gives each family's account.
export const PROVIDER_USAGE_LABELS = {
  anthropic: 'Anthropic',
  'claude-code': 'Claude Code',
  'openai-codex': 'Codex',
  openai: 'OpenAI',
  'github-copilot': 'GitHub Copilot',
  openrouter: 'OpenRouter',
  fireworks: 'Fireworks',
  'vercel-ai-gateway': 'Vercel AI Gateway',
  'opencode-go': 'OpenCode Go',
  xai: 'xAI',
  antigravity: 'Antigravity',
} as const satisfies Record<ProviderUsageFamily, string>;

/** The most limits one account reports. */
export const PROVIDER_USAGE_MAX_LIMITS = 32;

export const PROVIDER_USAGE_CREDENTIAL_SOURCES = [
  'pi-oauth',
  'claude-code',
  'pi',
  'github-cli',
  'unknown',
] as const;

export type ProviderUsageCredentialSource = (typeof PROVIDER_USAGE_CREDENTIAL_SOURCES)[number];

const TimestampSchema = z.string().check(z.regex(TIMESTAMP), z.refine(isDateString));

const AgeSchema = z.int().check(z.gte(0));

export const ProviderUsageBankedSchema = z.object({
  count: z.int().check(z.gt(0)),
  expiresLabel: z.nullable(z.string().check(z.regex(PROVIDER_USAGE_RESET_LABEL))),
});

export type ProviderUsageBanked = z.infer<typeof ProviderUsageBankedSchema>;

const MAX_TEXT = 80;

const TextSchema = z
  .string()
  .check(z.minLength(1), z.maxLength(MAX_TEXT), z.regex(/^[^\p{Cc}\p{Cf}]+$/u));

/** Text a provider wrote as one short line: control and format characters become spaces. */
export const usageText = (text: string) =>
  text
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT);

export const usageShare = (value: number) => Math.round(value * 10) / 10;

const AmountSchema = z.number().check(z.refine(Number.isFinite));

/** Money in US dollars, money in another currency the reading names, or a plain count. */
export const PROVIDER_USAGE_UNITS = ['usd', 'currency', 'count'] as const;

const CURRENCY = /^[A-Z]{3}$/;

const CurrencySchema = z.string().check(z.regex(CURRENCY));

export const isUsageCurrency = (currency: unknown): currency is string =>
  typeof currency === 'string' && CURRENCY.test(currency);

/**
 * An allowance counted in money or units rather than a percentage: how much of the limit is used
 * and how much is left, as the provider reports them. Missing means not reported, never zero.
 */
const LimitAmountSchema = z.object({
  used: z.optional(AmountSchema),
  remaining: z.optional(AmountSchema),
  limit: z.optional(AmountSchema),
  unit: z.enum(PROVIDER_USAGE_UNITS),
  currency: z.optional(CurrencySchema),
});

const WindowMinutesSchema = z.number().check(z.gt(0), z.refine(Number.isFinite));

const LimitSchema = z.object({
  label: TextSchema,
  kind: z.enum(PROVIDER_USAGE_LIMIT_KINDS),
  /** The model a `model` limit counts alone, like Fable. */
  model: z.optional(TextSchema),
  /**
   * The model families, and tiers of one, that share the limit, in lower case, from a provider that
   * splits its limits that way. Without it the limit is the whole account's.
   */
  covers: z.optional(z.array(TextSchema).check(z.maxLength(8))),
  windowMinutes: z.optional(WindowMinutesSchema),
  percentage: z.nullable(z.number().check(z.gte(0))),
  percentageMeaning: z.literal('used'),
  resetLabel: z.nullable(z.string().check(z.regex(PROVIDER_USAGE_RESET_LABEL))),
  resetAt: z.nullable(TimestampSchema),
  amount: z.optional(LimitAmountSchema),
});

/**
 * Something an account reports beside its limits, such as a prepaid balance, spend so far or the
 * plan it's on. Each keeps its own label, unit and currency, and none is ever a share of a limit.
 */
const ReadingSchema = z.object({
  label: TextSchema,
  value: z.union([AmountSchema, TextSchema]),
  unit: z.optional(z.enum(PROVIDER_USAGE_UNITS)),
  currency: z.optional(CurrencySchema),
});

export type ProviderUsageLimitAmount = z.infer<typeof LimitAmountSchema>;

export type ProviderUsageReading = z.infer<typeof ReadingSchema>;

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** An amount as a reading or allowance shows it: dollars, another currency by its code, or a count. */
export const formatUsageAmount = (
  value: number | string,
  unit?: (typeof PROVIDER_USAGE_UNITS)[number],
  currency?: string,
) => {
  if (typeof value === 'string') return value;

  if (unit === 'usd') return `$${value.toFixed(2)}`;

  if (unit === 'currency')
    return currency ? `${number.format(value)} ${currency}` : number.format(value);

  return number.format(value);
};

/** An allowance's amounts, like `$6.00 of $10.00 used`, or empty when it has none to show. */
export const formatLimitAmount = (amount?: ProviderUsageLimitAmount) => {
  if (!amount) return '';

  const { used, remaining, limit, unit, currency } = amount;
  const shown = (value: number) => formatUsageAmount(value, unit, currency);

  if (used !== undefined && limit !== undefined) return `${shown(used)} of ${shown(limit)} used`;

  if (remaining !== undefined) return `${shown(remaining)} left`;

  return used === undefined ? '' : `${shown(used)} used`;
};

/** Why a read failed for now: the provider couldn't be reached, took too long, limited reads or answered with an error. */
export const PROVIDER_USAGE_ERROR_REASONS = [
  'network',
  'timeout',
  'rate-limited',
  'provider-error',
] as const;

export type ProviderUsageErrorReason = (typeof PROVIDER_USAGE_ERROR_REASONS)[number];

/** The most readings one account reports. */
export const PROVIDER_USAGE_MAX_READINGS = 16;

export const ProviderUsageAccountSchema = z.object({
  label: z.enum(Object.values(PROVIDER_USAGE_LABELS)),
  credentialSource: z.enum(PROVIDER_USAGE_CREDENTIAL_SOURCES),
  status: z.enum(['success', 'error', 'not-configured']),
  errorCode: z.optional(z.enum(['USAGE_UNAVAILABLE', 'SIGN_IN_REQUIRED'])),
  /** Why the last read failed, for one that may work next time; a renewed sign-in has none. */
  errorReason: z.optional(z.enum(PROVIDER_USAGE_ERROR_REASONS)),
  /** Which account it is, like its email, when the provider says; for the owner's own views. */
  accountName: z.optional(TextSchema),
  observedAt: TimestampSchema,
  cacheAgeMs: AgeSchema,
  stale: z.boolean(),
  limits: z.array(LimitSchema).check(z.maxLength(PROVIDER_USAGE_MAX_LIMITS)),
  /** Balances, spend and the like, apart from the limits. */
  readings: z.optional(z.array(ReadingSchema).check(z.maxLength(PROVIDER_USAGE_MAX_READINGS))),
  /** Rate limit resets banked for later, with when the next one to lapse expires. */
  banked: z.optional(ProviderUsageBankedSchema),
});

export type ProviderUsageAccount = z.infer<typeof ProviderUsageAccountSchema>;

/** The file in Visor's shared config folder that says whose pool an account's usage comes from. */
export const USAGE_ACCOUNTS_FILE = 'usage-accounts.json';

const GithubLoginSchema = z.string().check(z.regex(GITHUB_LOGIN));

/**
 * Whose usage an account shows when it can be another's: Copilot's own seat when unset, or the
 * included credits an organization pools for its seats. Keys a build doesn't know stay unread.
 */
export const UsageAccountsSchema = z.looseObject({
  'github-copilot': z.optional(z.object({ organization: GithubLoginSchema })),
});

export type UsageAccounts = z.infer<typeof UsageAccountsSchema>;

/** A usage-accounts file's choices, or none when it's missing a part this build can read. */
export const parseUsageAccounts = (text: string): UsageAccounts => {
  try {
    const parsed = UsageAccountsSchema.safeParse(JSON.parse(text));

    return parsed.success ? parsed.data : {};
  } catch {
    // Not JSON is no choice saved: the owner's own seat.
    return {};
  }
};

/** GitHub's summary of an organization's Copilot billing, which only its owners and billing managers read. */
export const copilotBillingPath = (organization: string) =>
  `organizations/${encodeURIComponent(organization)}/settings/billing/usage/summary?product=Copilot`;

/** Where Copilot's usage may come from: the owner's own seat, or an organization that gives it. */
export const CopilotUsageSourcesSchema = z.object({
  /** The organization chosen, or null for the owner's own seat. */
  organization: z.nullable(GithubLoginSchema),
  /** Whether the GitHub CLI login that reads an organization's billing could list them. */
  github: z.enum(['ready', 'signed-out', 'unavailable']),
  /** The organizations that give the owner's Copilot seat, and whether that login reads their billing. */
  organizations: z
    .array(z.object({ login: GithubLoginSchema, readable: z.boolean() }))
    .check(z.maxLength(20)),
});

export type CopilotUsageSources = z.infer<typeof CopilotUsageSourcesSchema>;

export const CopilotUsageChoiceSchema = z.strictObject({
  organization: z.nullable(GithubLoginSchema),
});

/** The version of visor's usage JSON API, which a change in its shape bumps. */
export const PROVIDER_USAGE_PROTOCOL_VERSION = 4;

/** What Visor asks visor's usage JSON mode for: one family's account, and nothing that could carry a credential. */
export const ProviderUsageRequestSchema = z.strictObject({
  protocolVersion: z.literal(PROVIDER_USAGE_PROTOCOL_VERSION),
  family: z.enum(CLI_USAGE_FAMILIES),
});

export type ProviderUsageRequest = z.infer<typeof ProviderUsageRequestSchema>;

/** The most a usage request and an answer may take on visor's pipes, in bytes. */
export const PROVIDER_USAGE_REQUEST_MAX_BYTES = 4096;

export const PROVIDER_USAGE_ANSWER_MAX_BYTES = 65_536;

/** How long visor waits for the request on its input, then for the providers to answer. */
export const PROVIDER_USAGE_REQUEST_MS = 2000;

export const PROVIDER_USAGE_READ_MS = 10_000;

/** How long Visor waits for visor's answer: both of visor's waits, and a moment to write it. */
export const PROVIDER_USAGE_ANSWER_MS = PROVIDER_USAGE_REQUEST_MS + PROVIDER_USAGE_READ_MS + 500;

/** Why visor turned a request down. A visor that can't read this protocol's request is unreadable. */
export const PROVIDER_USAGE_ERRORS = {
  unreadable: 'INVALID_REQUEST',
  unavailable: 'USAGE_UNAVAILABLE',
} as const;

export type ProviderUsageErrorCode =
  (typeof PROVIDER_USAGE_ERRORS)[keyof typeof PROVIDER_USAGE_ERRORS];

/** What visor prints for one request. */
export type ProviderUsageResponse =
  | {
      protocolVersion: typeof PROVIDER_USAGE_PROTOCOL_VERSION;
      ok: true;
      family: CliUsageFamily;
      account: ProviderUsageAccount | null;
    }
  | {
      protocolVersion: typeof PROVIDER_USAGE_PROTOCOL_VERSION;
      ok: false;
      error: { code: ProviderUsageErrorCode; message: string };
    };

type UsageShape = {
  state: string;
  providerId: string | null;
  family: ProviderUsageFamily | null;
  account: ProviderUsageAccount | null;
};

const consistent = ({ state, providerId, family, account }: UsageShape) => {
  const expected = providerId === null ? null : providerUsageFamily(providerId);

  if (family !== expected) return false;

  if (providerId === null) return !account && state === 'unavailable';

  if (expected === null) return !account && state === 'unavailable';

  return !account || account.label === PROVIDER_USAGE_LABELS[expected];
};

const ProviderUsageStateSchema = z.object({
  state: z.enum(['unavailable', 'loading', 'ready', 'error']),
  reason: z.optional(
    z.enum([
      'provider-not-selected',
      'unsupported-provider',
      'adapter-not-configured',
      'account-not-configured',
      'no-limits-reported',
      'closed',
      'cli-outdated',
    ]),
  ),
  cliPath: z.optional(z.string().check(z.maxLength(4096))),
  providerId: z.nullable(z.string().check(z.regex(/^[a-zA-Z0-9_-]{1,100}$/))),
  family: z.nullable(z.enum(PROVIDER_USAGE_FAMILIES)),
  label: z.literal('Provider account limits'),
  account: z.nullable(ProviderUsageAccountSchema),
  observedAt: z.nullable(TimestampSchema),
  cacheAgeMs: z.nullable(AgeSchema),
  stale: z.boolean(),
});

export const ProviderUsageReadSchema = ProviderUsageStateSchema.check(z.refine(consistent));

export type ProviderUsageRead = z.infer<typeof ProviderUsageReadSchema>;

const MeterSchema = z.object({
  label: TextSchema,
  kind: z.enum(PROVIDER_USAGE_LIMIT_KINDS),
  windowMinutes: z.optional(WindowMinutesSchema),
  percentage: z.number().check(z.gte(0)),
});

export type ProviderUsageMeter = z.infer<typeof MeterSchema>;

const MAX_METERS = 3;

const ShownLimitSchema = z.extend(LimitSchema, {
  amountLabel: z.optional(z.string()),
  resetText: z.optional(z.string()),
});

const ShownReadingSchema = z.extend(ReadingSchema, {
  valueLabel: z.string(),
});

const ShownAccountSchema = z.extend(ProviderUsageAccountSchema, {
  limits: z.array(ShownLimitSchema).check(z.maxLength(PROVIDER_USAGE_MAX_LIMITS)),
  readings: z.optional(z.array(ShownReadingSchema).check(z.maxLength(PROVIDER_USAGE_MAX_READINGS))),
});

export type ProviderUsageShownAccount = z.infer<typeof ShownAccountSchema>;

export const ProviderUsageSnapshotSchema = z
  .extend(ProviderUsageStateSchema, {
    account: z.nullable(ShownAccountSchema),
    meters: z.array(MeterSchema).check(z.maxLength(MAX_METERS)),
    primary: z.nullable(MeterSchema),
  })
  .check(z.refine(consistent));

export type ProviderUsageSnapshot = z.infer<typeof ProviderUsageSnapshotSchema>;

export const mostUsedFirst = (a: { percentage: number | null }, b: { percentage: number | null }) =>
  (b.percentage ?? -1) - (a.percentage ?? -1);

export const USAGE_LEVELS = { warn: 50, near: 75 } as const;

export const nearUsageLimit = (percent: number | null) =>
  percent !== null && percent > USAGE_LEVELS.near;

/** What the ring rule reads of a limit, as the wire and the terminal's readers both carry it. */
type RingLimit = {
  label: string;
  kind: ProviderUsageLimitKind;
  covers?: readonly string[];
  windowMinutes?: number;
  percentage: number | null;
  amount?: ProviderUsageLimitAmount;
};

type SharedLimit<L extends RingLimit> = L & { percentage: number };

const hasShare = <L extends RingLimit>(limit: L): limit is SharedLimit<L> =>
  limit.percentage !== null;

const WEEKLY_MINUTES = 7 * DAY_MINUTES;

const MODEL_FAMILIES = [
  { name: 'gemini', pattern: /(?:^|[/_\s-])(?:gemini|orchestrator)(?:$|[/_\s-]|\d)/i },
  { name: 'claude', pattern: /(?:^|[/_\s-])claude(?:$|[/_\s-]|\d)/i },
  { name: 'gpt', pattern: /(?:^|[/_\s-])(?:gpt|o[134])(?:$|[/_\s-]|\d|\.)/i },
] as const;

const GEMINI_TIERS = ['flash', 'pro'] as const;

const modelFamily = (modelId?: string) => {
  const raw = modelId?.trim();

  if (!raw) return undefined;

  const base = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
  const found = MODEL_FAMILIES.find(({ pattern }) => pattern.test(base));

  if (!found) return undefined;

  const tier =
    found.name === 'gemini'
      ? GEMINI_TIERS.find((candidate) =>
          new RegExp(`(?:^|[_\\s-])${candidate}(?:$|[_\\s-])`, 'i').test(base),
        )
      : undefined;

  return { family: found.name, tier };
};

const limitsForModel = <L extends RingLimit>(limits: readonly L[], modelId?: string) => {
  const match = modelFamily(modelId);

  if (!match) return undefined;

  const familyLimits = limits.filter(({ covers }) => covers?.includes(match.family));

  if (!familyLimits.length) return undefined;

  if (match.tier) {
    const { tier } = match;
    const tierLimits = familyLimits.filter(({ covers }) => covers?.includes(tier));

    if (tierLimits.length) return tierLimits;
  }

  return familyLimits;
};

const isWeeklyLimit = ({ label, windowMinutes }: Pick<RingLimit, 'label' | 'windowMinutes'>) =>
  windowMinutes === WEEKLY_MINUTES || /\bweekly\b/i.test(label);

const eligible = <L extends RingLimit>(limits: readonly L[]) =>
  limits.filter(hasShare).filter(({ kind }) => kind !== 'model');

const metered = <L extends RingLimit>(limits: readonly L[], modelId?: string) => {
  const pool = eligible(limits);

  return (limitsForModel(pool, modelId) ?? pool).slice(0, MAX_METERS);
};

/**
 * The limit a usage ring follows: the fullest window a status line shows, or the matching model
 * group's weekly limit when a provider splits pools by model family (such as Antigravity). An
 * Anthropic account that reports what its extra usage has cost is billed by it, so then that's
 * the one, whatever the plan windows say.
 */
export const primaryLimit = <L extends RingLimit>(limits: readonly L[], modelId?: string) => {
  const extra = limits.find(({ kind, amount }) => kind === 'extra' && amount);

  if (extra && hasShare(extra)) return extra;

  const pool = eligible(limits);
  const scoped = limitsForModel(pool, modelId);

  if (scoped) {
    const weekly = scoped.find(isWeeklyLimit);

    if (weekly) return weekly;

    const peak = Math.max(...scoped.map(({ percentage }) => percentage));

    return scoped.find(({ percentage }) => percentage === peak);
  }

  const meters = pool.slice(0, MAX_METERS);
  const peak = Math.max(...meters.map(({ percentage }) => percentage));

  return meters.find(({ percentage }) => percentage === peak);
};

export const limitToWatch = <A, L extends RingLimit>(
  accounts: readonly A[],
  limitsOf: (account: A) => readonly L[],
) =>
  accounts.reduce<{ account: A; limit: SharedLimit<L> } | undefined>((watched, account) => {
    const limit = primaryLimit(limitsOf(account));

    return limit && limit.percentage > (watched?.limit.percentage ?? -1)
      ? { account, limit }
      : watched;
  }, undefined);

const meterOf = ({
  label,
  kind,
  windowMinutes,
  percentage,
}: SharedLimit<RingLimit>): ProviderUsageMeter => ({
  label,
  kind,
  ...(windowMinutes === undefined ? {} : { windowMinutes }),
  percentage,
});

const shownAccount = (account: ProviderUsageAccount): ProviderUsageShownAccount => {
  const { readings, ...rest } = account;

  return {
    ...rest,
    limits: account.limits.map((limit) => {
      const amountLabel = formatLimitAmount(limit.amount);
      const resetText = limitResetText(limit);

      return {
        ...limit,
        ...(amountLabel && { amountLabel }),
        ...(resetText && { resetText }),
      };
    }),
    ...(readings && {
      readings: readings.map((reading) => ({
        ...reading,
        valueLabel: formatUsageAmount(reading.value, reading.unit, reading.currency),
      })),
    }),
  };
};

export const providerUsageSnapshot = (
  read: ProviderUsageRead,
  modelId?: string,
): ProviderUsageSnapshot => {
  const limits = read.account?.status === 'success' ? read.account.limits : [];
  const primary = primaryLimit(limits, modelId);

  return {
    ...read,
    account: read.account && shownAccount(read.account),
    meters: metered(limits, modelId).map(meterOf),
    primary: primary ? meterOf(primary) : null,
  };
};

export const selectModelUsage = (
  snapshot: ProviderUsageSnapshot,
  modelId?: string,
): ProviderUsageSnapshot => {
  const limits = snapshot.account?.status === 'success' ? snapshot.account.limits : [];
  const primary = primaryLimit(limits, modelId);

  return {
    ...snapshot,
    meters: metered(limits, modelId).map(meterOf),
    primary: primary ? meterOf(primary) : null,
  };
};
