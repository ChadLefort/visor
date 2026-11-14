import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { providerLabel } from '@visor/shared/models/model-availability';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { call, errorText } from '@visor/ui/api';
import { ProviderIcon } from '@visor/ui/BrandIcons';
import { RefreshButton } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Bone, skeleton, wave } from '@visor/ui/Skeleton';
import { hc } from 'hono/client';
import type { FC } from 'react';
import { Meter } from 'react-aria-components';

import type { ModelsApp } from '@/server/models/route';
import { formatPercent, limitReset, windowLabel } from '@/web/runs/statusline/account-limit-format';
import { AccountLimitsContent } from '@/web/runs/statusline/AccountLimits';
import { usageColor } from '@/web/runs/statusline/color';

import './assets/usage.css';

const models = hc<ModelsApp>('/api');

// Providers without a signed-in account stay hidden, including while they refresh, and so do
// first reads that have nothing to show yet.
const shown = (usage: ProviderUsageSnapshot) =>
  usage.reason !== 'account-not-configured' && !(usage.state === 'loading' && !usage.account);

const UsageCardSkeleton = ({ index, windows }: { index: number; windows: string[] }) => (
  <li className="usage-card limits-dialog" style={wave(index * 3)}>
    <h2>
      <Bone width={index ? 170 : 200} />
    </h2>
    <section className="limits-account">
      <div className="limits-windows">
        {windows.map((window) => (
          <div key={window} className="limits-window">
            <div className="limits-window-row">
              <span>{window}</span>
              <Bone height={16} className="bone-icon" />
              <strong>
                <Bone width="100%" />
              </strong>
            </div>
            <p className="limits-reset">
              <Bone width={150} />
            </p>
          </div>
        ))}
      </div>
    </section>
    <p className="limits-updated">
      <Bone width={110} />
    </p>
  </li>
);

type UsageLimit = NonNullable<ProviderUsageSnapshot['account']>['limits'][number];

const mostUsedFirst = (a: UsageLimit, b: UsageLimit) => (b.percentage ?? -1) - (a.percentage ?? -1);

const withSortedLimits = (usage: ProviderUsageSnapshot): ProviderUsageSnapshot => ({
  ...usage,
  account: usage.account && {
    ...usage.account,
    limits: usage.account.limits.toSorted(mostUsedFirst),
  },
});

const successLimits = ({ account }: ProviderUsageSnapshot) =>
  account?.status === 'success' ? account.limits : [];

const providerPeak = (usage: ProviderUsageSnapshot) =>
  Math.max(-1, ...successLimits(usage).map((limit) => limit.percentage ?? -1));

const tightestLimit = (providers: ProviderUsageSnapshot[]) => {
  const usage = providers.toSorted((a, b) => providerPeak(b) - providerPeak(a))[0];
  const peak = usage ? providerPeak(usage) : -1;

  if (!usage?.providerId || peak < 0) return undefined;

  const limit = successLimits(usage).find((item) => item.percentage === peak);

  return limit && { provider: usage.providerId, limit, peak };
};

type TightestLimitProps = NonNullable<ReturnType<typeof tightestLimit>>;

const TightestLimit: FC<TightestLimitProps> = ({ provider, limit, peak }) => (
  <section
    className="usage-tightest"
    aria-label="Closest to its limit"
    style={{ color: usageColor(peak) }}
  >
    <h2>
      <ProviderIcon provider={provider} size={18} />
      {providerLabel(provider)} · {windowLabel(limit.label)}
    </h2>
    <p className="usage-tightest-reset">{limitReset(limit)}</p>
    <Meter
      className="usage-tightest-meter"
      value={peak}
      maxValue={Math.max(100, peak)}
      aria-label={`${limit.label} usage`}
      valueLabel={`${formatPercent(peak)}% used`}
    >
      <strong aria-hidden="true">{formatPercent(peak)}%</strong>
      <div className="limits-window-track" aria-hidden="true">
        <span style={{ width: `${Math.min(100, peak)}%` }} />
      </div>
    </Meter>
  </section>
);

// The limit closest to running out, then every provider's limits, most used first.
const useProviderUsage = () => {
  const usage = useQuery({
    queryKey: ['usage'],
    queryFn: ({ signal }) => call(models.usage.$get(undefined, { init: { signal } })),
    // The backend caches each provider for minutes, so polling only picks up finished reads.
    refetchInterval: (query) =>
      query.state.data?.some((item) => item.state === 'loading') ? 2000 : 60_000,
  });

  const client = useQueryClient();

  const refresh = useMutation({
    retry: false,
    mutationFn: () => call(models.usage.refresh.$post()),
    onSuccess: (data) => client.setQueryData(['usage'], data),
  });

  const providers = (usage.data?.filter(shown) ?? [])
    .map(withSortedLimits)
    .toSorted((a, b) => providerPeak(b) - providerPeak(a));

  const reading =
    usage.isPending ||
    (!providers.length && Boolean(usage.data?.some((item) => item.state === 'loading')));

  return { usage, providers, reading, refresh };
};

const UsageSkeleton: FC = () => (
  <ul className="usage-cards" {...skeleton('Reading usage')}>
    <UsageCardSkeleton index={0} windows={['5-hour', 'Weekly', 'Extra usage']} />
    <UsageCardSkeleton index={1} windows={['5-hour', 'Weekly']} />
  </ul>
);

export const UsageView: FC = () => {
  const { usage, providers, reading, refresh } = useProviderUsage();

  const tightest = tightestLimit(providers);

  return (
    <section className="usage-view" aria-labelledby="usage-title">
      <header className="usage-heading">
        <h1 id="usage-title">Usage</h1>
        <RefreshButton
          label="Refresh usage"
          fetching={
            refresh.isPending || Boolean(usage.data?.some((item) => item.state === 'loading'))
          }
          onRefresh={() => refresh.mutate()}
        />
      </header>
      {reading && <UsageSkeleton />}
      {usage.error && (
        <ErrorNotice
          retry={() => {
            void usage.refetch();
          }}
        >
          {errorText(usage.error)}
        </ErrorNotice>
      )}
      {tightest && <TightestLimit {...tightest} />}
      <ul className="usage-cards">
        {providers.map((item) => (
          <li key={item.providerId} className="usage-card limits-dialog">
            <AccountLimitsContent usage={item} unavailableReason="" />
          </li>
        ))}
      </ul>
    </section>
  );
};
