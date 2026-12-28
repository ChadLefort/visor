import type { CopilotCredits } from '@visor/shared/models/copilot-credits';
import { providerUsageSnapshot } from '@visor/shared/models/provider-usage';
import type {
  ProviderUsageAccount,
  ProviderUsageLimitKind,
  ProviderUsageSnapshot,
} from '@visor/shared/models/provider-usage';
import { USAGE_RANGE_DAYS, UsageRangeSchema } from '@visor/shared/models/usage-history';
import type {
  UsageHistory,
  UsageProviderHistory,
  UsageRange,
  UsageSpend,
} from '@visor/shared/models/usage-history';

const OBSERVED = '2026-10-16T12:00:00.000Z';

const account = (
  label: ProviderUsageAccount['label'],
  limits: [string, number, string | null, ProviderUsageLimitKind?][],
  banked?: ProviderUsageAccount['banked'],
): ProviderUsageAccount => ({
  label,
  credentialSource: 'pi-oauth',
  status: 'success',
  observedAt: OBSERVED,
  cacheAgeMs: 0,
  stale: false,
  limits: limits.map(([limit, percentage, resetLabel, kind = 'window']) => ({
    label: limit,
    kind,
    ...(kind === 'model' ? { model: limit.split(' ')[0] } : {}),
    percentage,
    percentageMeaning: 'used',
    resetLabel,
    resetAt: null,
  })),
  ...(banked ? { banked } : {}),
});

const snapshot = (
  providerId: string,
  family: ProviderUsageSnapshot['family'],
  usage: ProviderUsageAccount,
): ProviderUsageSnapshot =>
  providerUsageSnapshot({
    state: 'ready',
    providerId,
    family,
    label: 'Provider account limits',
    observedAt: OBSERVED,
    cacheAgeMs: 0,
    stale: false,
    account: usage,
  });

const DAY_MS = 86_400_000;

const anthropic = (() => {
  const plan = account('Anthropic', [
    ['5-hour limit', 58, '10-16 5:42 PM'],
    ['Weekly limit', 89.5, '10-19 3:25 PM'],
    ['Extra usage', 49.4, null, 'extra'],
  ]);

  return {
    ...plan,
    limits: plan.limits.map((limit) =>
      limit.label === 'Weekly limit'
        ? {
            ...limit,
            windowMinutes: 7 * 24 * 60,
            resetAt: new Date(Date.now() + 3 * DAY_MS).toISOString(),
          }
        : limit,
    ),
  };
})();

const claudeCode = account('Claude Code', [
  ['5-hour limit', 58, '10-16 5:42 PM'],
  ['Weekly limit', 89.5, '10-19 3:25 PM'],
  ['Fable Weekly limit', 63, '10-20 9:00 AM', 'model'],
  ['Extra usage', 49.4, null, 'extra'],
]);

const crowdedAccounts = (): ProviderUsageSnapshot[] => {
  const windows = (
    label: ProviderUsageAccount['label'],
    accountName: string | undefined,
    limits: [string, number, string | null, number | undefined, ProviderUsageLimitKind][],
  ): ProviderUsageAccount => ({
    ...account(label, []),
    ...(accountName ? { accountName } : {}),
    limits: limits.map(([limit, percentage, resetLabel, windowMinutes, kind]) => ({
      label: limit,
      kind,
      ...(windowMinutes ? { windowMinutes } : {}),
      percentage,
      percentageMeaning: 'used',
      resetLabel,
      resetAt: null,
      ...(kind === 'extra' ? { amount: { used: 142.08, limit: 750, unit: 'usd' as const } } : {}),
    })),
  });

  return [
    snapshot(
      'claude-code',
      'claude-code',
      windows('Claude Code', 'someone.with.a.long.name@example.com', [
        ['Weekly limit', 87, '11-27 6:59 PM', 10_080, 'window'],
        ['Fable Weekly limit', 5, '11-27 6:59 PM', 10_080, 'window'],
      ]),
    ),
    snapshot(
      'anthropic',
      'anthropic',
      windows('Anthropic', 'someone@a-company-with-a-long-name.example.com', [
        ['Extra usage', 18.9, '12-01 12:00 AM', undefined, 'extra'],
      ]),
    ),
    snapshot(
      'antigravity',
      'antigravity',
      windows('Antigravity', undefined, [
        ['Gemini Weekly limit', 0, '12-01 7:54 PM', 10_080, 'window'],
        ['Gemini 5-hour limit', 0, '11-25 12:54 AM', 300, 'window'],
        ['Claude and GPT Weekly limit', 0, '12-01 7:54 PM', 10_080, 'window'],
        ['Claude and GPT 5-hour limit', 0, '11-25 12:54 AM', 300, 'window'],
      ]),
    ),
  ];
};

const daysOf = (range: UsageRange) =>
  Array.from({ length: USAGE_RANGE_DAYS[range] }, (_, index) => {
    const day = new Date(Date.UTC(2026, 9, 16 - USAGE_RANGE_DAYS[range] + 1 + index));

    return day.toISOString().slice(0, 10);
  });

const daily = (days: readonly string[], scale: number) =>
  days.map((_, index) => Math.round(((index * 7) % 11) * scale * 100) / 100);

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

const spendOf = (cost: number, conversations: number): UsageSpend => ({
  cost,
  outsideCost: 0,
  previousCost: cost * 0.8,
  tokens: {
    input: cost * 40_000,
    output: cost * 20_000,
    cacheRead: cost * 400_000,
    cacheWrite: cost * 10_000,
  },
  cacheHitPercent: 89,
  conversations,
});

