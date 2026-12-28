import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { usageAccountLabel } from '@visor/shared/models/provider-usage';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { costLabel } from '@visor/shared/models/session-usage';
import { DEFAULT_USAGE_RANGE, USAGE_RANGE_DAYS } from '@visor/shared/models/usage-history';
import type { UsageProviderHistory, UsageRange } from '@visor/shared/models/usage-history';
import { formatTokens, windowLabel } from '@visor/shared/models/usage-labels';
import { RefreshButton } from '@visor/ui/controls/controls';
import { relativeTime } from '@visor/ui/display-time';
import { SegmentedTrack } from '@visor/ui/feedback/SegmentedBar';
import { Empty } from '@visor/ui/feedback/ui';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';

import { AccountLimit, UsageNotices } from '~/web/runs/statusline/AccountLimits';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';
import { useNow } from '~/web/shared/useNow';

import { CopilotCredits } from './CopilotCredits';
import { formatAxisCost, longDayLabel, spendTotal, totalTokens } from './format';
import { RangePicker } from './RangePicker';
import { toneAt } from './tones';
import { limitFullAt } from './usage-pace';
import {
  copilotCreditsQuery,
  providerHistoryQuery,
  usageQuery,
  useRefreshUsage,
} from './usage-query';
import { DailyChart, DailyChartSkeleton } from './UsageCharts';
import { TotalsSkeleton, UsageTotals } from './UsageTotals';
import type { Total, TotalBone } from './UsageTotals';

import '~/web/panels/assets/panels.css';
import './assets/usage.css';

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long' });

const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

const paceNote = (usage: ProviderUsageSnapshot | undefined, now: number) => {
  const paced = (usage?.account?.limits ?? []).flatMap((limit) => {
    const full = limitFullAt(limit, now);

    return full === undefined ? [] : [{ limit, full }];
  });

  const first = paced.toSorted((a, b) => a.full - b.full)[0];

  if (!first) return undefined;

  const full = new Date(first.full);
  const today = full.toDateString() === new Date(now).toDateString();
  const when = today ? `at ${clock.format(full)}` : weekday.format(full);

  return `${windowLabel(first.limit.label)} is on pace to hit the limit ${when}`;
};

type LimitsProps = { usage: ProviderUsageSnapshot };

const Limits: FC<LimitsProps> = ({ usage }) => {
  const now = useNow(5000);
  const refreshing = usage.state === 'loading';
  const stale = !refreshing && Boolean(usage.stale);
  const pace = paceNote(usage, now);

  return (
    <section className="usage-limits limits-dialog" aria-labelledby="usage-limits-title">
      <header className="usage-section-header">
        <h2 id="usage-limits-title">Limits</h2>
        {pace && <p className="usage-pace">{pace}</p>}
      </header>
      <UsageNotices usage={usage} stale={stale} now={now} />
      {usage.account && (
        <AccountLimit account={usage.account} globalStale={stale || refreshing} now={now} />
      )}
    </section>
  );
};

const detailTotals = (history: UsageProviderHistory, days: number): Total[] => {
  const { totals, busiest } = history;
  const { input, output, cacheRead, cacheWrite } = totals.tokens;

  return [
    spendTotal(totals, days),
    {
      label: 'Tokens',
      value: formatTokens(totalTokens(totals)),
      detail: `Input ${formatTokens(input)} · output ${formatTokens(output)}`,
    },
    {
      label: 'Cache hits',
      value: totals.cacheHitPercent === undefined ? 'None' : `${totals.cacheHitPercent}%`,
      detail: `Cache read ${formatTokens(cacheRead)} · write ${formatTokens(cacheWrite)}`,
      ...(cacheRead > 0 ? { tone: 'good' as const } : {}),
    },
    {
      label: 'Per day',
      value: costLabel(totals.cost / days),
      ...(busiest
        ? { detail: `Busiest: ${longDayLabel(busiest.day)}, ${costLabel(busiest.cost)}` }
        : {}),
    },
  ];
};

const TOKEN_KINDS = [
  { key: 'cacheRead', name: 'Cache read', tone: 'var(--teal)' },
  { key: 'input', name: 'Input', tone: 'var(--blue)' },
  { key: 'output', name: 'Output', tone: 'var(--purple)' },
  { key: 'cacheWrite', name: 'Cache write', tone: 'var(--yellow)' },
] as const;

const ShareBar: FC<{ percent: number; tone?: string }> = ({ percent, tone = 'var(--teal)' }) => (
  <SegmentedTrack className="usage-share-bar" percent={percent} color={tone} />
);

