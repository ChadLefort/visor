import { TextAttributes } from '@opentui/core';
import { Spinner } from '@visor/cli-shared/components/Spinner';
import type { ProviderResult, UsageLimit } from '@visor/cli-shared/features/ai-usage/types';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { ProgressBar } from './ProgressBar';
import { providerStyles } from './provider-style';
import {
  getVisibleUsageLimits,
  mostUsedFirst,
  resetLabel,
  usageNote,
  windowLabel,
} from './usage-limits';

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
    space: paneWidth,
    width: Math.min(paneWidth, fixed + bar),
  };
};

export type UsageColumns = ReturnType<typeof usageColumns>;

// Hours, days and weeks, or paid credits, as the app's Usage page marks them.
const windowIcon = (label: string) => {
  if (/hour|minute/i.test(label)) return icons.clock;

  if (/week|day|month/i.test(label)) return icons.calendar;

  return /extra|credit|usage/i.test(label) ? icons.coins : icons.gauge;
};

type LimitRowProps = {
  limit: UsageLimit;
  columns: UsageColumns;
  /** A count after the reset time, like Copilot's credits used. */
  after?: string;
};

const LimitRow = ({ limit, columns, after }: LimitRowProps) => {
  const hex = useHex();

  return (
    <box flexDirection="row" gap={GAP}>
      <text flexShrink={0} width={ICON} fg={hex.muted}>
        {windowIcon(limit.label)}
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
        <text
          flexShrink={1}
          width={after ? columns.reset : undefined}
          wrapMode="none"
          truncate
          fg={hex.muted}
        >
          {resetLabel(limit)}
        </text>
      )}
      {after && (
        <text flexShrink={0} fg={hex.muted}>
          {after}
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
          : `Usage unavailable: ${result.errorMessage ?? 'unknown error'}`}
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
  /** When it last answered, or that it's reading again. */
  updated: string;
};

/** A provider, as the app's Usage page lists it: its mark and name, then each window most used first. */
export const ProviderUsage = ({ result, columns, showMore, updated }: ProviderUsageProps) => {
  const hex = useHex();

  const style = providerStyles[result.family];
  const limits = getVisibleUsageLimits(result, showMore).toSorted(mostUsedFirst);
  const note = usageNote(result);

  // A count beside a provider's only window, when the row has room past the reset time.
  const after =
    note?.inline && limits.length === 1 && columns.width + GAP + note.text.length <= columns.space
      ? note.text
      : undefined;

  return (
    <box
      flexDirection="column"
      gap={1}
      width={after ? columns.width + GAP + after.length : columns.width}
      flexShrink={0}
    >
      {/* The time stays over the reset column, even when a count follows it. */}
      <box flexDirection="row" justifyContent="space-between" width={columns.width}>
        <box flexDirection="row" gap={1}>
          <text flexShrink={0} width={ICON} fg={style.color}>
            {style.icon}
          </text>
          <text fg={style.color} attributes={TextAttributes.BOLD} wrapMode="none" truncate>
            {result.name}
          </text>
        </box>
        <text flexShrink={0} fg={hex.muted}>
          {updated}
        </text>
      </box>
      <box flexDirection="column" gap={1} paddingLeft={INDENT}>
        <ProviderState result={result} noted={Boolean(note)} />
        {limits.map((limit) => (
          <LimitRow key={limit.label} limit={limit} columns={columns} after={after} />
        ))}
        {note && !after && <text fg={note.stale ? hex.warn : hex.muted}>{note.text}</text>}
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
