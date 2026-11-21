import {
  type PiUsageFamily,
  PROVIDER_USAGE_UNITS,
  type ProviderUsageErrorReason,
  type ProviderUsageLimitAmount,
  type ProviderUsageReading,
} from '@visor/shared/models/provider-usage';
import { z } from 'zod';

import { formatResetDate, usageWindowLabel } from '../formatting';
import { createNotConfiguredResult, createProviderErrorResult, piUsageProvider } from '../results';
import type { ProviderResult, UsageLimit } from '../types';

const finite = z.number().refine(Number.isFinite);

// pi-usage's report, as its usage API v1 defines it. Unknown fields are left for newer versions.
const BucketSchema = z.object({
  label: z.string(),
  groupId: z.string().optional(),
  groupLabel: z.string().optional(),
  used: finite.optional(),
  remaining: finite.optional(),
  limit: finite.optional(),
  unit: z.enum(['percent', ...PROVIDER_USAGE_UNITS]),
  windowMinutes: finite.optional(),
  resetsAt: finite.optional(),
});

const MetricSchema = z.object({
  id: z.string(),
  label: z.string(),
  value: z.union([finite, z.string()]),
  unit: z.enum(['percent', ...PROVIDER_USAGE_UNITS]).optional(),
  currency: z.string().optional(),
});

const AnswerSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ready'),
    providerId: z.string(),
    report: z.object({
      providerId: z.string(),
      accountLabel: z.string().optional(),
      buckets: z.array(BucketSchema),
      metrics: z.array(MetricSchema),
    }),
  }),
  z.object({ status: z.literal('unavailable'), reason: z.string() }),
]);

type Bucket = z.infer<typeof BucketSchema>;

type Metric = z.infer<typeof MetricSchema>;

/** Why a sign-in couldn't be used: it has to be renewed, or it couldn't be refreshed just now. */
export type AuthProblem = 'sign-in' | 'transient';

/** How Pi holds a provider's credential: a sign-in that can expire, a key, or none at all. */
export type PiSignIn = 'oauth' | 'key' | null;

// One short line of a provider's text, with control and formatting characters taken out.
const line = (text: string) =>
  text
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

const round = (value: number) => Math.round(value * 10) / 10;

// A window by its length, or the provider's own name for it, after its group's when that isn't
// the account's main one, like Codex's separate limits for one model.
const limitLabel = (bucket: Bucket, mainGroup: string | undefined) => {
  const name = bucket.windowMinutes ? usageWindowLabel(bucket.windowMinutes) : bucket.label;

  return line(
    bucket.groupLabel && bucket.groupId !== mainGroup ? `${bucket.groupLabel} ${name}` : name,
  );
};

// A percentage window is its used share. An allowance in money or units is used against its
// limit, and with no limit there's no share to show.
const percentage = ({ unit, used, remaining, limit }: Bucket) => {
  if (unit === 'percent') {
    const share = used ?? (remaining === undefined ? undefined : (limit ?? 100) - remaining);

    return share === undefined ? null : round(Math.max(0, share));
  }

  const spent = used ?? (limit !== undefined && remaining !== undefined ? limit - remaining : null);

  return spent !== null && limit !== undefined && limit > 0
    ? round(Math.max(0, (spent / limit) * 100))
    : null;
};

const isUnlimited = ({ unit, used, remaining, limit }: Bucket) =>
  unit !== 'percent' && used === undefined && remaining === undefined && limit === undefined;

const toLimit = (bucket: Bucket, mainGroup: string | undefined): UsageLimit => {
  const { unit, used, remaining, limit, resetsAt } = bucket;

  return {
    label: limitLabel(bucket, mainGroup) || 'Limit',
    percentage: percentage(bucket),
    resetAt: resetsAt === undefined ? null : formatResetDate(resetsAt),
    ...(resetsAt === undefined ? {} : { resetTime: resetsAt }),
    ...(unit === 'percent' ? {} : { amount: { used, remaining, limit, unit } }),
  };
};

const toReading = ({ label, value, unit, currency }: Metric): ProviderUsageReading[] => {
  const name = line(label);
  const shown = typeof value === 'string' ? line(value) : value;

  // A percentage reading isn't a limit, so it's left out rather than passed off as one.
  if (!name || shown === '' || unit === 'percent') return [];

  return [
    {
      label: name,
      value: shown,
      ...(unit ? { unit } : {}),
      ...(currency && /^[A-Z]{3}$/.test(currency) ? { currency } : {}),
    },
  ];
};

