import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  limitToWatch,
  mostUsedFirst,
  type ProviderUsageShownAccount,
  type ProviderUsageSnapshot,
  usageAccountLabel,
} from '@visor/shared/models/provider-usage';
import { windowLabel } from '@visor/shared/models/usage-labels';
import { ProviderIcon } from '@visor/ui/BrandIcons';
import { RefreshButton } from '@visor/ui/controls';
import { Bone, skeleton, wave } from '@visor/ui/Skeleton';
import { hasFields, isBoolean, persistedStore } from '@visor/ui/state/persisted';
import { type FC, useEffect, useState } from 'react';
import { Meter } from 'react-aria-components';
import { useStore } from 'zustand';

import { formatPercent, limitReset } from '@/web/runs/statusline/account-limit-format';
import { AccountLimitsContent } from '@/web/runs/statusline/AccountLimits';
import { usageColor } from '@/web/runs/statusline/color';
import { QueryErrorNotice } from '@/web/shared/QueryErrorNotice';
import {
  heightOf,
  useRememberedHeights,
  useRememberHeights,
} from '@/web/shared/remembered-heights';
import { refreshUsage, usageQuery } from '@/web/usage/usage-query';

import './assets/usage.css';

const signedIn = (usage: ProviderUsageSnapshot) => usage.reason !== 'account-not-configured';

const firstRead = (usage: ProviderUsageSnapshot) => usage.state === 'loading' && !usage.account;

// Providers without a signed-in account stay hidden, including while they refresh, and so do
// first reads that have nothing to show yet.
const shown = (usage: ProviderUsageSnapshot) => signedIn(usage) && !firstRead(usage);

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

type CardShape = { windows: number; banked: boolean };

const isCardShape = (value: unknown): value is CardShape =>
  hasFields<CardShape>(value, {
    windows: (field) => Number.isInteger(field) && Number(field) >= 0,
    banked: isBoolean,
  });

// Each provider's card as it last showed on this device: its windows, and the banked resets line
// under them when the account had some. Before it has shown here, the usual two accounts.
const usageShape = persistedStore<{ cards: CardShape[] }>({
  key: 'visor:usage:shape',
  defaults: {
    cards: [
      { windows: 3, banked: false },
      { windows: 2, banked: false },
    ],
  },
  accept: (value): value is { cards: CardShape[] } =>
    hasFields<{ cards: CardShape[] }>(value, {
      cards: (field) => Array.isArray(field) && field.every(isCardShape),
    }),
});

/** Keeps the cards' shapes once the usage has been read, for the next visit's skeleton. */
const useRememberCards = (providers: ProviderUsageSnapshot[], reading: boolean) => {
  const shape = reading
    ? undefined
    : JSON.stringify(
        providers.map(({ account }) => ({
          windows: account?.limits.length ?? 0,
          banked: Boolean(account?.banked),
        })),
      );

  useEffect(() => {
    if (shape === undefined || shape === JSON.stringify(usageShape.getState().cards)) return;

    const cards: unknown = JSON.parse(shape);

    if (Array.isArray(cards) && cards.every(isCardShape)) usageShape.setState({ cards });
  }, [shape]);
};

type UsageCardSkeletonProps = CardShape & { index: number; height?: { blockSize: number } };

const UsageCardSkeleton = ({ index, windows, banked, height }: UsageCardSkeletonProps) => (
  <li
    className="usage-card limits-dialog"
    aria-hidden="true"
    style={{ ...wave(index * 3), ...height }}
  >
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
      {banked && (
        <p className="limits-banked">
          <Bone width={240} />
        </p>
      )}
    </section>
    <p className="limits-updated">
      <Bone width={110} />
    </p>
  </li>
);

type CardBonesProps = { from: number; count: number };

/** Bones for `count` cards from the `from`th, in the shapes and heights the cards last showed here. */
const CardBones: FC<CardBonesProps> = ({ from, count }) => {
  const cards = useStore(usageShape, (state) => state.cards);
  // On a phone a card's lines can wrap, which these keep.
  const heights = useRememberedHeights('usage:cards');

  return cards
    .slice(from, from + count)
    .map((card, offset) => (
      <UsageCardSkeleton
        key={from + offset}
        index={from + offset}
        {...card}
        height={heightOf(heights, from + offset)}
      />
    ));
};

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

type HeadlineLimitProps = {
  provider: string;
  limit: ProviderUsageShownAccount['limits'][number] & { percentage: number };
};

const HeadlineLimit: FC<HeadlineLimitProps> = ({ provider, limit }) => {
  const peak = limit.percentage;

  return (
    <section
      className="usage-tightest"
      aria-label="Limit to watch"
      style={{ color: usageColor(peak) }}
    >
      <h2>
        <ProviderIcon provider={provider} size={18} />
        {usageAccountLabel(provider)} · {windowLabel(limit.label)}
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
};

const useProviderUsage = () => {
  const usage = useQuery(usageQuery);

  const client = useQueryClient();

  const refresh = useMutation({
    mutationFn: refreshUsage,
    onSuccess: (data) => client.setQueryData(usageQuery.queryKey, data),
  });

  const visible = (usage.data?.filter(shown) ?? []).toSorted(
    (a, b) => providerPeak(b) - providerPeak(a),
  );

  const providers = visible.map(withSortedLimits);

  const reading =
    usage.isPending ||
    (!providers.length && Boolean(usage.data?.some((item) => item.state === 'loading')));

  // Signed-in accounts whose first read is still going, each with a card to come.
  const coming = usage.data?.filter((item) => signedIn(item) && firstRead(item)).length ?? 0;

  // From the limits in the provider's own order, which the ring rule reads, not the cards' order.
  const watched = limitToWatch(visible, successLimits);

  return { usage, providers, watched, reading, coming, refresh };
};

// The limit to watch, which nearly every signed-in account has, then the cards as
// they last showed here.
const UsageSkeleton: FC = () => {
  const count = useStore(usageShape, (state) => state.cards.length);

  return (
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
        <CardBones from={0} count={count} />
      </ul>
    </>
  );
};

export const UsageView: FC = () => {
  const { usage, providers, watched, reading, coming, refresh } = useProviderUsage();
  // Until every card has come, what shows isn't all the cards there are.
  const partial = reading || coming > 0;

  const [cards, setCards] = useState<HTMLUListElement | null>(null);

  useRememberCards(providers, partial);
  useRememberHeights('usage:cards', partial ? null : cards);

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
      {usage.error && <QueryErrorNotice query={usage} />}
      {watched?.account.providerId && (
        <HeadlineLimit provider={watched.account.providerId} limit={watched.limit} />
      )}
      <ul ref={setCards} className="usage-cards">
        {providers.map((item) => (
          <li key={item.providerId} className="usage-card limits-dialog">
            <AccountLimitsContent usage={item} />
          </li>
        ))}
        {!reading && <CardBones from={providers.length} count={coming} />}
      </ul>
    </section>
  );
};
