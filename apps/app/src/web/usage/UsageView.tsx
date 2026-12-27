import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { costLabel } from '@visor/shared/models/session-usage';
import { DEFAULT_USAGE_RANGE, USAGE_RANGE_DAYS } from '@visor/shared/models/usage-history';
import type { UsageHistory, UsageRange } from '@visor/shared/models/usage-history';
import { formatTokens } from '@visor/shared/models/usage-labels';
import { RefreshButton } from '@visor/ui/controls/controls';
import { BarBone, Bone, range as indices, TextBone, wave } from '@visor/ui/feedback/Skeleton';
import { persistedStore } from '@visor/ui/state/persisted';
import { ChevronRight } from 'lucide-react';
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

import { formatAxisCost, spendTotal, totalTokens } from './format';
import { ProviderCard } from './ProviderCard';
import { RangePicker } from './RangePicker';
import { outsideToneAt, toneAt } from './tones';
import { usageHistoryQuery, usageQuery, useRefreshUsage } from './usage-query';
import { firstRead, shown, signedIn } from './usage-reading';
import { DailyChart, DailyChartSkeleton } from './UsageCharts';
import { TotalsSkeleton, UsageTotals } from './UsageTotals';
import type { Total, TotalBone } from './UsageTotals';

import '~/web/panels/assets/panels.css';
import './assets/usage.css';

const CardShapeSchema = z.object({
  windows: z.int().check(z.nonnegative()),
  banked: z.boolean(),
  spend: z.optional(z.boolean()),
});

type CardShape = z.infer<typeof CardShapeSchema>;

const CardsSchema = z.array(CardShapeSchema);

