import { isRecord } from '@visor/shared/json-shape';
import {
  isUsageCurrency,
  type ProviderUsageLimitAmount,
  type ProviderUsageLimitKind,
  usageShare,
} from '@visor/shared/models/provider-usage';

import { accountNameOf, claudeCodeAccountName } from '../auth/account-name';
import {
  getClaudeKeychainToken,
  readClaudeCodeFileToken,
  refreshClaudeKeychainToken,
} from '../auth/anthropic';
import {
  type AnthropicUsageSlot,
  formatCacheAge,
  isAnthropicUsageFresh,
  readAnthropicUsageCache,
  recordAnthropicRateLimit,
  recordAnthropicSuccess,
} from '../auth/anthropic-cache';
import { claudeCodeLoginExpiresSoon, refreshClaudeCodeLogin } from '../auth/claude-code-refresh';
import { formatResetDate } from '../formatting';
import { usageHost } from '../pi-usage/host';
import type { UsageRequestOptions } from '../request';
import {
  type AiUsageProvider,
  createNotConfiguredResult,
  createProviderErrorResult,
  STATIC_USAGE_PROVIDERS,
} from '../results';
import type { KeychainCredentials, ProviderResult, UsageLimit } from '../types';

// Anthropic's buckets in the order they're listed, with what each is called and how long it runs.
const BUCKETS: { key: string; label: string; windowMinutes?: number }[] = [
  { key: 'five_minute', label: '5-min limit', windowMinutes: 5 },
  { key: 'session', label: 'Session limit' },
  { key: 'five_hour', label: '5-hour limit', windowMinutes: 300 },
  { key: 'twenty_four_hour', label: '24-hour limit', windowMinutes: 1440 },
  { key: 'seven_day', label: 'Weekly limit', windowMinutes: 10_080 },
  { key: 'thirty_day', label: '30-day limit', windowMinutes: 43_200 },
  { key: 'monthly', label: 'Monthly limit', windowMinutes: 43_200 },
  { key: 'rolling', label: 'Rolling limit' },
  { key: 'extra_usage', label: 'Extra usage' },
];

const WEEKLY = BUCKETS.findIndex(({ key }) => key === 'seven_day');

type AnthropicBucket = {
  key: string;
  label: string;
  kind: ProviderUsageLimitKind;
  model?: string;
  windowMinutes?: number;
  order: number;
  pct: number | null;
  resetsAt: string | null;
  amount?: ProviderUsageLimitAmount;
};

const amountOf = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

/**
 * Extra usage's spend this month against its monthly limit, in the account's currency. Anthropic
 * counts both in the currency's minor units, so they're scaled by its decimal places.
 */
const extraUsageAmount = (
  bucket: Record<string, unknown>,
): ProviderUsageLimitAmount | undefined => {
  const { currency, decimal_places: places } = bucket;

  if (!isUsageCurrency(currency) || typeof places !== 'number' || !/^[0-6]$/.test(String(places)))
    return undefined;

  const scale = 10 ** places;
  const used = amountOf(bucket.used_credits);
  const limit = amountOf(bucket.monthly_limit);

  if (used === undefined && limit === undefined) return undefined;

  return {
    ...(used === undefined ? {} : { used: used / scale }),
    ...(used !== undefined && limit !== undefined
      ? { remaining: Math.max(0, limit - used) / scale }
      : {}),
    ...(limit === undefined ? {} : { limit: limit / scale }),
    unit: 'currency',
    currency,
  };
};

// A share of a limit from its amounts, when Anthropic gives none of its own.
const amountShare = (amount?: ProviderUsageLimitAmount) =>
  amount?.used !== undefined && amount.limit !== undefined && amount.limit > 0
    ? (amount.used / amount.limit) * 100
    : null;

const createAnthropicError = (errorMessage: string) =>
  createProviderErrorResult(STATIC_USAGE_PROVIDERS.anthropic, errorMessage);

const getAnthropicApiError = (data: Record<string, unknown>) => {
  if (!data.error) return null;

  const errorObject = data.error as Record<string, unknown>;

  if (typeof errorObject.message === 'string') return errorObject.message;

  if (typeof data.error === 'string') return data.error;

  return 'Unknown error';
};

// Only the date Anthropic gives: extra usage often has none, and a guessed one would read as fact.
const getBucketResetAt = (bucket: Record<string, unknown>): string | null =>
  typeof bucket.resets_at === 'string' ? bucket.resets_at : null;

const utilizationOf = (bucket: Record<string, unknown>) =>
  typeof bucket.utilization === 'number' && Number.isFinite(bucket.utilization)
    ? bucket.utilization
    : null;

/**
 * The plan's windows, and extra usage while it's switched on. Its spend comes along when it's
 * asked for, and gives its share when Anthropic leaves that out.
 */
