import { TextAttributes } from '@opentui/core';
import { Spinner } from '@visor/cli-shared/components/Spinner';
import type { ProviderResult, UsageLimit } from '@visor/cli-shared/features/ai-usage/types';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import {
  formatLimitAmount,
  formatUsageAmount,
  mostUsedFirst,
  usageWindowKind,
} from '@visor/shared/models/provider-usage';
import { windowLabel } from '@visor/shared/models/usage-labels';

import { ProgressBar } from './ProgressBar';
import { providerStyle } from './provider-style';
import { getVisibleUsageLimits, resetLabel, usageNotes } from './usage-limits';

// Each row: the window's icon and name, its bar and percent, and when it resets, two apart.
const GAP = 2;
const ICON = 2;
const PERCENT = 5;
// Rows sit under the provider's name, past its icon.
const INDENT = 3;
const MIN_BAR = 10;
const MAX_BAR = 48;

/** The window column widths every provider shares. */
export const usageColumns = (results: ProviderResult[], paneWidth: number, showMore: boolean) => {
  const limits = results.flatMap((result) => getVisibleUsageLimits(result, showMore));
  const name = Math.min(16, Math.max(6, ...limits.map((limit) => windowLabel(limit.label).length)));
  const reset = Math.max(0, ...limits.map((limit) => resetLabel(limit).length));
  const fixed = INDENT + ICON + GAP + name + GAP + PERCENT + (reset ? GAP + reset : 0);

  const bar = Math.max(MIN_BAR, Math.min(MAX_BAR, paneWidth - fixed));

  return {
    name,
    reset,
    bar,
    width: Math.min(paneWidth, fixed + bar),
  };
};

export type UsageColumns = ReturnType<typeof usageColumns>;

// As the app's Usage page marks them.
const WINDOW_ICONS = {
  clock: icons.clock,
  calendar: icons.calendar,
  credits: icons.coins,
  gauge: icons.gauge,
};

const windowIcon = (limit: UsageLimit) => WINDOW_ICONS[usageWindowKind(limit)];

type LimitRowProps = { limit: UsageLimit; columns: UsageColumns };

const LimitRow = ({ limit, columns }: LimitRowProps) => {
  const hex = useHex();

  return (
    <box flexDirection="row" gap={GAP}>
      <text flexShrink={0} width={ICON} fg={hex.muted}>
        {windowIcon(limit)}
      </text>
      <text flexShrink={0} width={columns.name} wrapMode="none" truncate fg={hex.secondary}>
        {windowLabel(limit.label)}
      </text>
      {limit.percentage === null ? (
        <text flexShrink={0} width={columns.bar + PERCENT} fg={hex.muted}>
          Not reported
        </text>
      ) : (
        <ProgressBar percentage={limit.percentage} width={columns.bar} />
      )}
      {columns.reset > 0 && (
        <text flexShrink={1} wrapMode="none" truncate fg={hex.muted}>
          {resetLabel(limit)}
        </text>
      )}
    </box>
  );
};

// What stands in for the windows when there are none to show, unless the note already says it.
const ProviderState = ({ result, noted }: { result: ProviderResult; noted: boolean }) => {
  const hex = useHex();

  if (result.status === 'error')
    return (
      <text fg={hex.error}>
        {result.signInRequired
          ? `Sign in again to read this account's usage. ${result.errorMessage ?? ''}`
          : `Usage unavailable${result.errorReason ? ' for now' : ''}: ${result.errorMessage ?? 'unknown error'}`}
      </text>
    );

  return result.limits.length || noted ? null : (
    <text fg={hex.muted}>{result.detail ?? 'No limits reported.'}</text>
  );
};

type ProviderUsageProps = {
  result: ProviderResult;
  columns: UsageColumns;
  showMore: boolean;
  refreshing: boolean;
  now: number;
};

/** A provider, as the app's Usage page lists it: its mark and name, then each window most used first. */
export const ProviderUsage = ({
  result,
  columns,
  showMore,
  refreshing,
  now,
}: ProviderUsageProps) => {
  const hex = useHex();

  const style = providerStyle(result.family);
  const limits = getVisibleUsageLimits(result, showMore).toSorted(mostUsedFirst);
  const notes = usageNotes(result, now);
  const readings = result.status === 'success' ? (result.readings ?? []) : [];

  return (
    <box flexDirection="column" gap={1} width={columns.width} flexShrink={0}>
      <box flexDirection="row" justifyContent="space-between" width={columns.width}>
        <box flexDirection="row" gap={1}>
          <text flexShrink={0} width={ICON} fg={style.color}>
            {style.icon}
          </text>
          <text fg={style.color} attributes={TextAttributes.BOLD} wrapMode="none" truncate>
            {result.name}
            {result.accountName && <span fg={hex.muted}>{`  ${result.accountName}`}</span>}
          </text>
        </box>
        {refreshing && (
          <text flexShrink={0} fg={hex.muted}>
            Refreshing...
          </text>
        )}
      </box>
      <box flexDirection="column" gap={1} paddingLeft={INDENT}>
        <ProviderState result={result} noted={notes.length > 0 || readings.length > 0} />
        {limits.map((limit) => (
          <box key={limit.label} flexDirection="column">
            <LimitRow limit={limit} columns={columns} />
            {limit.amount && (
              <text fg={hex.muted} paddingLeft={ICON + GAP}>
                {formatLimitAmount(limit.amount)}
              </text>
            )}
          </box>
        ))}
        {readings.map((reading) => (
          <text key={reading.label} wrapMode="none" truncate>
            <span fg={hex.secondary}>{`${reading.label}  `}</span>
            <span fg={hex.text}>
              {formatUsageAmount(reading.value, reading.unit, reading.currency)}
            </span>
          </text>
        ))}
        {notes.map((note) => (
          <text key={note.text} fg={note.stale ? hex.warn : hex.muted}>
            {note.text}
          </text>
        ))}
      </box>
    </box>
  );
};

/** A provider still on its first read. */
export const ProviderReading = ({ name, columns }: { name: string; columns: UsageColumns }) => {
  const hex = useHex();

  return (
    <box flexDirection="column" gap={1} width={columns.width} flexShrink={0}>
      <text fg={hex.secondary} attributes={TextAttributes.BOLD}>
        {name}
      </text>
      <box paddingLeft={INDENT}>
        <Spinner label="Reading usage..." />
      </box>
    </box>
  );
};