const usageShape = persistedStore<{ cards: CardShape[]; note: boolean }>({
  key: 'visor:usage:shape',
  defaults: {
    cards: [
      { windows: 3, banked: false, spend: true },
      { windows: 2, banked: false, spend: true },
    ],
    note: false,
  },
  schema: z.object({ cards: z.optional(CardsSchema), note: z.optional(z.boolean()) }),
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

const WINDOW_BONES = [
  { name: '5-hour', percent: '38%', reset: '↻ Dec 18, 10:00 PM' },
  { name: 'Weekly', percent: '87%', reset: '↻ Dec 22, 3:25 PM' },
  { name: 'Extra usage', percent: '49.4%', reset: '↻ Jan 1' },
  { name: 'Model Weekly', percent: '63%', reset: '↻ Dec 20, 9:00 AM' },
] as const;

const CARD_NAMES = ['Anthropic', 'Codex', 'Claude Code', 'Ollama'] as const;

const CARD_SPEND = [
  { cost: '$438.82', tokens: '249M' },
  { cost: '$92.07', tokens: '80M' },
] as const;

const SPARK_BONES = [
  'M0 28 L18 22 L36 30 L54 16 L72 24 L90 12 L108 18 L126 26 L144 10 L162 20 L180 15 L200 24',
  'M0 32 L20 26 L40 20 L60 28 L80 18 L100 22 L120 14 L140 24 L160 18 L180 26 L200 16',
] as const;

const FALLBACK_CARD: CardShape = { windows: 2, banked: false, spend: false };

const OVERVIEW_TOTAL_BONES: readonly TotalBone[] = [
  { label: 'Spend', value: '$000.00', detail: '+9% on prior 30d' },
  { label: 'Tokens', value: '000.0M', detail: '85% from cache' },
  { label: 'Cache hits', value: '89%', detail: 'Cache read 000M' },
  { label: 'Top model', value: 'Claude Opus', detail: '65% of spend', words: true },
];

const SparklineBone: FC<{ index: number }> = ({ index }) => {
  const line = SPARK_BONES[index % SPARK_BONES.length] ?? SPARK_BONES[0];

  return (
    <svg
      className="bone bone-glyph usage-spark"
      viewBox="0 0 200 40"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path className="usage-spark-bone-area" d={`${line} L200 40 L0 40 Z`} />
      <path className="usage-spark-bone-line" d={line} />
    </svg>
  );
};

type WindowBoneProps = { index: number; waveIndex: number };

const WindowBone: FC<WindowBoneProps> = ({ index, waveIndex }) => {
  const shape = WINDOW_BONES[index % WINDOW_BONES.length] ?? WINDOW_BONES[0];

  return (
    <div className="limits-window" style={wave(waveIndex)}>
      <div className="limits-window-row">
        <span className="limits-window-name">
          <Bone width={14} height={14} className="bone-icon" />
          <TextBone text={shape.name} />
        </span>
        <BarBone className="limits-window-track" />
        <strong>
          <TextBone text={shape.percent} />
        </strong>
      </div>
      <p className="limits-reset">
        <TextBone text={shape.reset} />
      </p>
    </div>
  );
};

type CardSkeletonProps = CardShape & {
  index: number;
  days: number;
  height?: { blockSize: number };
};

const CardSkeleton: FC<CardSkeletonProps> = ({ index, windows, banked, spend, days, height }) => {
  const base = 6 + index * 3;
  const spendShape = CARD_SPEND[index % CARD_SPEND.length] ?? CARD_SPEND[0];

  return (
    <li
      className="usage-card"
      aria-hidden="true"
      data-skeleton=""
      style={{ ...wave(base), ...height }}
    >
      <header className="usage-card-head" style={wave(base)}>
        <Bone width={20} height={20} className="bone-round" />
        <div className="usage-card-title">
          <h3>
            <TextBone text={CARD_NAMES[index % CARD_NAMES.length] ?? 'Provider'} />
          </h3>
        </div>
        <span className="usage-card-link">
          <TextBone text="Details" />
          <ChevronRight size={14} aria-hidden="true" className="bone bone-glyph" />
        </span>
      </header>
      {(windows > 0 || banked) && (
        <div className="usage-card-limits limits-dialog">
          <section className="limits-account">
            {windows > 0 && (
              <div className="limits-windows">
                {indices(windows).map((window) => (
                  <WindowBone key={window} index={window} waveIndex={base + window + 1} />
                ))}
              </div>
            )}
            {banked && (
              <p className="limits-banked" style={wave(base + windows + 1)}>
                <TextBone text="↻ 2 banked resets · expires Oct 30, 3:25 PM" />
              </p>
            )}
          </section>
        </div>
      )}
      {spend && (
        <footer className="usage-card-spend" style={wave(base + windows + 1)}>
          <p>
            <strong>
              <TextBone text={spendShape.cost} />
            </strong>
            <span>
              <TextBone text={`${spendShape.tokens} tokens · ${days} days`} />
            </span>
          </p>
          <SparklineBone index={index} />
        </footer>
      )}
    </li>
  );
};

const CardBones: FC<{ from: number; count: number; days: number }> = ({ from, count, days }) => {
  const cards = useStore(usageShape, (state) => state.cards);
  const heights = useRememberedHeights('usage:cards');

  return indices(count).map((offset) => {
    const slot = from + offset;
    const card = cards[slot] ?? FALLBACK_CARD;

    return (
      <CardSkeleton
        key={slot}
        index={slot}
        days={days}
        {...card}
        height={heightOf(heights, slot)}
      />
    );
  });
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
  const fromCache = tokens > 0 ? Math.round((totals.tokens.cacheRead / tokens) * 100) : 0;

  return [
    spendTotal(totals, days),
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

const seriesOf = ({ providers, series }: UsageHistory) =>
  series.map(({ provider, name, outside, dailyCost }) => {
    const index = providers.findIndex((item) => item.provider === provider);

    return { name, tone: outside ? outsideToneAt(index) : toneAt(index), values: dailyCost };
  });

const NOTE_BONE = 'From one instance and another.';

const OverviewSkeleton: FC = () => {
  const note = useStore(usageShape, (state) => state.note);

  return (
    <>
      <TotalsSkeleton totals={OVERVIEW_TOTAL_BONES} />
      <DailyChartSkeleton title="Spend over time" />
      {note && (
        <p className="usage-note" aria-hidden="true">
          <TextBone text={NOTE_BONE} />
        </p>
      )}
    </>
  );
};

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
        series={seriesOf(data)}
      />
      {data.note && <p className="usage-note">{data.note}</p>}
    </>
  );
};

const useRememberNote = (history: UsageHistory | undefined) => {
  const note = history && Boolean(history.note);

  useEffect(() => {
    if (note !== undefined && note !== usageShape.getState().note) usageShape.setState({ note });
  }, [note]);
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
  useRememberNote(history.data);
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
            <CardBones from={0} count={remembered} days={USAGE_RANGE_DAYS[range]} />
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
          {!reading && (
            <CardBones from={cards.length} count={coming} days={USAGE_RANGE_DAYS[range]} />
          )}
        </ul>
      </section>
    </section>
  );
};
