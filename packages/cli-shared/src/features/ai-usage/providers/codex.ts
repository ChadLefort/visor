import {
  type CodexLogin,
  codexLoginExpiresSoon,
  findCodexAuth,
  readCodexLogin,
  refreshCodexLogin,
} from '../auth/codex-refresh';
import { readPiAuthEntry } from '../auth/pi-agent';
import { formatResetDate, formatUsageWindowLabel } from '../formatting';
import type { UsageRequestOptions } from '../request';
import {
  createHttpErrorResult,
  createNotConfiguredResult,
  createProviderErrorResult,
  STATIC_USAGE_PROVIDERS,
} from '../results';
import type { ProviderResult, UsageLimit } from '../types';

type CodexRateWindow = {
  reset_at?: number;
  limit_window_seconds?: number;
  used_percent?: number;
};

type CodexRateLimit = {
  primary_window?: CodexRateWindow;
  secondary_window?: CodexRateWindow;
};

type CodexAdditionalRateLimit = {
  limit_name?: string;
  metered_feature?: string;
  rate_limit?: CodexRateLimit;
};

type CodexRateLimitResetCredit = {
  expires_at?: string;
  status?: string;
};

type CodexRateLimitResetCredits = {
  available_count?: number | string;
  credits?: unknown;
};

const pushWindow = (
  limits: UsageLimit[],
  prefix: string | undefined,
  window: CodexRateWindow | undefined,
  fallbackWindowSeconds?: number,
) => {
  if (!window || typeof window.used_percent !== 'number' || !Number.isFinite(window.used_percent))
    return;

  const resetAt = typeof window.reset_at === 'number' ? window.reset_at : null;
  const label = formatUsageWindowLabel(window.limit_window_seconds, fallbackWindowSeconds);
  const windowLabel = prefix ? `${prefix} ${label}` : label;

  limits.push({
    label: windowLabel,
    percentage: Math.round(window.used_percent * 10) / 10,
    resetAt: formatResetDate(resetAt),
  });
};

const addRateWindows = (
  limits: UsageLimit[],
  rateLimit: CodexRateLimit | undefined,
  prefix?: string,
) => {
  pushWindow(limits, prefix, rateLimit?.primary_window, 10800);
  pushWindow(limits, prefix, rateLimit?.secondary_window, 86400);
};

const toNonNegativeInteger = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.trunc(value));

  if (typeof value !== 'string' || value.trim().length === 0) return null;

  const parsed = Number(value);

  return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : null;
};

const isResetCreditAvailable = (credit: CodexRateLimitResetCredit) => {
  if (!credit.status) return true;

  return credit.status === 'available' || credit.status === 'granted';
};

const formatResetCreditExpiration = (credits: CodexRateLimitResetCredit[]) => {
  const expirations = credits
    .filter(isResetCreditAvailable)
    .map((credit) => credit.expires_at)
    .filter(
      (expiresAt): expiresAt is string =>
        typeof expiresAt === 'string' && expiresAt.trim().length > 0,
    )
    .map((expiresAt) => ({
      raw: expiresAt,
      formatted: formatResetDate(expiresAt),
      time: new Date(expiresAt).getTime(),
    }))
    .filter((expiration) => expiration.formatted && !Number.isNaN(expiration.time))
    .sort((left, right) => left.time - right.time);

  return expirations[0]?.formatted ?? null;
};

const buildResetCreditsDetail = (
  resetCredits: CodexRateLimitResetCredits | undefined,
): string | null => {
  const availableCount = toNonNegativeInteger(resetCredits?.available_count);

  if (availableCount === null || availableCount <= 0) return null;

  const credits = Array.isArray(resetCredits?.credits)
    ? resetCredits.credits.filter(
        (credit): credit is CodexRateLimitResetCredit =>
          Boolean(credit) && typeof credit === 'object',
      )
    : [];

  const expiresAt = formatResetCreditExpiration(credits);

  return `Banked: ${availableCount}${expiresAt ? ` (expires ${expiresAt})` : ''}`;
};

const buildCodexLimits = (data: Record<string, unknown>) => {
  const limits: UsageLimit[] = [];
  const rateLimit = data.rate_limit as CodexRateLimit | undefined;

  addRateWindows(limits, rateLimit);

  const additional = data.additional_rate_limits;

  if (Array.isArray(additional)) {
    for (const entry of additional) {
      if (!entry || typeof entry !== 'object') continue;

      const row = entry as CodexAdditionalRateLimit;

      const prefix =
        typeof row.limit_name === 'string' && row.limit_name.trim().length > 0
          ? row.limit_name.trim()
          : typeof row.metered_feature === 'string' && row.metered_feature.trim().length > 0
            ? row.metered_feature.trim()
            : 'Additional';

      addRateWindows(limits, row.rate_limit, prefix);
    }
  }

  return limits;
};

const parseCodexUsage = (data: Record<string, unknown>): ProviderResult => {
  const limits = buildCodexLimits(data);

  const resetCreditsDetail = buildResetCreditsDetail(
    data.rate_limit_reset_credits as CodexRateLimitResetCredits | undefined,
  );

  const detail =
    resetCreditsDetail ??
    (limits.length === 0
      ? typeof data.plan_type === 'string'
        ? data.plan_type
        : 'Unknown'
      : undefined);

  return {
    ...STATIC_USAGE_PROVIDERS.codex,
    status: 'success',
    ...(detail ? { detail } : {}),
    limits,
  };
};