const extractAnthropicBuckets = (data: Record<string, unknown>, spend: boolean) => {
  const buckets: AnthropicBucket[] = [];

  for (const [order, { key, label, windowMinutes }] of BUCKETS.entries()) {
    const bucket = data[key];

    if (!isRecord(bucket)) continue;

    const extra = key === 'extra_usage';

    // Extra usage is monthly paid credits, reported even while it is switched off.
    if (extra && bucket.is_enabled !== true) continue;

    const amount = extra && spend ? extraUsageAmount(bucket) : undefined;
    const pct = utilizationOf(bucket) ?? amountShare(amount);

    if (pct === null && !amount) continue;

    buckets.push({
      key,
      label,
      kind: extra ? 'extra' : 'window',
      ...(windowMinutes ? { windowMinutes } : {}),
      order,
      pct,
      resetsAt: getBucketResetAt(bucket),
      ...(amount ? { amount } : {}),
    });
  }

  return buckets;
};

const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9 .-]{0,30}$/;

// The model a scoped limit counts alone, such as Fable, and not a limit scoped to a surface.
const scopedModel = (scope: unknown) => {
  if (!isRecord(scope) || !isRecord(scope.model) || (scope.surface ?? null) !== null) return null;

  const name = scope.model.display_name;

  return typeof name === 'string' && MODEL_NAME.test(name.trim()) ? name.trim() : null;
};

/**
 * A model's own weekly window, such as Fable's, from the newer `limits` list, named after the
 * model and listed right after the account's weekly window. Absent when the account has none.
 */
const extractScopedBuckets = (data: Record<string, unknown>) =>
  (Array.isArray(data.limits) ? data.limits : []).flatMap((entry): AnthropicBucket[] => {
    if (!isRecord(entry) || entry.kind !== 'weekly_scoped') return [];

    const model = scopedModel(entry.scope);

    if (!model || typeof entry.percent !== 'number' || !Number.isFinite(entry.percent)) return [];

    return [
      {
        key: `seven_day ${model}`,
        label: `${model} Weekly limit`,
        kind: 'model',
        model,
        windowMinutes: 10_080,
        order: WEEKLY + 0.5,
        pct: entry.percent,
        resetsAt: getBucketResetAt(entry),
      },
    ];
  });

const sortAnthropicBuckets = (buckets: AnthropicBucket[]) =>
  buckets.toSorted((left, right) => left.order - right.order || left.key.localeCompare(right.key));

const failedAnthropicResponse = (response: Response): ProviderResult => {
  if (response.status === 429) {
    const retryAfter = Number(response.headers.get('retry-after'));
    const retryAfterSeconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 0;

    const retryHint = retryAfterSeconds
      ? ` Retry after ${retryAfterSeconds}s.`
      : ' Wait a minute before refreshing.';

    return {
      ...createAnthropicError(`Rate limited (HTTP 429).${retryHint}`),
      retryAfterSeconds,
      errorReason: 'rate-limited',
    };
  }

  if (response.status === 401) return createAnthropicError('OAuth token expired or invalid');

  if (response.status === 403) return createAnthropicError('Token is missing required usage scope');

  return {
    ...createAnthropicError(`HTTP ${response.status}: ${response.statusText}`),
    ...(response.status >= 500 ? { errorReason: 'provider-error' as const } : {}),
  };
};

const ANTHROPIC_OAUTH = 'https://api.anthropic.com/api/oauth';

const anthropicGet = (token: string, path: string, options: UsageRequestOptions) =>
  (options.fetch ?? fetch)(`${ANTHROPIC_OAUTH}/${path}`, {
    redirect: 'error',
    headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' },
  });

/** An account's windows, with what its extra usage has cost when `spend` asks for it. */
export const fetchAnthropicUsage = async (
  token: string,
  options: UsageRequestOptions = {},
  spend = false,
): Promise<ProviderResult> => {
  try {
    const response = await anthropicGet(token, 'usage', options);

    if (!response.ok) return failedAnthropicResponse(response);

    const data = (await response.json()) as Record<string, unknown>;
    const apiError = getAnthropicApiError(data);

    if (apiError) {
      return createAnthropicError(apiError);
    }

    const buckets = [...extractAnthropicBuckets(data, spend), ...extractScopedBuckets(data)];

    if (buckets.length === 0) {
      return {
        ...STATIC_USAGE_PROVIDERS.anthropic,
        status: 'success',
        detail: 'Active',
        limits: [],
      };
    }

    const limits: UsageLimit[] = sortAnthropicBuckets(buckets).map((bucket) => ({
      label: bucket.label,
      kind: bucket.kind,
      ...(bucket.model ? { model: bucket.model } : {}),
      ...(bucket.windowMinutes ? { windowMinutes: bucket.windowMinutes } : {}),
      percentage: bucket.pct === null ? null : usageShare(bucket.pct),
      resetAt: formatResetDate(bucket.resetsAt),
      ...(bucket.amount ? { amount: bucket.amount } : {}),
    }));

    return { ...STATIC_USAGE_PROVIDERS.anthropic, status: 'success', limits };
  } catch (error) {
    // Nothing came back: the provider wasn't reached, or didn't answer in time.
    const timedOut = error instanceof Error && /timeout|abort/i.test(error.name);

    return {
      ...createAnthropicError(error instanceof Error ? error.message : 'Unknown error'),
      errorReason: timedOut ? 'timeout' : 'network',
    };
  }
};

