import {
  type ProviderUsageAccount,
  type ProviderUsageLimitKind,
  type ProviderUsageSnapshot,
  providerUsageSnapshot,
} from '@visor/shared/models/provider-usage';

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

const anthropic = account('Anthropic', [
  ['5-hour limit', 58, '10-16 5:42 PM'],
  ['Weekly limit', 89.5, '10-19 3:25 PM'],
  ['Extra usage', 49.4, null, 'extra'],
]);

// A Claude Code subscription, which counts Fable's use in a weekly window of its own.
const claudeCode = account('Claude Code', [
  ['5-hour limit', 58, '10-16 5:42 PM'],
  ['Weekly limit', 89.5, '10-19 3:25 PM'],
  ['Fable Weekly limit', 63, '10-20 9:00 AM', 'model'],
  ['Extra usage', 49.4, null, 'extra'],
]);

// Accounts with long names and many windows, as a phone has to fit them: an email beside each
// name, an amount under a bar, and Antigravity's four windows with their long group names.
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
      'antigravity-acp',
      'antigravity-acp',
      windows('Antigravity', undefined, [
        ['Gemini Weekly limit', 0, '12-01 7:54 PM', 10_080, 'window'],
        ['Gemini 5-hour limit', 0, '11-25 12:54 AM', 300, 'window'],
        ['Claude and GPT Weekly limit', 0, '12-01 7:54 PM', 10_080, 'window'],
        ['Claude and GPT 5-hour limit', 0, '11-25 12:54 AM', 300, 'window'],
      ]),
    ),
  ];
};

/** Anthropic's three windows and OpenAI's two, as the demo has them; `banked`, `fable`, `crowded` and `none` change the accounts, `held` and `codexRead` delay the reads. */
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
    const path = new URL(request.url).pathname;

    if (path !== '/api/usage') return undefined;

    await held;

    return Response.json(codexDone ? providers : [providers[0], reading]);
  };
};
