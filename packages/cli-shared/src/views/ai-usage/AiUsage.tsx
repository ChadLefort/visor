import { TextAttributes } from '@opentui/core';
import { useAppConfig } from '@visor/cli-shared/app/context';
import { usePane } from '@visor/cli-shared/app/pane';
import { useToast } from '@visor/cli-shared/components/Toast';
import { getUsageColor } from '@visor/cli-shared/features/ai-usage/formatting';
import type { ProviderResult, UsageLimit } from '@visor/cli-shared/features/ai-usage/types';
import { Page } from '@visor/cli-shared/page/Page';
import { RowList } from '@visor/cli-shared/page/RowList';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';
import { useHex } from '@visor/cli-shared/theme/colors';
import { limitToWatch } from '@visor/shared/models/provider-usage';
import { windowLabel } from '@visor/shared/models/usage-labels';
import { useEffect, useState } from 'react';

import { providerRows, readingRows, usageColumns } from './provider-rows';
import { providerStyle } from './provider-style';
import { hasHiddenUsageLimits, resetLabel, usagePeak } from './usage-limits';
import { useAiUsageQuery } from './useAiUsageQuery';

const EDGES = 3;

const useNow = () => {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);

    return () => clearInterval(timer);
  }, []);

  return now;
};

const successLimits = (result: ProviderResult) =>
  result.status === 'success' ? result.limits : [];

type LimitToWatchProps = {
  result: ProviderResult;
  limit: UsageLimit & { percentage: number };
  width: number;
};

const LimitToWatch = ({ result, limit, width }: LimitToWatchProps) => {
  const hex = useHex();

  const peak = limit.percentage;
  const style = providerStyle(result.family);
  // The reset is in the provider's own row too, so a narrow pane leaves it out here.
  const head = `Limit to watch    ${result.name} · ${windowLabel(limit.label)}  100%`;
  const reset = head.length + resetLabel(limit).length + 2 <= width ? resetLabel(limit) : '';

  return (
    <box flexDirection="row" gap={1}>
      <text flexShrink={0} fg={hex.muted}>
        Limit to watch
      </text>
      <text flexShrink={0} width={2} fg={style.color}>
        {style.icon}
      </text>
      <text wrapMode="none" truncate>
        <span fg={hex.text}>{`${result.name} · ${windowLabel(limit.label)}  `}</span>
        <span fg={getUsageColor(hex, peak)} attributes={TextAttributes.BOLD}>
          {`${Math.round(peak)}%`}
        </span>
        <span fg={hex.muted}>{reset && `  ${reset}`}</span>
      </text>
    </box>
  );
};

const emptyText = ({ loading, providers }: ReturnType<typeof useAiUsageQuery>) => {
  if (loading) return 'Reading usage...';

  return providers.length
    ? 'No provider is signed in.'
    : 'Every provider is switched off in config.json.';
};

const useUsageRows = (usage: ReturnType<typeof useAiUsageQuery>, showMore: boolean): PageRow[] => {
  const { providers, results, progress } = usage;
  const now = useNow();
  const width = usePane().width - EDGES;

  const shown = results
    .filter((result) => result.status !== 'not-configured')
    .toSorted((a, b) => usagePeak(b) - usagePeak(a));

  const reading = providers.filter((provider) => !results.some(({ id }) => id === provider.id));
  const columns = usageColumns(shown, width, showMore);
  const watched = limitToWatch(shown, successLimits);

  if (!shown.length && !reading.length) {
    return [{ id: 'empty', start: <Says text={emptyText(usage)} /> }];
  }

  return [
    ...(watched
      ? [
          {
            id: 'watch',
            start: <LimitToWatch result={watched.account} limit={watched.limit} width={width} />,
          },
        ]
      : []),
    ...shown.flatMap((result) =>
      providerRows(result, {
        columns,
        showMore,
        refreshing: progress.get(result.id) === 'fetching',
        now,
      }),
    ),
    ...reading.flatMap(readingRows),
  ];
};

const UsageList = () => {
  const usage = useAiUsageQuery(useAppConfig().ai_usage);
  const [showMore, setShowMore] = useState(false);
  const { toast } = useToast();

  const refresh = () => {
    if (usage.loading) return;

    toast('Refreshing...', 'info');
    void usage.refresh();
  };

  const more = {
    key: 'm',
    label: showMore ? 'Show less' : 'Show more',
    run: () => setShowMore(!showMore),
  };

  return (
    <RowList
      name="usage"
      rows={useUsageRows(usage, showMore)}
      acts={[
        { key: 'r', label: 'Refresh', run: refresh },
        ...(hasHiddenUsageLimits(usage.results) ? [more] : []),
      ]}
    />
  );
};

export const AiUsage = ({ onBack }: { onBack: () => void }) => (
  <Page onBack={onBack}>
    <UsageList />
  </Page>
);