const INVALID_OAUTH_TOKEN_ERROR = 'OAuth token expired or invalid';

type AuthenticatedUsage = {
  token: string;
  result: ProviderResult;
};

const isExpired = (credentials: { expiresAt: number }) => Date.now() >= credentials.expiresAt;

// Which Anthropic account a sign-in is, by its email or else its organization, as Claude Code's
// profile endpoint gives them. Nothing when it can't say.
const anthropicAccountName = async (token: string, options: UsageRequestOptions = {}) => {
  try {
    const response = await anthropicGet(token, 'profile', options);

    if (!response.ok) return undefined;

    return accountNameOf(await response.json());
  } catch {
    // A profile that can't be read leaves the account named by its provider alone.
    return undefined;
  }
};

const piSignInRequired = (): ProviderResult => ({
  ...createProviderErrorResult(
    STATIC_USAGE_PROVIDERS.anthropic,
    'Anthropic sign-in expired. Sign in to Anthropic again in Visor or Pi.',
  ),
  signInRequired: true,
});

// Pi's Anthropic sign-in, which Pi refreshes and saves itself when it's about to expire. It's the
// work account, billed by its extra usage, so that comes with what it has cost.
const fetchPiUsage = async (options: UsageRequestOptions = {}): Promise<ProviderResult | null> => {
  const host = await (options.host ?? usageHost)();
  const pi = await host.anthropicToken();

  if (pi === 'sign-in-required') return piSignInRequired();

  if (pi === 'unreachable')
    return {
      ...createProviderErrorResult(
        STATIC_USAGE_PROVIDERS.anthropic,
        "Pi couldn't refresh the sign-in.",
      ),
      errorReason: 'network',
    };

  if (!pi) return null;

  options.onSource?.('pi-oauth');

  const [result, accountName] = await Promise.all([
    fetchAnthropicUsage(pi.token, options, true),
    anthropicAccountName(pi.token, options),
  ]);

  // Pi had just refreshed the token, so a refusal means the sign-in itself is gone.
  if (result.errorMessage === INVALID_OAUTH_TOKEN_ERROR) return piSignInRequired();

  return accountName ? { ...result, accountName } : result;
};

const fetchClaudeKeychainUsage = async (): Promise<AuthenticatedUsage | null> => {
  let credentials: KeychainCredentials | null = await getClaudeKeychainToken();

  if (!credentials) return null;

  let attemptedRefresh = false;

  if (isExpired(credentials) && credentials.refreshToken) {
    attemptedRefresh = true;
    credentials = (await refreshClaudeKeychainToken()) ?? credentials;
  }

  let result = await fetchAnthropicUsage(credentials.accessToken);

  if (
    result.errorMessage === INVALID_OAUTH_TOKEN_ERROR &&
    !attemptedRefresh &&
    credentials.refreshToken
  ) {
    const refreshed = await refreshClaudeKeychainToken();

    if (refreshed) {
      credentials = refreshed;
      result = await fetchAnthropicUsage(credentials.accessToken);
    }
  }

  return { token: credentials.accessToken, result };
};

const claudeCodeSignInRequired = (): ProviderResult => ({
  ...createProviderErrorResult(
    STATIC_USAGE_PROVIDERS['claude-code'],
    'Claude Code sign-in expired. Run claude and /login to sign in again.',
  ),
  signInRequired: true,
});

// Refreshes Claude Code's file login before it expires or after the usage API turns it away.
const fetchClaudeCodeFileUsage = async (
  login: KeychainCredentials,
  options: UsageRequestOptions = {},
): Promise<ProviderResult> => {
  let current = login;
  const refreshFirst = claudeCodeLoginExpiresSoon(login.expiresAt);

  if (refreshFirst) {
    const refreshed = await refreshClaudeCodeLogin(login.accessToken, options);

    if (refreshed === 'sign-in-required') return claudeCodeSignInRequired();

    if (refreshed) current = refreshed;
  }

  const result = await fetchAnthropicUsage(current.accessToken, options);

  if (refreshFirst || result.errorMessage !== INVALID_OAUTH_TOKEN_ERROR) return result;

  const refreshed = await refreshClaudeCodeLogin(current.accessToken, options);

  if (refreshed === 'sign-in-required') return claudeCodeSignInRequired();

  return refreshed ? fetchAnthropicUsage(refreshed.accessToken, options) : result;
};

