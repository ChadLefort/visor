import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { costLabel } from '@visor/shared/models/session-usage';
import { DEFAULT_USAGE_RANGE, USAGE_RANGE_DAYS } from '@visor/shared/models/usage-history';
import type { UsageHistory, UsageRange } from '@visor/shared/models/usage-history';
import { formatTokens } from '@visor/shared/models/usage-labels';
import { RefreshButton } from '@visor/ui/controls/controls';
import { SegmentedTrack } from '@visor/ui/feedback/SegmentedBar';
import { Bone, TextBone, wave } from '@visor/ui/feedback/Skeleton';
import { persistedStore } from '@visor/ui/state/persisted';
import { useEffect, useState } from 'react';
import type { FC } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';
import {
  heightOf,
  useRememberedHeights,
  useRememberHeights,
} from '~/web/shared/remembered-heights';

import { changeLabel, formatAxisCost, totalTokens } from './format';
import { ProviderCard } from './ProviderCard';
import { RangePicker } from './RangePicker';
import { toneAt } from './tones';
import { usageHistoryQuery, usageQuery, useRefreshUsage } from './usage-query';
import { firstRead, shown, signedIn } from './usage-reading';
import { DailyChart, DailyChartSkeleton } from './UsageCharts';
import { TotalsSkeleton, UsageTotals } from './UsageTotals';
import type { Total } from './UsageTotals';

import '~/web/panels/assets/panels.css';
import './assets/usage.css';

const CardShapeSchema = z.object({
  windows: z.int().check(z.nonnegative()),
  banked: z.boolean(),
  spend: z.optional(z.boolean()),
});

type CardShape = z.infer<typeof CardShapeSchema>;

const CardsSchema = z.array(CardShapeSchema);

const usageShape = persistedStore<{ cards: CardShape[] }>({
  key: 'visor:usage:shape',
  defaults: {
    cards: [
      { windows: 3, banked: false, spend: true },
      { windows: 2, banked: false, spend: true },
    ],
  },
  schema: z.object({ cards: z.optional(CardsSchema) }),
});

type Card = {
  provider: string;
  usage?: ProviderUsageSnapshot;
  spend?: UsageHistory['providers'][number];
  tone: string;
};

const useRememberCards = (cards: readonly Card[], reading: boolean) => {
  const shape = reading
    ? undefined
    : JSON.stringify(
        cards.map(({ usage, spend }) => ({
          windows: usage?.account?.limits.length ?? 0,
          banked: Boolean(usage?.account?.banked),
          spend: Boolean(spend),
        })),
      );

  useEffect(() => {
    if (shape === undefined || shape === JSON.stringify(usageShape.getState().cards)) return;

    const parsed = z.safeParse(CardsSchema, JSON.parse(shape));

    if (parsed.success) usageShape.setState({ cards: parsed.data });
  }, [shape]);
};

const WindowBone: FC<{ index: number }> = ({ index }) => (
  <div className="limits-window">
    <div className="limits-window-row">
      <span className="limits-window-name">
        <Bone width={14} height={14} className="bone-icon" />
        <TextBone text={index ? 'Weekly' : '5-hour'} />
      </span>
      <SegmentedTrack className="limits-window-track" />
      <strong>
        <TextBone text="00%" />
      </strong>
    </div>
    <p className="limits-reset">
      <TextBone text="↻ Dec 18, 10:00 PM" />
    </p>
  </div>
);

type CardSkeletonProps = CardShape & { index: number; height?: { blockSize: number } };

const CardSkeleton: FC<CardSkeletonProps> = ({ index, windows, banked, spend, height }) => (
  <li className="usage-card" aria-hidden="true" style={{ ...wave(index * 3), ...height }}>
    <header className="usage-card-head">
      <Bone width={20} height={20} className="bone-round" />
      <div className="usage-card-title">
        <h3>
          <TextBone text={index ? 'Codex' : 'Anthropic'} />
        </h3>
      </div>
      <span className="usage-ring">
        <Bone width={24} height={24} className="bone-round" />
      </span>
      <span className="usage-card-link">
        <TextBone text="Details" />
      </span>
    </header>
    <div className="usage-card-limits limits-dialog">
      <section className="limits-account">
        <div className="limits-windows">
          {Array.from({ length: windows }, (_, window) => (
            <WindowBone key={window} index={window} />
          ))}
        </div>
        {banked && (
          <p className="limits-banked">
            <TextBone text="↻ 2 banked resets · expires Oct 30, 3:25 PM" />
          </p>
        )}
      </section>
    </div>
    {spend && (
      <footer className="usage-card-spend">
        <p>
          <strong>
            <TextBone text="$000.00" />
          </strong>
          <span>
            <TextBone text="00M tokens · 30 days" />
          </span>
        </p>
        <Bone height={40} className="bone-box" />
      </footer>
    )}
  </li>
);

const CardBones: FC<{ from: number; count: number }> = ({ from, count }) => {
  const cards = useStore(usageShape, (state) => state.cards);
  // On a phone a card's lines can wrap, which these keep.
  const heights = useRememberedHeights('usage:cards');

  return cards
    .slice(from, from + count)
    .map((card, offset) => (
      <CardSkeleton
        key={from + offset}
        index={from + offset}
        {...card}
        height={heightOf(heights, from + offset)}
      />
    ));
};

