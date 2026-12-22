import { TextAttributes } from '@opentui/core';
import { ProgressBar } from '@visor/cli-shared/components/ProgressBar';
import { getUsageColor } from '@visor/cli-shared/features/ai-usage/formatting';
import type { AiUsageProvider } from '@visor/cli-shared/features/ai-usage/results';
import type { ProviderResult, UsageLimit } from '@visor/cli-shared/features/ai-usage/types';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import {
  formatLimitAmount,
  formatUsageAmount,
  mostUsedFirst,
  usageWindowKind,
} from '@visor/shared/models/provider-usage';
import type { ProviderUsageReading } from '@visor/shared/models/provider-usage';
import { windowLabel } from '@visor/shared/models/usage-labels';

import { providerStyle } from './provider-style';
import { getVisibleUsageLimits, resetLabel, usageNotes } from './usage-limits';

const GAP = 2;
const ICON = 2;
const PERCENT = 5;
const INDENT = 3;
const MIN_BAR = 10;
const MAX_BAR = 48;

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

type UsageColumns = ReturnType<typeof usageColumns>;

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
        <ProgressBar
          percentage={limit.percentage}
          width={columns.bar}
          color={getUsageColor(hex, limit.percentage)}
        />
      )}
      {columns.reset > 0 && (
        <text flexShrink={1} wrapMode="none" truncate fg={hex.muted}>
          {resetLabel(limit)}
        </text>
      )}
    </box>
  );
};

const LimitUsage = ({ limit, columns }: LimitRowProps) => {
  const hex = useHex();

  return (
    <box flexDirection="column" paddingLeft={INDENT}>
      <LimitRow limit={limit} columns={columns} />
      {limit.amount && (
        <text fg={hex.muted} paddingLeft={ICON + GAP}>
          {formatLimitAmount(limit.amount)}
        </text>
      )}
    </box>
  );
};

type NoteProps = { text: string; color: CliColor };

const Note = ({ text, color }: NoteProps) => {
  const hex = useHex();

  return (
    <text fg={hex[color]} paddingLeft={INDENT} wrapMode="word">
      {text}
    </text>
  );
};

const Reading = ({ reading }: { reading: ProviderUsageReading }) => {
  const hex = useHex();

  return (
    <text wrapMode="none" truncate paddingLeft={INDENT}>
      <span fg={hex.secondary}>{`${reading.label}  `}</span>
      <span fg={hex.text}>{formatUsageAmount(reading.value, reading.unit, reading.currency)}</span>
    </text>
  );
};

type HeadingProps = Pick<ProviderResult, 'family' | 'name' | 'accountName'> & {
  refreshing?: boolean;
};

const Heading = ({ family, name, accountName, refreshing = false }: HeadingProps) => {
  const hex = useHex();
  const style = providerStyle(family);

  return (
    <box flexDirection="row" gap={1} paddingTop={1}>
      <text flexShrink={0} width={ICON} fg={style.color}>
        {style.icon}
      </text>
      <text fg={style.color} attributes={TextAttributes.BOLD} wrapMode="none" truncate>
        {name}
        {accountName && <span fg={hex.muted}>{`  ${accountName}`}</span>}
        {refreshing && <span fg={hex.muted}>{'  Refreshing...'}</span>}
      </text>
    </box>
  );
};

const troubleText = ({ signInRequired, errorReason, errorMessage }: ProviderResult) =>
  signInRequired
    ? `Sign in again to read this account's usage. ${errorMessage ?? ''}`
    : `Usage unavailable${errorReason ? ' for now' : ''}: ${errorMessage ?? 'unknown error'}`;

type ProviderRowsOptions = {
  columns: UsageColumns;
  showMore: boolean;
  refreshing: boolean;
  now: number;
};

export const providerRows = (result: ProviderResult, options: ProviderRowsOptions): PageRow[] => {
  const { columns, showMore, refreshing, now } = options;
  const { id, status, detail } = result;
  const limits = getVisibleUsageLimits(result, showMore).toSorted(mostUsedFirst);
  const readings = status === 'success' ? (result.readings ?? []) : [];

  const notes: NoteProps[] = usageNotes(result, now).map(({ text, stale }) => ({
    text,
    color: stale ? 'warn' : 'muted',
  }));

  const empty = !result.limits.length && !readings.length && !notes.length;

  const inside = [
    ...(status === 'error'
      ? [<Note key="trouble" text={troubleText(result)} color="error" />]
      : []),
    ...(status === 'success' && empty
      ? [<Note key="empty" text={detail ?? 'No limits reported.'} color="muted" />]
      : []),
    ...limits.map((limit) => <LimitUsage key={limit.label} limit={limit} columns={columns} />),
    ...readings.map((reading) => <Reading key={reading.label} reading={reading} />),
    ...notes.map((note) => <Note key={note.text} {...note} />),
  ];

  return [
    { id, spaced: true, start: <Heading {...result} refreshing={refreshing} /> },
    ...inside.map((start, index) => ({ id: `${id} ${index}`, spaced: true, start })),
  ];
};

export const readingRows = ({ id, family, name }: AiUsageProvider): PageRow[] => [
  { id, spaced: true, start: <Heading family={family} name={name} /> },
  { id: `${id} reading`, spaced: true, start: <Note text="Reading usage..." color="muted" /> },
];
