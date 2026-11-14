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

// A window's bones in the real window's classes, so a phone lays them out the same way: its name,
// the track, the percent and when it resets.
const WindowBone = ({ index }: { index: number }) => (
  <div className="limits-window">
    <div className="limits-window-meter">
      <div className="limits-window-row">
        <span className="limits-window-name">
          <Bone width={14} height={14} className="bone-icon" />
          <Bone width={index ? '4em' : '5.5em'} />
        </span>
        <div className="limits-window-track" />
        <strong>
          <Bone width="3em" />
        </strong>
      </div>
    </div>
    <p className="limits-reset">
      <Bone width={150} />
    </p>
  </div>
);

const UsageCardSkeleton = ({ index, windows }: { index: number; windows: number }) => (
  <li className="usage-card limits-dialog" style={wave(index * 3)}>
    <h2>
      <Bone width={18} height={18} className="bone-round" />
      <Bone width={index ? 70 : 90} />
    </h2>
    <section className="limits-account">
      <div className="limits-windows">
        {Array.from({ length: windows }, (_, window) => (
          <WindowBone key={window} index={window} />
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

// The limit closest to running out, which nearly every signed-in account has, then the cards.
const UsageSkeleton: FC = () => (
  <>
    <section className="usage-tightest" {...skeleton('Reading usage')}>
      <h2>
        <Bone width={18} height={18} className="bone-round" />
        <Bone width="9em" />
      </h2>
      <p className="usage-tightest-reset">
        <Bone width="9em" />
      </p>
      <div className="usage-tightest-meter">
        <strong>
          <Bone width="2.4em" />
        </strong>
        <div className="limits-window-track" />
      </div>
    </section>
    <ul className="usage-cards" aria-hidden="true" data-skeleton="">
      <UsageCardSkeleton index={0} windows={3} />
      <UsageCardSkeleton index={1} windows={2} />
    </ul>
  </>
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