const cardsOf = (
  limits: readonly ProviderUsageSnapshot[],
  reading: ReadonlySet<string | null>,
  history?: UsageHistory,
): Card[] => {
  const spending = history?.providers.filter((item) => !reading.has(item.provider)) ?? [];

  const providers = [
    ...new Set([
      ...spending.map((item) => item.provider),
      ...limits.flatMap((item) => (item.providerId ? [item.providerId] : [])),
    ]),
  ];

  return providers.map((provider) => {
    const spent = spending.findIndex((item) => item.provider === provider);
    const usage = limits.find((item) => item.providerId === provider);
    const spend = spending[spent];

    return {
      provider,
      ...(usage ? { usage } : {}),
      ...(spend ? { spend } : {}),
      tone: toneAt(Math.max(0, spent)),
    };
  });
};

const overviewTotals = (history: UsageHistory, days: number): Total[] => {
  const { totals, topModel } = history;
  const tokens = totalTokens(totals);
  const change = changeLabel(totals, days);
  const fromCache = tokens > 0 ? Math.round((totals.tokens.cacheRead / tokens) * 100) : 0;

  return [
    {
      label: 'Spend',
      value: costLabel(totals.cost),
      ...(change ? { detail: change, tone: 'up' as const } : {}),
    },
    {
      label: 'Tokens',
      value: formatTokens(tokens),
      ...(tokens > 0 ? { detail: `${fromCache}% of them read from cache` } : {}),
    },
    {
      label: 'Cache hits',
      value: totals.cacheHitPercent === undefined ? 'None' : `${totals.cacheHitPercent}%`,
      ...(totals.tokens.cacheRead > 0
        ? { detail: `Cache read ${formatTokens(totals.tokens.cacheRead)}`, tone: 'good' as const }
        : {}),
    },
    {
      label: 'Top model',
      value: topModel?.name ?? 'None',
      words: true,
      ...(topModel
        ? {
            detail: `${Math.round(topModel.share)}% of spend, ${topModel.conversations} ${topModel.conversations === 1 ? 'conversation' : 'conversations'}`,
          }
        : {}),
    },
  ];
};

const OverviewSkeleton: FC = () => (
  <>
    <TotalsSkeleton labels={['Spend', 'Tokens', 'Cache hits', 'Top model']} />
    <DailyChartSkeleton title="Spend over time" />
  </>
);

type OverviewProps = { history: UseQueryResult<UsageHistory>; range: UsageRange };

const Overview: FC<OverviewProps> = ({ history, range }) => {
  const days = USAGE_RANGE_DAYS[range];

  if (history.isPending) return <OverviewSkeleton />;

  if (!history.data) return <QueryErrorNotice query={history} />;

  const { data } = history;

  return (
    <>
      <UsageTotals totals={overviewTotals(data, days)} />
      <DailyChart
        title="Spend over time"
        summary={`Daily spend by provider over ${days} days, ${costLabel(data.totals.cost)} in all`}
        days={data.days}
        look="bars"
        format={formatAxisCost}
        series={data.providers.map((provider, index) => ({
          name: provider.label,
          tone: toneAt(index),
          values: provider.dailyCost,
        }))}
      />
    </>
  );
};

const useOverview = (range: UsageRange) => {
  const limits = useQuery(usageQuery);
  const history = useQuery(usageHistoryQuery(range));
  const refresh = useRefreshUsage();

  const visible = limits.data?.filter(shown) ?? [];
  const reading = limits.isPending || history.isPending;
  const coming = limits.data?.filter((item) => signedIn(item) && firstRead(item)) ?? [];
  const cards = cardsOf(visible, new Set(coming.map((item) => item.providerId)), history.data);

  return { limits, history, refresh, cards, reading, coming: coming.length };
};

export const UsageView: FC = () => {
  const range =
    useSearch({ strict: false, select: (search) => search.span }) ?? DEFAULT_USAGE_RANGE;

  const navigate = useNavigate();
  const { limits, history, refresh, cards, reading, coming } = useOverview(range);
  const partial = reading || coming > 0;
  const [list, setList] = useState<HTMLUListElement | null>(null);
  const remembered = useStore(usageShape, (state) => state.cards.length);

  useRememberCards(cards, partial);
  useRememberHeights('usage:cards', partial ? null : list);

  const fetching =
    refresh.isPending ||
    history.isFetching ||
    Boolean(limits.data?.some((item) => item.state === 'loading'));

  return (
    <section className="page page-wide usage-view" aria-labelledby="usage-title">
      <header className="page-header">
        <div className="page-title">
          <h1 id="usage-title">Usage</h1>
        </div>
        <div className="page-actions">
          <RangePicker
            value={range}
            onChange={(next) =>
              void navigate({
                to: '/usage',
                search: next === DEFAULT_USAGE_RANGE ? {} : { span: next },
              })
            }
          />
          <RefreshButton
            label="Refresh usage"
            fetching={fetching}
            onRefresh={() => refresh.mutate()}
          />
        </div>
      </header>
      {limits.error && <QueryErrorNotice query={limits} />}
      <Overview history={history} range={range} />
      <section className="usage-providers" aria-labelledby="usage-providers-title">
        <h2 id="usage-providers-title">Providers</h2>
        <ul ref={setList} className="usage-cards" data-vim-list="controls">
          {reading ? (
            <CardBones from={0} count={remembered} />
          ) : (
            cards.map((card) => (
              <ProviderCard
                key={card.provider}
                {...card}
                range={range}
                days={USAGE_RANGE_DAYS[range]}
              />
            ))
          )}
          {!reading && <CardBones from={cards.length} count={coming} />}
        </ul>
      </section>
    </section>
  );
};
