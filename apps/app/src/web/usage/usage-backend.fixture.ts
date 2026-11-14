import type {
  ProviderUsageAccount,
  ProviderUsageSnapshot,
} from '@visor/shared/models/provider-usage';

const OBSERVED = '2026-10-16T12:00:00.000Z';

const account = (
  label: ProviderUsageAccount['label'],
  limits: [string, number, string | null][],
  banked?: ProviderUsageAccount['banked'],
): ProviderUsageAccount => ({
  label,
  credentialSource: 'pi-oauth',
  status: 'success',
  observedAt: OBSERVED,
  cacheAgeMs: 0,
  stale: false,
  limits: limits.map(([limit, percentage, resetLabel]) => ({
    label: limit,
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
): ProviderUsageSnapshot => ({
  state: 'ready',
  providerId,
  family,
  label: 'Provider account limits',
  observedAt: OBSERVED,
  cacheAgeMs: 0,
  stale: false,
  account: usage,
});

/**
 * Anthropic's three windows and OpenAI's two, as the demo has them, with OpenAI's banked resets
 * when `banked`, or no account signed in at all when `none`. The read answers once `held` settles.
 */
export const usageBackend = ({
  held,
  banked = false,
  none = false,
}: { held?: Promise<void>; banked?: boolean; none?: boolean } = {}) => {
  const providers: ProviderUsageSnapshot[] = none
    ? [
        {
          state: 'unavailable',
          reason: 'account-not-configured',
          providerId: 'anthropic',
          family: 'anthropic',
          label: 'Provider account limits',
          account: null,
          observedAt: null,
          cacheAgeMs: null,
          stale: false,
        },
      ]
    : [
        snapshot(
          'anthropic',
          'anthropic',
          account('Anthropic', [
            ['5-hour limit', 58, '10-16 5:42 PM'],
            ['Weekly limit', 89.5, '10-19 3:25 PM'],
            ['Extra usage', 49.4, null],
          ]),
        ),
        snapshot(
          'openai-codex',
          'codex',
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

  return async (request: Request) => {
    const path = new URL(request.url).pathname;

    if (path !== '/api/usage') return undefined;

    await held;

    return Response.json(providers);
  };
};
