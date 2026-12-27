import { isIsoInstant } from '../wire';
import type {
  ProviderUsageBanked,
  ProviderUsageErrorReason,
  ProviderUsageLimitKind,
  ProviderUsageRead,
} from './provider-usage';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const windowLabel = (label: string) => label.replace(/ (limit|window)$/i, '');

const usageResetDate = (value: string | null) => {
  const match = /^(\d{2})-(\d{2}) (\d{1,2}):(\d{2}) ([AP]M)$/.exec(value ?? '');

  if (!match) return undefined;

  const monthIndex = Number(match[1]) - 1;
  const month = MONTHS[monthIndex];
  const maximumDay = MONTH_DAYS[monthIndex] ?? 0;
  const day = Number(match[2]);
  const hour = Number(match[3]);
  const minute = Number(match[4]);

  if (!month || day < 1 || day > maximumDay || hour < 1 || hour > 12 || minute > 59) {
    return undefined;
  }

  return `${month} ${day}, ${hour}:${match[4]} ${match[5]}`;
};

/**
 * When a limit resets, like `↻ Nov 7, 5:00 AM`. Extra usage is monthly paid credits that providers
 * give no reset for, but it renews on the 1st. Nothing when it isn't known.
 */
export const limitResetText = (
  limit: { kind: ProviderUsageLimitKind; resetLabel: string | null },
  now = new Date(),
) => {
  const date = usageResetDate(limit.resetLabel);

  if (date) return `↻ ${date}`;

  return limit.kind === 'extra' ? `↻ ${MONTHS[(now.getMonth() + 1) % 12]} 1` : undefined;
};

export const bankedLabel = ({ count, expiresLabel }: ProviderUsageBanked) => {
  const expires = usageResetDate(expiresLabel);

  return `↻ ${count} banked ${count === 1 ? 'reset' : 'resets'}${expires ? ` · expires ${expires}` : ''}`;
};

const ageText = (minutes: number) => {
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);

  if (hours < 24) return `${hours} hr ago`;

  const days = Math.floor(hours / 24);

  return days === 1 ? '1 day ago' : `${days} days ago`;
};

export const usageStaleLabel = (observedAt: string | null | undefined, now = Date.now()) => {
  const observed = observedAt && isIsoInstant(observedAt) ? Date.parse(observedAt) : Number.NaN;

  if (!Number.isFinite(observed) || !Number.isFinite(now)) {
    return 'Couldn’t refresh, showing older limits';
  }

  const minutes = Math.max(1, Math.floor((now - observed) / 60_000));

  return `Couldn’t refresh, showing limits from ${ageText(minutes)}`;
};

export const USAGE_WORDS = {
  summary: {
    ready: 'Limits',
    loading: 'Limits loading',
    error: 'Limits error',
    unavailable: 'Limits unavailable',
  },
  unread: 'Account usage is unavailable.',
  unavailable: {
    'provider-not-selected': 'No provider selected.',
    'unsupported-provider': 'Account limits are unavailable for this provider.',
    'adapter-not-configured': 'This build of Visor reads no account usage.',
    'account-not-configured': 'No account configured for this provider.',
    'no-limits-reported': 'No usage percentages reported.',
    closed: 'Usage reader restarting. Try again shortly.',
    'cli-outdated': 'The visor {cli} is older than this Visor. Rebuild it.',
  },
  unexplained: 'Account usage is unavailable for this provider.',
  cli: { at: 'at {path}', unknown: 'that reads usage' },
  loading: 'Loading usage…',
  refreshFailed: 'Couldn’t refresh usage. Visor tries again in a few minutes.',
  signIn: 'Sign in again to read this account’s usage.',
  failedFor: 'Usage unavailable for now: {reason}.',
  failed: 'Usage unavailable for this account.',
  notConfigured: 'No account configured.',
  noLimits: 'No limits reported.',
  reasons: {
    network: 'the provider couldn’t be reached',
    timeout: 'the provider took too long to answer',
    'rate-limited': 'the provider is limiting reads for now',
    'provider-error': 'the provider answered with an error',
    'needs-cli': 'install or update the provider’s CLI to see it',
  },
} as const satisfies {
  summary: Record<ProviderUsageRead['state'], string>;
  unavailable: Record<NonNullable<ProviderUsageRead['reason']>, string>;
  reasons: Record<ProviderUsageErrorReason, string>;
  [words: string]: string | Record<string, string>;
};

export const limitsLabel = (usage?: ProviderUsageRead) => {
  if (!usage || (usage.state === 'ready' && !usage.account)) return USAGE_WORDS.summary.unavailable;

  const words = USAGE_WORDS.summary[usage.state];

  return usage.state === 'ready' && usage.stale ? `${words} · stale` : words;
};

export const unavailableText = ({
  reason,
  cliPath,
}: Pick<ProviderUsageRead, 'reason' | 'cliPath'>) => {
  if (!reason) return USAGE_WORDS.unexplained;

  const { at, unknown } = USAGE_WORDS.cli;

  return USAGE_WORDS.unavailable[reason].replace('{cli}', () =>
    cliPath ? at.replace('{path}', () => cliPath) : unknown,
  );
};

export const usageProblem = ({
  signInRequired,
  errorReason,
}: {
  signInRequired?: boolean;
  errorReason?: ProviderUsageErrorReason;
}) => {
  if (signInRequired) return USAGE_WORDS.signIn;

  return errorReason
    ? USAGE_WORDS.failedFor.replace('{reason}', USAGE_WORDS.reasons[errorReason])
    : USAGE_WORDS.failed;
};

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export const formatTokens = (tokens: number) => compact.format(tokens);
