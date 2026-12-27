import * as z from 'zod/mini';

import { TimeZoneSchema } from '../crons/crons';

export const USAGE_RANGES = ['7d', '30d'] as const;

export const UsageRangeSchema = z.enum(USAGE_RANGES);

export type UsageRange = z.infer<typeof UsageRangeSchema>;

export const DEFAULT_USAGE_RANGE: UsageRange = '30d';

export const USAGE_RANGE_DAYS = {
  '7d': 7,
  '30d': 30,
} as const satisfies Record<UsageRange, number>;

export const UsageHistoryQuerySchema = z.strictObject({
  range: z.optional(UsageRangeSchema),
});

export const UsageProviderParamSchema = z.strictObject({
  provider: z.string().check(z.regex(/^[a-zA-Z0-9_-]{1,100}$/)),
});

type UsageTokens = { input: number; output: number; cacheRead: number; cacheWrite: number };

export type UsageSpend = {
  cost: number;
  outsideCost: number;
  previousCost: number;
  tokens: UsageTokens;
  cacheHitPercent?: number;
  conversations: number;
};

export type UsageModel = {
  provider: string;
  modelId: string;
  name: string;
  cost: number;
  tokens: UsageTokens;
  cacheHitPercent?: number;
  conversations: number;
  share: number;
  dailyCost: number[];
};

export type UsageSeries = {
  provider: string;
  name: string;
  outside: boolean;
  dailyCost: number[];
};

export type UsageHistory = {
  range: UsageRange;
  days: string[];
  totals: UsageSpend;
  topModel?: UsageModel;
  providers: { provider: string; label: string; spend: UsageSpend; dailyCost: number[] }[];
  series: UsageSeries[];
  note?: string;
};

export type UsagePlace = {
  kind: 'project' | 'conversation';
  name: string;
  key?: string;
  instance?: string;
  cost: number;
};

export type UsageProviderHistory = {
  provider: string;
  label: string;
  range: UsageRange;
  days: string[];
  totals: UsageSpend;
  busiest?: { day: string; cost: number };
  models: UsageModel[];
  dailyTokens: Record<keyof UsageTokens, number[]>;
  places: UsagePlace[];
  note?: string;
};

const LinkedUsageRowSchema = z.object({
  chatKey: z.string(),
  title: z.string(),
  project: z.nullable(z.string()),
  day: z.iso.date(),
  provider: z.string(),
  model: z.string(),
  cost: z.number(),
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
});

export const LinkedUsageRequestSchema = z.strictObject({
  range: UsageRangeSchema,
  timeZone: TimeZoneSchema,
});

export type LinkedUsageRequest = z.infer<typeof LinkedUsageRequestSchema>;

export const LinkedUsageSchema = z.object({
  own: z.array(LinkedUsageRowSchema),
  outside: z.array(LinkedUsageRowSchema),
});

export type LinkedUsage = z.infer<typeof LinkedUsageSchema>;