const Models: FC<{ history: UsageProviderHistory }> = ({ history }) => (
  <section className="usage-panel" aria-labelledby="usage-models-title">
    <h2 id="usage-models-title">Models</h2>
    <table className="usage-models">
      <thead>
        <tr>
          <th scope="col">Model</th>
          <th scope="col">Spend</th>
          <th scope="col">Tokens</th>
          <th scope="col">Cache</th>
          <th scope="col">Share</th>
        </tr>
      </thead>
      <tbody>
        {history.models.map((model, index) => (
          <tr key={model.modelId}>
            <th scope="row">
              <span className="usage-model-name" style={{ color: toneAt(index) }}>
                <span>{model.name}</span>
              </span>
              <span className="usage-model-detail">
                {model.conversations} {model.conversations === 1 ? 'conversation' : 'conversations'}
              </span>
            </th>
            <td>{costLabel(model.cost)}</td>
            <td>{formatTokens(totalTokens(model))}</td>
            <td>{model.cacheHitPercent === undefined ? 'None' : `${model.cacheHitPercent}%`}</td>
            <td>
              <span className="usage-share">
                <ShareBar percent={model.share} tone={toneAt(index)} />
                {Math.round(model.share)}%
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </section>
);

const Places: FC<{ history: UsageProviderHistory }> = ({ history }) => {
  const most = Math.max(0, ...history.places.map((place) => place.cost));

  return (
    <section className="usage-panel" aria-labelledby="usage-places-title">
      <h2 id="usage-places-title">Where it went</h2>
      <ul className="usage-places" data-vim-list="controls">
        {history.places.map((place, at) => (
          <li
            // oxlint-disable-next-line react/no-array-index-key
            key={at}
            className="usage-place"
          >
            {place.key ? (
              <Link to="/chat/$key" params={{ key: place.key }} className="usage-place-name">
                {place.name}
              </Link>
            ) : (
              <span className="usage-place-name">{place.name}</span>
            )}
            <span className="usage-place-cost">{costLabel(place.cost)}</span>
            <ShareBar percent={most > 0 ? (place.cost / most) * 100 : 0} />
            <span className="usage-place-kind">
              {place.kind === 'project' ? 'Project' : 'Conversation'}
              {place.instance && ` on ${place.instance}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
};

const DETAIL_TOTAL_BONES: readonly TotalBone[] = [
  { label: 'Spend', value: '$000.00', detail: '+9% on prior 30d' },
  { label: 'Tokens', value: '000.0M', detail: 'Input · output' },
  { label: 'Cache hits', value: '89%', detail: 'Cache read 000M' },
  { label: 'Per day', value: '$00.00', detail: 'Busiest: Dec 19' },
];

const DetailSkeleton: FC = () => (
  <>
    <TotalsSkeleton totals={DETAIL_TOTAL_BONES} />
    <DailyChartSkeleton
      title="Spend by model"
      look="lines"
      legend={['Claude Opus', 'Claude Haiku']}
    />
    <DailyChartSkeleton
      title="Tokens over time"
      height={180}
      legend={['Cache read', 'Input', 'Output', 'Cache write']}
    />
  </>
);

type HistoryProps = {
  history: UseQueryResult<UsageProviderHistory>;
  credited: boolean;
  range: UsageRange;
};

const History: FC<HistoryProps> = ({ history, credited, range }) => {
  const days = USAGE_RANGE_DAYS[range];

  if (history.isPending) return <DetailSkeleton />;

  if (!history.data) return <QueryErrorNotice query={history} />;

  const { data } = history;

  if (!data.models.length) {
    if (credited) return null;

    return <Empty title={`Nothing spent through ${data.label} in these ${days} days`} />;
  }

  return (
    <>
      <UsageTotals totals={detailTotals(data, days)} />
      <DailyChart
        title="Spend by model"
        summary={`Daily spend by model over ${days} days`}
        days={data.days}
        look="lines"
        format={formatAxisCost}
        series={data.models.map((model, index) => ({
          name: model.name,
          tone: toneAt(index),
          values: model.dailyCost,
        }))}
      />
      <DailyChart
        title="Tokens over time"
        summary={`Daily tokens by kind over ${days} days`}
        days={data.days}
        look="bars"
        height={180}
        format={formatTokens}
        series={TOKEN_KINDS.map(({ key, name, tone }) => ({
          name,
          tone,
          values: data.dailyTokens[key],
        }))}
      />
      <div className="usage-panels">
        <Models history={data} />
        {data.places.length > 0 && <Places history={data} />}
      </div>
      {data.note && <p className="usage-note">{data.note}</p>}
    </>
  );
};

const useProviderUsage = (provider: string, range: UsageRange) => {
  const limits = useQuery(usageQuery);
  const history = useQuery(providerHistoryQuery(provider, range));

  const credits = useQuery({
    ...copilotCreditsQuery(range),
    enabled: provider === 'github-copilot',
  });

  const refresh = useRefreshUsage();

  return {
    usage: limits.data?.find((item) => item.providerId === provider && item.account),
    limits,
    history,
    credits,
    refresh,
  };
};

export const ProviderUsagePage: FC = () => {
  const { provider } = useParams({ strict: false });
  const id = provider ?? '';

  const range =
    useSearch({ strict: false, select: (search) => search.span }) ?? DEFAULT_USAGE_RANGE;

  const navigate = useNavigate();
  const now = useNow(30_000);
  const { usage, limits, history, credits, refresh } = useProviderUsage(id, range);
  const label = usageAccountLabel(id);

  const fetching =
    refresh.isPending || history.isFetching || Boolean(usage && usage.state === 'loading');

  const detail = [
    usage?.account?.accountName,
    usage?.observedAt ? `updated ${relativeTime(usage.observedAt, now)}` : undefined,
  ].filter(Boolean);

  return (
    <section className="page page-wide usage-view" aria-label={label}>
      <nav className="usage-crumbs" aria-label="Breadcrumb">
        <Link
          to="/usage"
          search={range === DEFAULT_USAGE_RANGE ? {} : { span: range }}
          activeOptions={{ exact: true }}
        >
          Usage
        </Link>
        <ChevronRight size={12} aria-hidden="true" />
        <span aria-current="page">{label}</span>
      </nav>
      <header className="page-header">
        <div className="page-title">
          <ProviderIcon provider={id} size={28} />
          <div className="usage-title">
            <h1 id="usage-title">{label}</h1>
            {detail.length > 0 && <span className="page-title-detail">{detail.join(' · ')}</span>}
          </div>
        </div>
        <div className="page-actions">
          <RangePicker
            value={range}
            onChange={(next) =>
              void navigate({
                to: '/usage/$provider',
                params: { provider: id },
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
      {usage && <Limits usage={usage} />}
      <History
        history={history}
        credited={credits.isLoading || Boolean(credits.data?.models.length)}
        range={range}
      />
      {credits.data && <CopilotCredits credits={credits.data} />}
    </section>
  );
};
