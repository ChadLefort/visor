import * as z from 'zod/mini';

export const USAGE_RANGES = ['7d', '30d', '90d'] as const;

export const UsageRangeSchema = z.enum(USAGE_RANGES);

export type UsageRange = z.infer<typeof UsageRangeSchema>;

export const DEFAULT_USAGE_RANGE: UsageRange = '30d';

export const USAGE_RANGE_DAYS = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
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

export type UsageHistory = {
  range: UsageRange;
  days: string[];
  totals: UsageSpend;
  topModel?: UsageModel;
  providers: { provider: string; label: string; spend: UsageSpend; dailyCost: number[] }[];
};

export type UsagePlace = {
  kind: 'project' | 'conversation';
  name: string;
  key?: string;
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
};
