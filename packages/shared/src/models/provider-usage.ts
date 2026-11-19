import * as z from 'zod/mini';

import { isDateString } from '../wire';

export const PROVIDER_USAGE_FAMILIES = [
  'anthropic',
  'claude-code',
  'codex',
  'github-copilot',
] as const;

export type ProviderUsageFamily = (typeof PROVIDER_USAGE_FAMILIES)[number];

/** A provider that reads each family's limits, for asking about every family. */
export const USAGE_FAMILY_PROVIDERS: Record<ProviderUsageFamily, string> = {
  anthropic: 'anthropic',
  'claude-code': 'claude-code',
  codex: 'openai',
  'github-copilot': 'github-copilot',
};

export const providerUsageFamily = (provider: string): ProviderUsageFamily | null => {
  switch (provider) {
    case 'anthropic':
      return 'anthropic';
    // The Claude Code subscription, read through Claude Code's own login, apart from Pi's.
    case 'claude-code':
      return 'claude-code';
    case 'openai':
    case 'openai-codex':
      return 'codex';
    case 'github-copilot':
      return 'github-copilot';
    default:
      return null;
  }
};

/** A limit window's kind, by its label: hours, days and weeks, paid credits, or anything else. */
export const usageWindowKind = (label: string) => {
  if (/hour|minute/i.test(label)) return 'clock';

  if (/week|day|month/i.test(label)) return 'calendar';

  return /extra|credit|usage/i.test(label) ? 'credits' : 'gauge';
};

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** When a limit resets, as visor prints it, such as `03-14 9:30 PM`. */
export const PROVIDER_USAGE_RESET_LABEL = /^\d{2}-\d{2} \d{1,2}:\d{2} [AP]M$/;

// The one name visor gives each family's account.
export const PROVIDER_USAGE_LABELS = {
  anthropic: 'Anthropic',
  'claude-code': 'Claude Code',
  codex: 'Codex',
  'github-copilot': 'GitHub Copilot',
} as const satisfies Record<ProviderUsageFamily, string>;

const LIMIT_LABEL =
  /^(?:[0-9]{1,3}-hour|5-min|24-hour|30-day|Session|Weekly|Daily|Monthly|Rolling) limit$/;

const OTHER_LIMIT_LABEL =
  /^(?:Limit(?: [1-9][0-9]?)?|Auto|API|Extra usage|Organization included AI credits)$/;

// A model's own window: a Claude subscription counts Fable's use apart from its weekly limit.
const MODEL_LIMIT_LABEL = /^Fable Weekly limit$/;

/** The limit names an account may report; visor replaces any other with `Limit <n>`. */
export const isProviderUsageLimitLabel = (label: string) =>
  LIMIT_LABEL.test(label) || OTHER_LIMIT_LABEL.test(label) || MODEL_LIMIT_LABEL.test(label);

/** The most limits one account reports. */
export const PROVIDER_USAGE_MAX_LIMITS = 32;

/** Where visor found an account's login. */
export const PROVIDER_USAGE_CREDENTIAL_SOURCES = [
  'pi-oauth',
  'codex-cli',
  'claude-code',
  'gh-cli',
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

const LimitSchema = z.object({
  label: z.string().check(z.refine(isProviderUsageLimitLabel)),
  percentage: z.nullable(z.number().check(z.gte(0))),
  percentageMeaning: z.literal('used'),
  resetLabel: z.nullable(z.string().check(z.regex(PROVIDER_USAGE_RESET_LABEL))),
  resetAt: z.null(),
});

export const ProviderUsageAccountSchema = z.object({
  label: z.enum(Object.values(PROVIDER_USAGE_LABELS)),
  credentialSource: z.enum(PROVIDER_USAGE_CREDENTIAL_SOURCES),
  status: z.enum(['success', 'error', 'not-configured']),
  errorCode: z.optional(z.enum(['USAGE_UNAVAILABLE', 'SIGN_IN_REQUIRED'])),
  observedAt: TimestampSchema,
  cacheAgeMs: AgeSchema,
  stale: z.boolean(),
  limits: z.array(LimitSchema).check(z.maxLength(PROVIDER_USAGE_MAX_LIMITS)),
  /** Rate limit resets banked for later, with when the next one to lapse expires. */
  banked: z.optional(ProviderUsageBankedSchema),
});

export type ProviderUsageAccount = z.infer<typeof ProviderUsageAccountSchema>;

/** What Visor asks visor's usage JSON mode for: one family's account, and nothing that could carry a credential. */
export const ProviderUsageRequestSchema = z.strictObject({
  protocolVersion: z.literal(2),
  family: z.enum(PROVIDER_USAGE_FAMILIES),
});

export type ProviderUsageRequest = z.infer<typeof ProviderUsageRequestSchema>;

type UsageShape = {
  state: string;
  providerId: string | null;
  family: ProviderUsageFamily | null;
  account: ProviderUsageAccount | null;
};

// The family follows from the provider, and the account is that family's.
const consistent = ({ state, providerId, family, account }: UsageShape) => {
  const expected = providerId === null ? null : providerUsageFamily(providerId);

  if (family !== expected) return false;

  if (providerId === null) return !account && state === 'unavailable';

  if (expected === null) return !account && state === 'unavailable';

  return !account || account.label === PROVIDER_USAGE_LABELS[expected];
};

export const ProviderUsageSnapshotSchema = z
  .object({
    state: z.enum(['unavailable', 'loading', 'ready', 'error']),
    reason: z.optional(
      z.enum([
        'provider-not-selected',
        'unsupported-provider',
        'adapter-not-configured',
        'account-not-configured',
        'no-limits-reported',
        'closed',
      ]),
    ),
    providerId: z.nullable(z.string().check(z.regex(/^[a-zA-Z0-9_-]{1,100}$/))),
    family: z.nullable(z.enum(PROVIDER_USAGE_FAMILIES)),
    label: z.literal('Provider account limits'),
    account: z.nullable(ProviderUsageAccountSchema),
    observedAt: z.nullable(TimestampSchema),
    cacheAgeMs: z.nullable(AgeSchema),
    stale: z.boolean(),
  })
  .check(z.refine(consistent));

export type ProviderUsageSnapshot = z.infer<typeof ProviderUsageSnapshotSchema>;