const spending = (fable: boolean) => [
  fable
    ? { provider: 'claude-code', label: 'Claude Code', scale: 2 }
    : { provider: 'anthropic', label: 'Anthropic', scale: 2 },
  { provider: 'openai-codex', label: 'Codex', scale: 0.6 },
];

const historyOf = (range: UsageRange, fable: boolean): UsageHistory => {
  const days = daysOf(range);

  const providers = spending(fable).map(({ provider, label, scale }) => {
    const dailyCost = daily(days, scale);

    return { provider, label, spend: spendOf(sum(dailyCost), 4), dailyCost };
  });

  const cost = sum(providers.map((item) => item.spend.cost));

  const series = providers.map(({ provider, label, dailyCost }) => ({
    provider,
    name: label,
    outside: false,
    dailyCost,
  }));

  return { range, days, totals: spendOf(cost, 6), providers, series };
};

const providerHistoryOf = (provider: string, range: UsageRange): UsageProviderHistory => {
  const days = daysOf(range);
  const spent = spending(provider === 'claude-code').find((item) => item.provider === provider);
  const scale = spent?.scale ?? 0;
  const opus = daily(days, scale * 0.7);
  const haiku = daily(days, scale * 0.3);
  const cost = sum(opus) + sum(haiku);

  const model = (modelId: string, name: string, dailyCost: number[]) => ({
    provider,
    modelId,
    name,
    cost: sum(dailyCost),
    tokens: spendOf(sum(dailyCost), 3).tokens,
    cacheHitPercent: 89,
    conversations: 3,
    share: cost ? Math.round((sum(dailyCost) / cost) * 1000) / 10 : 0,
    dailyCost,
  });

  return {
    provider,
    label: spent?.label ?? provider,
    range,
    days,
    totals: spendOf(cost, cost ? 4 : 0),
    ...(cost ? { busiest: { day: days.at(-2) ?? '', cost: 20 } } : {}),
    models: cost
      ? [
          model('claude-opus-5-5', 'Claude Opus 5.5', opus),
          model('claude-haiku-5-5', 'Claude Haiku 5.5', haiku),
        ]
      : [],
    dailyTokens: {
      input: daily(days, scale * 40_000),
      output: daily(days, scale * 20_000),
      cacheRead: daily(days, scale * 400_000),
      cacheWrite: daily(days, scale * 10_000),
    },
    places: cost
      ? [
          { kind: 'project', name: 'test-chambers', cost: cost * 0.6 },
          {
            kind: 'conversation',
            name: 'Fix the login redirect loop',
            key: 'TEST-428',
            cost: cost * 0.2,
          },
        ]
      : [],
  };
};

const creditsOf = (range: UsageRange): CopilotCredits => {
  const days = daysOf(range);

  return {
    days,
    models: [
      { name: 'GPT-6 Luna', daily: daily(days, 2.5) },
      { name: 'Claude Haiku 5.5', daily: daily(days, 0.8) },
    ],
    note: "52.5 credits, worth $0.53, covered by aperture's plan.",
  };
};

const rangeOf = (url: URL) =>
  UsageRangeSchema.safeParse(url.searchParams.get('range')).data ?? '30d';

export const usageBackend = ({
  held,
  banked = false,
  fable = false,
  crowded = false,
  none = false,
  codexRead,
}: {
  held?: Promise<void>;
  banked?: boolean;
  fable?: boolean;
  crowded?: boolean;
  none?: boolean;
  codexRead?: Promise<void>;
} = {}) => {
  const providers: ProviderUsageSnapshot[] = crowded
    ? crowdedAccounts()
    : none
      ? [
          providerUsageSnapshot({
            state: 'unavailable',
            reason: 'account-not-configured',
            providerId: 'anthropic',
            family: 'anthropic',
            label: 'Provider account limits',
            account: null,
            observedAt: null,
            cacheAgeMs: null,
            stale: false,
          }),
        ]
      : [
          fable
            ? snapshot('claude-code', 'claude-code', claudeCode)
            : snapshot('anthropic', 'anthropic', anthropic),
          snapshot(
            'openai-codex',
            'openai-codex',
            account(
              'Codex',
              [
                ['5-hour limit', 32, '10-16 7:26 PM'],
                ['Weekly limit', 23, '10-21 3:25 PM'],
              ],
              banked ? { count: 2, expiresLabel: '10-30 3:25 PM' } : undefined,
            ),
          ),
        ];

  const reading = providerUsageSnapshot({
    state: 'loading',
    providerId: 'openai-codex',
    family: 'openai-codex',
    label: 'Provider account limits',
    account: null,
    observedAt: null,
    cacheAgeMs: null,
    stale: false,
  });

  let codexDone = !codexRead;

  void codexRead?.then(() => {
    codexDone = true;
  });

  return async (request: Request) => {
    const url = new URL(request.url);
    const spentThrough = /^\/api\/usage\/history\/([\w-]+)$/.exec(url.pathname)?.[1];

    if (url.pathname === '/api/usage/history') {
      await held;

      return Response.json(
        none
          ? { ...historyOf(rangeOf(url), fable), providers: [] }
          : historyOf(rangeOf(url), fable),
      );
    }

    if (spentThrough) {
      await held;

      return Response.json(providerHistoryOf(spentThrough, rangeOf(url)));
    }

    if (url.pathname === '/api/usage/copilot/credits') {
      return Response.json(creditsOf(rangeOf(url)));
    }

    if (url.pathname !== '/api/usage') return undefined;

    await held;

    return Response.json(codexDone ? providers : [providers[0], reading]);
  };
};