type ReadOnlyOptions = UsageRequestOptions & { signal: AbortSignal };

// Claude Code's reading, named by the account Claude Code says it's signed in to.
const named = (result: ProviderResult): ProviderResult => {
  const accountName = claudeCodeAccountName();

  return accountName ? { ...result, accountName } : result;
};

/** Anthropic through Pi's own sign-in, refreshed by Pi as it would be for a chat. */
export const fetchReadOnlyAnthropicUsage = async (
  options: ReadOnlyOptions,
): Promise<ProviderResult | null> => {
  options.signal.throwIfAborted();

  return fetchPiUsage(options);
};

/**
 * Claude Code's own login: its credentials file, refreshed as Claude Code would, or on macOS the
 * Keychain entry, only read with the `security` tool the way Claude Code reads it.
 */
export const fetchReadOnlyClaudeCodeUsage = async (
  options: ReadOnlyOptions,
): Promise<ProviderResult | null> => {
  options.signal.throwIfAborted();

  const file = readClaudeCodeFileToken();

  if (file) {
    options.onSource?.('claude-code');

    return named(await fetchClaudeCodeFileUsage(file, options));
  }

  const keychain = process.platform === 'darwin' ? await getClaudeKeychainToken() : null;

  if (!keychain) return null;

  options.onSource?.('claude-code');

  return named(await fetchAnthropicUsage(keychain.accessToken, options));
};

// Claude Code signs in with a file on Linux and the Keychain on macOS; its usage is its own account.
const fetchClaudeCodeUsage = async (): Promise<ProviderResult> => {
  const claudeCode = STATIC_USAGE_PROVIDERS['claude-code'];
  const file = readClaudeCodeFileToken();

  const usage = file
    ? { result: await fetchClaudeCodeFileUsage(file) }
    : await fetchClaudeKeychainUsage();

  return usage ? named({ ...usage.result, ...claudeCode }) : createNotConfiguredResult(claudeCode);
};

const fetchPiOnlyUsage = async (options: UsageRequestOptions): Promise<ProviderResult> =>
  (await fetchPiUsage(options)) ?? createNotConfiguredResult(STATIC_USAGE_PROVIDERS.anthropic);

const formatTime = (timestamp: number) =>
  new Date(timestamp).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

const fromCache = (slot: AnthropicUsageSlot, problem: string): ProviderResult | null => {
  const { last } = readAnthropicUsageCache(slot);

  return last
    ? { ...last.result, detail: `Cached ${formatCacheAge(last.fetchedAt)} · ${problem}` }
    : null;
};

const rateLimitedUntil = (
  slot: AnthropicUsageSlot,
  provider: AiUsageProvider,
  blockedUntil: number,
) => {
  const problem = `Anthropic rate limited, retrying after ${formatTime(blockedUntil)}`;

  return (
    fromCache(slot, problem) ?? {
      ...provider,
      status: 'error' as const,
      limits: [],
      errorMessage: `${problem}.`,
    }
  );
};

const cachedUsage = async (
  slot: AnthropicUsageSlot,
  provider: AiUsageProvider,
  fetchUsage: () => Promise<ProviderResult>,
): Promise<ProviderResult> => {
  const cache = readAnthropicUsageCache(slot);

  if (cache.last && isAnthropicUsageFresh(cache)) return cache.last.result;

  if (cache.blockedUntil > Date.now()) return rateLimitedUntil(slot, provider, cache.blockedUntil);

  const result = await fetchUsage();

  if (result.status === 'success') {
    recordAnthropicSuccess(result, slot);

    return result;
  }

  if (result.retryAfterSeconds !== undefined)
    return rateLimitedUntil(
      slot,
      provider,
      recordAnthropicRateLimit(result.retryAfterSeconds, slot),
    );

  if (result.status === 'error')
    return fromCache(slot, result.errorMessage ?? 'refresh failed') ?? result;

  return result;
};

export const fetchConfiguredAnthropicUsage = (
  options: UsageRequestOptions = {},
): Promise<ProviderResult> =>
  cachedUsage('anthropic-usage', STATIC_USAGE_PROVIDERS.anthropic, () => fetchPiOnlyUsage(options));

export const fetchConfiguredClaudeCodeUsage = (): Promise<ProviderResult> =>
  cachedUsage('claude-code-usage', STATIC_USAGE_PROVIDERS['claude-code'], fetchClaudeCodeUsage);