// Codex's banked rate limit resets, in the form the TUI and JSON mode already read.
const bankedDetail = (metrics: Metric[]) => {
  const count = metrics.find((metric) => metric.id === 'reset-credits')?.value;

  return typeof count === 'number' && Number.isInteger(count) && count > 0
    ? { detail: `Banked: ${count}` }
    : {};
};

// The providers pi-usage reads only through their account sign-in, never an API key.
const OAUTH_ONLY: ReadonlySet<string> = new Set([
  'openai-codex',
  'openai',
  'github-copilot',
  'xai',
]);

const UNAVAILABLE: Record<string, string> = {
  'selection-required': 'Pick its billing account in Pi first.',
  timeout: 'The provider took too long to answer.',
};

// Failures a later read may get past, by why they happened.
const REASONS: Record<string, ProviderUsageErrorReason> = {
  timeout: 'timeout',
  'query-failed': 'provider-error',
  'no-service': 'provider-error',
  'protocol-error': 'provider-error',
};

/**
 * One provider's account from pi-usage's answer. A provider pi-usage can't read, or one with no
 * credential in Pi, has none. A sign-in pi-usage can't use any more has to be signed in again.
 */
export const toProviderResult = (
  family: PiUsageFamily,
  answer: unknown,
  signIn: PiSignIn,
  problem?: AuthProblem,
): ProviderResult | null => {
  const provider = piUsageProvider(family);
  const parsed = AnswerSchema.safeParse(answer);

  if (!parsed.success) return createProviderErrorResult(provider, 'Usage unavailable');

  const { data } = parsed;

  if (data.status === 'ready') {
    if (data.providerId !== family || data.report.providerId !== family)
      return createProviderErrorResult(provider, 'Usage unavailable');

    const { buckets, metrics, accountLabel } = data.report;
    const mainGroup = buckets[0]?.groupId;
    // An allowance with no amounts at all has no limit, like Copilot's unlimited plans.
    const limited = buckets.filter((bucket) => !isUnlimited(bucket));

    const readings = [
      ...buckets
        .filter(isUnlimited)
        .map(({ label }) => ({ label: line(label), value: 'Unlimited' })),
      ...metrics.filter((metric) => metric.id !== 'reset-credits').flatMap(toReading),
    ];

    const accountName = accountLabel === undefined ? '' : line(accountLabel);

    return {
      ...createNotConfiguredResult(provider),
      status: 'success',
      limits: limited.map((bucket) => toLimit(bucket, mainGroup)),
      ...(readings.length ? { readings } : {}),
      ...(accountName ? { accountName } : {}),
      ...bankedDetail(metrics),
    };
  }

  // An API key on a provider whose usage only its account sign-in can read has none to show.
  const keyOnly = signIn === 'key' && OAUTH_ONLY.has(family);

  if (data.reason === 'unsupported' || (data.reason === 'auth-unavailable' && (!signIn || keyOnly)))
    return null;

  // Only a sign-in Pi's provider turned down has to be renewed; one Pi couldn't refresh just now
  // keeps its last reading.
  if (data.reason === 'auth-unavailable' && signIn === 'oauth' && problem === 'sign-in')
    return { ...createProviderErrorResult(provider, 'Sign in again'), signInRequired: true };

  const reason =
    data.reason === 'auth-unavailable' && problem === 'transient'
      ? 'network'
      : REASONS[data.reason];

  return {
    ...createProviderErrorResult(provider, UNAVAILABLE[data.reason] ?? 'Usage unavailable'),
    ...(reason ? { errorReason: reason } : {}),
  };
};

const amountOf = (metrics: Metric[], id: string) => {
  const value = Number(metrics.find((metric) => metric.id === id)?.value);

  return Number.isFinite(value) ? value : undefined;
};

/**
 * Claude extra usage from pi-usage's Anthropic report: spend this month against the monthly limit,
 * in the account's currency. Null when the account has it off or pi-usage couldn't read it.
 */
export const toExtraUsage = (answer: unknown): ProviderUsageLimitAmount | null => {
  const parsed = AnswerSchema.safeParse(answer);

  if (!parsed.success || parsed.data.status !== 'ready') return null;

  const { metrics } = parsed.data.report;
  const used = amountOf(metrics, 'extra-usage-used');
  const limit = amountOf(metrics, 'extra-usage-limit');
  const remaining = amountOf(metrics, 'extra-usage-remaining');
  const currency = metrics.find((metric) => metric.id === 'extra-usage-used')?.currency;

  if (used === undefined && limit === undefined) return null;

  return {
    ...(used === undefined ? {} : { used }),
    ...(remaining === undefined ? {} : { remaining }),
    ...(limit === undefined ? {} : { limit }),
    unit: 'currency',
    ...(currency && /^[A-Z]{3}$/.test(currency) ? { currency } : {}),
  };
};
