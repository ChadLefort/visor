import type { CouncilRun } from '@visor/shared/agents/council';
import type { TicketStage } from '@visor/shared/chats/ticket';
import type { LiveTool, Message } from '@visor/shared/chats/transcript';
import type { MessageImage } from '@visor/shared/images/attachments';
import { stageContext } from '@visor/shared/transcript/conversation-messages';
import { batchState, timelineItems } from '@visor/shared/transcript/tool-batches';
import type { ToolCall } from '@visor/shared/transcript/tool-batches';
import type { Run } from '@visor/shared/workflow/orchestration';

import { reportRowOpens, reportRows } from '../council/report-rows';
import type { ReportRow } from '../council/report-rows';

export type TranscriptSource = {
  messages: Message[];
  tools: LiveTool[];
  partial: string;
  partialThinking?: string;
  running: boolean;
  stages?: readonly TicketStage[];
  runs?: readonly Run[];
  councils?: readonly CouncilRun[];
  branch?: string;
};

type Speaker = 'user' | 'visor' | 'agent' | 'run' | 'council' | 'system';

type RowPlace = {
  id: string;
  heading?: Speaker;
};

export type TranscriptRow = RowPlace &
  (
    | { type: 'message'; message: Message; open: boolean }
    | { type: 'tool'; call: ToolCall; open: boolean; nested: boolean }
    | { type: 'batch'; calls: ToolCall[]; open: boolean; working: boolean }
    | { type: 'image'; image: MessageImage; index: number; open: boolean }
    | { type: 'carry-on'; run: string; open: boolean }
    | ReportRow
  );

const callId = ({ message }: ToolCall) => `tool-${message.toolCallId ?? message.id}`;

const speakerOf = (message: Message): Speaker => {
  if (message.run) return 'run';

  if (message.source === 'agent') return 'agent';

  if (message.role === 'user') return 'user';

  return message.role === 'system' ? 'system' : 'visor';
};

const OWN_ROWS = ['message', 'tool', 'batch', 'image', 'carry-on'] as const;

type OwnRow = (typeof OWN_ROWS)[number];

export const isReportRow = (row: TranscriptRow): row is Exclude<TranscriptRow, { type: OwnRow }> =>
  !OWN_ROWS.some((type) => type === row.type);

const opens = (row: TranscriptRow, stages?: readonly TicketStage[]) => {
  if (row.type === 'message') {
    return (
      row.message.source === 'agent' ||
      Boolean(row.message.thinking) ||
      Boolean(stageContext(row.message, stages))
    );
  }

  return !isReportRow(row) || reportRowOpens(row);
};

type Folds = Record<string, boolean>;

const toolRow = (call: ToolCall, folds: Folds, place: { heading?: Speaker; nested: boolean }) => {
  const id = callId(call);

  return { type: 'tool', id, call, open: folds[id] ?? false, ...place } satisfies TranscriptRow;
};

const imageRows = ({ id, images = [] }: Message): TranscriptRow[] =>
  images.map((image, index) => ({
    type: 'image',
    id: `image-${id}-${index}`,
    image,
    index,
    open: false,
  }));

type BatchOptions = {
  key: string;
  calls: ToolCall[];
  heading?: Speaker;
  folds: Folds;
  source: TranscriptSource;
  last: boolean;
};

const batchRows = ({ key, calls, heading, folds, source, last }: BatchOptions): TranscriptRow[] => {
  const { running, partial, partialThinking } = source;
  const [only] = calls;

  if (calls.length === 1 && only) {
    return [toolRow(only, folds, { heading, nested: false }), ...imageRows(only.message)];
  }

  const { working, stoppedOnFailure } = batchState(calls, {
    last,
    running,
    streaming: Boolean(partial || partialThinking),
  });

  const id = `batch-${key}`;
  const open = folds[id] ?? (working || stoppedOnFailure);

  return [
    { type: 'batch', id, heading, calls, open, working },
    ...calls.flatMap((call) => [
      ...(open ? [toolRow(call, folds, { nested: true })] : []),
      ...imageRows(call.message),
    ]),
  ];
};

const carryOnRows = ({ run }: Message, runs: readonly Run[]): TranscriptRow[] =>
  run && runs.find(({ key }) => key === run.key)?.carryOn
    ? [{ type: 'carry-on', id: `carry-on-${run.key}`, run: run.key, open: false }]
    : [];

const councilRows = (
  { id, text, council }: Message,
  { councils, branch }: TranscriptSource,
  folds: Folds,
): TranscriptRow[] | undefined =>
  council &&
  reportRows({ id, text, council }, { runs: councils, branch, folds }).map((row) =>
    row.type === 'council' ? { ...row, heading: 'council' } : row,
  );

const REPEATED: ReadonlySet<Speaker> = new Set(['user', 'agent', 'run']);

export const transcriptRows = (source: TranscriptSource, folds: Folds): TranscriptRow[] => {
  const { messages, tools, stages, runs = [] } = source;
  const items = timelineItems(messages, tools);
  let speaker: Speaker | undefined;

  const heading = (next: Speaker) => {
    if (next === speaker && !REPEATED.has(next)) return undefined;

    speaker = next;

    return next;
  };

  return items.flatMap((item, index): TranscriptRow[] => {
    if (item.type !== 'message') {
      const { key, calls } = item;
      const last = index === items.length - 1;

      return batchRows({ key, calls, heading: heading('visor'), folds, source, last });
    }

    const { message, liveTool } = item;

    if (message.role === 'tool') {
      return [
        toolRow({ message, liveTool }, folds, { heading: heading('visor'), nested: false }),
        ...imageRows(message),
      ];
    }

    const report = councilRows(message, source, folds);

    if (report) {
      heading('council');

      return report;
    }

    const id = `message-${message.id}`;

    return [
      {
        type: 'message',
        id,
        heading: heading(stageContext(message, stages) ? 'system' : speakerOf(message)),
        message,
        open: folds[id] ?? false,
      },
      ...imageRows(message),
      ...carryOnRows(message, runs),
    ];
  });
};

export const currentStop = (
  rows: readonly TranscriptRow[],
  stages: readonly TicketStage[] | undefined,
  chosen?: string,
) => {
  const stops = rows.filter((row) => opens(row, stages));

  return { stops, current: stops.find(({ id }) => id === chosen) ?? stops.at(-1) };
};

export const foldsForAll = (rows: readonly TranscriptRow[]) => {
  const calls = rows.flatMap((row) => {
    if (row.type === 'tool') return [row.id];

    return row.type === 'batch' ? [row.id, ...row.calls.map(callId)] : [];
  });

  const shown = new Set(
    rows.filter((row) => row.type !== 'message' && row.open).map(({ id }) => id),
  );

  const open = !calls.every((id) => shown.has(id));

  return Object.fromEntries(calls.map((id) => [id, open]));
};