const fetchCodexRateLimitResetCredits = async (
  headers: Record<string, string>,
  options: UsageRequestOptions,
): Promise<CodexRateLimitResetCredits | undefined> => {
  const response = await (options.fetch ?? fetch)(
    'https://chatgpt.com/backend-api/wham/rate-limit-reset-credits',
    {
      headers,
    },
  );

  if (!response.ok) return undefined;

  return (await response.json()) as CodexRateLimitResetCredits;
};

// The usage API turning a token away, which a Codex CLI login answers by refreshing.
type CodexUsage = ProviderResult | 'unauthorized';

const requestCodexUsage = async (
  token: string,
  accountId: string,
  options: UsageRequestOptions,
): Promise<CodexUsage> => {
  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    };

    if (accountId) headers['ChatGPT-Account-Id'] = accountId;

    const response = await (options.fetch ?? fetch)('https://chatgpt.com/backend-api/wham/usage', {
      headers,
    });

    if (response.status === 401) return 'unauthorized';

    if (!response.ok) return createHttpErrorResult(STATIC_USAGE_PROVIDERS.codex, response);

    const data = (await response.json()) as Record<string, unknown>;

    const summaryAvailableCount = toNonNegativeInteger(
      (data.rate_limit_reset_credits as CodexRateLimitResetCredits | undefined)?.available_count,
    );

    if (
      !data.rate_limit_reset_credits ||
      (summaryAvailableCount !== null && summaryAvailableCount > 0)
    ) {
      try {
        const resetCredits = await fetchCodexRateLimitResetCredits(headers, options);

        if (resetCredits) data.rate_limit_reset_credits = resetCredits;
      } catch {
        // Banked reset metadata is additive; keep usage visible if this endpoint fails.
      }
    }

    return parseCodexUsage(data);
  } catch (error) {
    return createProviderErrorResult(
      STATIC_USAGE_PROVIDERS.codex,
      error instanceof Error ? error.message : 'Unknown error',
    );
  }
};

const CODEX = STATIC_USAGE_PROVIDERS.codex;

const answered = (usage: CodexUsage) =>
  usage === 'unauthorized' ? createProviderErrorResult(CODEX, 'HTTP 401: Unauthorized') : usage;

export const fetchCodexUsage = async (
  token: string,
  accountId: string,
  options: UsageRequestOptions = {},
): Promise<ProviderResult> => answered(await requestCodexUsage(token, accountId, options));

// Pi keeps its ChatGPT login under openai-codex; older logins sit under openai.
const PI_CODEX_LOGINS = ['openai-codex', 'openai'];

const signInRequired = (): ProviderResult => ({
  ...createProviderErrorResult(CODEX, 'Codex sign-in expired. Run codex login to sign in again.'),
  signInRequired: true,
});

// Refreshes the Codex CLI login before it expires or after the usage API turns it away, as Codex does.
const fetchCodexCliUsage = async (
  authPath: string,
  login: CodexLogin,
  options: UsageRequestOptions,
): Promise<ProviderResult> => {
  let current = login;
  const refreshFirst = codexLoginExpiresSoon(login.accessToken);

  if (refreshFirst) {
    const refreshed = await refreshCodexLogin(
      authPath,
      login.accessToken,
      'proactive_expiry',
      options,
    );

    if (refreshed === 'sign-in-required') return signInRequired();

    if (refreshed) current = refreshed;
  }

  const usage = await requestCodexUsage(current.accessToken, current.accountId, options);

  if (refreshFirst || usage !== 'unauthorized') return answered(usage);

  const refreshed = await refreshCodexLogin(
    authPath,
    current.accessToken,
    'unauthorized_recovery',
    options,
  );

  if (refreshed === 'sign-in-required') return signInRequired();

  return refreshed
    ? fetchCodexUsage(refreshed.accessToken, refreshed.accountId, options)
    : answered(usage);
};

// Without a Pi login, the Codex CLI's.
const fetchFallbackCodexUsage = async (options: UsageRequestOptions): Promise<ProviderResult> => {
  const codexAuth = findCodexAuth();
  const codexToken = codexAuth ? readCodexLogin(codexAuth) : null;

  if (!codexAuth || !codexToken) return createNotConfiguredResult(CODEX);

  options.onSource?.('codex-cli');

  return fetchCodexCliUsage(codexAuth, codexToken, options);
};

const readPiCodexLogin = () => {
  for (const id of PI_CODEX_LOGINS) {
    const auth = readPiAuthEntry(id);

    if (auth?.type === 'oauth' && auth.access) return { ...auth, access: auth.access };
  }

  return null;
};

export const fetchConfiguredCodexUsage = async (
  options: UsageRequestOptions = {},
): Promise<ProviderResult> => {
  const auth = readPiCodexLogin();

  if (!auth) return fetchFallbackCodexUsage(options);

  options.onSource?.('pi-oauth');

  if (auth.scopes?.includes('chatgpt.tokens.use.direct')) {
    // Direct Pi tokens cannot query usage; use the Codex CLI login instead.
    const authPath = findCodexAuth();
    const codexToken = authPath ? readCodexLogin(authPath) : null;

    if (authPath && codexToken) {
      options.onSource?.('codex-cli');

      return fetchCodexCliUsage(authPath, codexToken, options);
    }

    return createProviderErrorResult(
      CODEX,
      'Usage unavailable: Pi OpenAI direct OAuth does not support the ChatGPT usage API. View usage: https://chatgpt.com/#settings/Usage',
    );
  }

  return fetchCodexUsage(auth.access, auth.accountId ?? '', options);
};
