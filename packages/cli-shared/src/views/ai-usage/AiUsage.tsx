import { TextAttributes } from '@opentui/core';
import { useAppConfig } from '@visor/cli-shared/app/context';
import { usePane } from '@visor/cli-shared/app/pane';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { Spinner } from '@visor/cli-shared/components/Spinner';
import { getUsageColor } from '@visor/cli-shared/features/ai-usage/formatting';
import type { ProviderResult, UsageLimit } from '@visor/cli-shared/features/ai-usage/types';
import { useVimScroll } from '@visor/cli-shared/hooks/useVimScroll';
import { useHex } from '@visor/cli-shared/theme/colors';
import {
  hasHiddenUsageLimits,
  resetLabel,
  usagePeak,
} from '@visor/cli-shared/views/ai-usage/usage-limits';
import { useAiUsageKeyboard } from '@visor/cli-shared/views/ai-usage/useAiUsageKeyboard';
import { limitToWatch } from '@visor/shared/models/provider-usage';
import { windowLabel } from '@visor/shared/models/usage-labels';
import { Fragment, useEffect, useState } from 'react';

import { providerStyle } from './provider-style';
import { ProviderReading, ProviderUsage, usageColumns } from './ProviderUsage';
import { useAiUsageQuery } from './useAiUsageQuery';

type AiUsageProps = {
  onBack: () => void;
};

type UsageQuery = ReturnType<typeof useAiUsageQuery>;

const AiUsageLoading = ({ progress }: Pick<UsageQuery, 'progress'>) => {
  const fetchingProviders = [...progress.entries()]
    .filter(([, status]) => status === 'fetching')
    .map(([id]) => id);

  if (fetchingProviders.length === 0) return null;

  return (
    <PaneLoader label="Reading usage">
      <box flexDirection="column">
        {fetchingProviders.map((id) => (
          <Spinner key={id} label={`Fetching ${id}...`} />
        ))}
      </box>
    </PaneLoader>
  );
};

// As the app says it beside each provider: how long ago its reading came in.
const updatedLabel = (at: number, now: number) => {
  if (!at) return '';

  const seconds = Math.max(0, Math.floor((now - at) / 1000));

  if (seconds < 10) return 'Updated just now';

  if (seconds < 60) return `Updated ${seconds}s ago`;

  if (seconds < 3600) return `Updated ${Math.floor(seconds / 60)}m ago`;

  return `Updated ${Math.floor(seconds / 3600)}h ago`;
};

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

/** The fullest of the providers' ring limits, as the app's Usage page leads with. */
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

const ProviderDivider = ({ width }: { width: number }) => {
  const hex = useHex();

  return (
    <text flexShrink={0} fg={hex.border} wrapMode="none">
      {'─'.repeat(Math.max(0, width))}
    </text>
  );
};

type AiUsageResultsProps = Pick<UsageQuery, 'providers' | 'results' | 'progress' | 'updatedAt'> & {
  showMore: boolean;
};

// Providers without a login stay out of the list, most used first, as on the app's Usage page.
const UsageList = ({ providers, results, progress, updatedAt, showMore }: AiUsageResultsProps) => {
  const hex = useHex();

  const now = useNow();

  const shown = results
    .filter((result) => result.status !== 'not-configured')
    .toSorted((a, b) => usagePeak(b) - usagePeak(a));

  const reading = providers.filter((provider) => !results.some(({ id }) => id === provider.id));
  // A column for the scrollbar.
  const width = usePane().width - 1;
  const columns = usageColumns(shown, width, showMore);
  const watched = limitToWatch(shown, successLimits);

  const updated = (id: string) =>
    progress.get(id) === 'fetching' ? 'Refreshing...' : updatedLabel(updatedAt.get(id) ?? 0, now);

  return (
    <box flexDirection="column" gap={1}>
      {watched && <LimitToWatch result={watched.account} limit={watched.limit} width={width} />}
      <box flexDirection="column" gap={1}>
        {shown.map((result, index) => (
          <Fragment key={result.id}>
            {index > 0 && <ProviderDivider width={width} />}
            <ProviderUsage
              result={result}
              columns={columns}
              showMore={showMore}
              updated={updated(result.id)}
            />
          </Fragment>
        ))}
        {reading.map((provider, index) => (
          <Fragment key={provider.id}>
            {shown.length + index > 0 && <ProviderDivider width={width} />}
            <ProviderReading name={provider.name} columns={columns} />
          </Fragment>
        ))}
      </box>
      {shown.length + reading.length === 0 && providers.length > 0 && (
        <text fg={hex.muted}>No provider is signed in.</text>
      )}
      {providers.length === 0 && (
        <text fg={hex.muted}>Every provider is switched off in config.json.</text>
      )}
    </box>
  );
};

const AiUsageResults = (props: AiUsageResultsProps) => {
  const { scrollboxRef } = useVimScroll();

  return (
    <box flexDirection="column" gap={1} width="100%" height="100%">
      <scrollbox ref={scrollboxRef} flexGrow={1} scrollY={true}>
        <UsageList {...props} />
      </scrollbox>
      <KeyHint
        hints={[
          { key: 'j/k', label: 'Scroll' },
          { key: 'r', label: 'Refresh' },
          ...(hasHiddenUsageLimits(props.results)
            ? [{ key: 'm', label: props.showMore ? 'Show less' : 'Show more' }]
            : []),
          { key: 'h', label: 'Back' },
        ]}
      />
    </box>
  );
};

/** Every provider's windows in one compact list, as the app's Usage page shows them. */
export const AiUsage = ({ onBack }: AiUsageProps) => {
  const config = useAppConfig();

  const { loading, progress, providers, results, updatedAt, refresh } = useAiUsageQuery(
    config.ai_usage,
  );

  const [showMore, setShowMore] = useState(false);

  useAiUsageKeyboard(loading, onBack, refresh, () => setShowMore((current) => !current));

  // The loader only covers a first read; a refresh keeps what's there and marks who's reading.
  return results.length === 0 && providers.length > 0 ? (
    <AiUsageLoading progress={progress} />
  ) : (
    <AiUsageResults
      providers={providers}
      results={results}
      progress={progress}
      updatedAt={updatedAt}
      showMore={showMore}
    />
  );
};
