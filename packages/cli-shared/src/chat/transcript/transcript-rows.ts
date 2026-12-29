import type { CouncilRun } from '@visor/shared/agents/council';
import type { ArtifactSummary } from '@visor/shared/chats/artifacts';
import type { HandOff } from '@visor/shared/chats/hand-offs';
import { foldsThinking } from '@visor/shared/chats/thinking';
import type { TicketStage } from '@visor/shared/chats/ticket';
import type { LiveTool, Message } from '@visor/shared/chats/transcript';
import { stageContext } from '@visor/shared/transcript/conversation-messages';
import { batchState, timelineItems } from '@visor/shared/transcript/tool-batches';
import type { RunItem, ToolCall } from '@visor/shared/transcript/tool-batches';
import type { Run } from '@visor/shared/workflow/orchestration';

import { cardOpens, handOffCards, linkCards, toolCard } from '../cards/cards';
import type { Card } from '../cards/cards';
import { reportRowOpens, reportRows } from '../council/report-rows';
import type { ReportRow } from '../council/report-rows';
import type { ShownAttachment } from '../drafts/attachments';
import { quotable } from './quotable';
import { userText } from './user-text';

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
  handOffs?: readonly HandOff[];
  artifacts?: readonly ArtifactSummary[];
  quotes?: boolean;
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
    | { type: 'run'; calls: ToolCall[]; batches: string[]; open: boolean; working: boolean }
    | { type: 'attachment'; attachment: ShownAttachment; open: boolean }
    | { type: 'carry-on'; run: string; open: boolean }
    | { type: 'card'; card: Card; open: boolean }
    | ReportRow
  );

const callId = ({ message }: ToolCall) => `tool-${message.toolCallId ?? message.id}`;

const speakerOf = (message: Message): Speaker => {
  if (message.run) return 'run';

  if (message.source === 'agent') return 'agent';

  if (message.role === 'user') return 'user';

  return message.role === 'system' ? 'system' : 'visor';
};

const OWN_ROWS = ['message', 'tool', 'batch', 'run', 'attachment', 'carry-on', 'card'] as const;

type OwnRow = (typeof OWN_ROWS)[number];

export const isReportRow = (row: TranscriptRow): row is Exclude<TranscriptRow, { type: OwnRow }> =>
  !OWN_ROWS.some((type) => type === row.type);

type Stops = Pick<TranscriptSource, 'stages' | 'quotes'>;

export const messageOpens = (message: Message, stages?: readonly TicketStage[]) =>
  message.source === 'agent' ||
  (message.thinking !== undefined && foldsThinking(message.thinking)) ||
  Boolean(stageContext(message, stages)) ||
  (message.role === 'user' && userText(message.text).skill !== undefined);

export const runningCommand = (row: TranscriptRow) => {
  const shell = row.type === 'message' ? row.message.shell : undefined;

  return shell?.status === 'running' ? shell : undefined;
};

const stops = (row: TranscriptRow, { stages, quotes }: Stops) => {
  if (row.type === 'message') {
    return (
      messageOpens(row.message, stages) ||
      runningCommand(row) !== undefined ||
      (quotes === true && quotable(row.message) !== '')
    );
  }

  if (row.type === 'card') return cardOpens(row.card);

  return !isReportRow(row) || reportRowOpens(row);
};

type Folds = Record<string, boolean>;

const toolRow = (call: ToolCall, folds: Folds, place: { heading?: Speaker; nested: boolean }) => {
  const id = callId(call);

  return { type: 'tool', id, call, open: folds[id] ?? false, ...place } satisfies TranscriptRow;
};

const attachmentRows = (message: Message): TranscriptRow[] => {
  const { id, images = [], text } = message;
  const files = speakerOf(message) === 'user' ? userText(text).files : [];

  return [
    ...images.map((image, index) => ({ kind: 'image' as const, image, index })),
    ...files.map((file) => ({ kind: 'file' as const, ...file })),
  ].map((attachment, at) => ({
    type: 'attachment',
    id: `attachment-${id}-${at}`,
    attachment,
    open: false,
  }));
};

const batchId = (key: string) => `batch-${key}`;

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
    return [toolRow(only, folds, { heading, nested: false }), ...attachmentRows(only.message)];
  }

  const { working, stoppedOnFailure } = batchState(calls, {
    last,
    running,
    streaming: Boolean(partial || partialThinking),
  });

  const id = batchId(key);
  const open = folds[id] ?? (working || stoppedOnFailure);

  return [
    { type: 'batch', id, heading, calls, open, working },
    ...calls.flatMap((call) => [
      ...(open ? [toolRow(call, folds, { nested: true })] : []),
      ...attachmentRows(call.message),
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

const runRow = (
  { key, items, calls, ended }: RunItem,
  { running, partial, partialThinking }: TranscriptSource,
  folds: Folds,
  heading?: Speaker,
) => {
  const { working } = batchState(calls, {
    last: !ended,
    running,
    streaming: Boolean(partial || partialThinking),
  });

  const id = `run-${key}`;

  return {
    type: 'run',
    id,
    heading,
    calls,
    batches: items.flatMap((item) =>
      item.type === 'batch' && item.calls.length > 1 ? [batchId(item.key)] : [],
    ),
    open: folds[id] ?? false,
    working,
  } satisfies TranscriptRow;
};

type PlacedCards = ReturnType<typeof handOffCards>;

const cardRows = (cards: PlacedCards, heading?: Speaker): TranscriptRow[] =>
  cards.map((placed) => ({ type: 'card', heading, open: false, ...placed }));

const standingRows = (
  call: ToolCall,
  { artifacts = [] }: TranscriptSource,
  folds: Folds,
  heading?: Speaker,
): TranscriptRow[] => {
  const card = call.liveTool ? undefined : toolCard(call.message, artifacts);

  if (card) return cardRows([{ id: callId(call), card }], heading);

  return [
    toolRow(call, folds, { heading, nested: false }),
    ...attachmentRows(call.message),
    ...cardRows(call.liveTool ? [] : linkCards(call.message)),
  ];
};

const REPEATED: ReadonlySet<Speaker> = new Set(['user', 'agent', 'run']);

export const transcriptRows = (source: TranscriptSource, folds: Folds): TranscriptRow[] => {
  const { messages, tools, stages, runs = [], handOffs = [] } = source;
  const items = timelineItems(messages, tools);
  let speaker: Speaker | undefined;

  const heading = (next: Speaker) => {
    if (next === speaker && !REPEATED.has(next)) return undefined;

    speaker = next;

    return next;
  };

  const itemRows = (item: (typeof items)[number], last: boolean): TranscriptRow[] => {
    if (item.type === 'run') {
      const row = runRow(item, source, folds, heading('visor'));

      return [
        row,
        ...(row.open
          ? item.items.flatMap((inner, at) => itemRows(inner, last && at === item.items.length - 1))
          : []),
      ];
    }

    if (item.type === 'batch') {
      const { key, calls } = item;

      return batchRows({ key, calls, heading: heading('visor'), folds, source, last });
    }

    const { message, liveTool } = item;

    if (message.role === 'tool') {
      return standingRows({ message, liveTool }, source, folds, heading('visor'));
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
      ...attachmentRows(message),
      ...cardRows(handOffCards(message, handOffs)),
      ...carryOnRows(message, runs),
    ];
  };

  return items.flatMap((item, index) => itemRows(item, index === items.length - 1));
};

export const currentStop = (rows: readonly TranscriptRow[], source: Stops, chosen?: string) => {
  const stopped = rows.filter((row) => stops(row, source));

  return { stops: stopped, current: stopped.find(({ id }) => id === chosen) ?? stopped.at(-1) };
};

export const foldsForAll = (rows: readonly TranscriptRow[]) => {
  const calls = rows.flatMap((row) => {
    if (row.type === 'tool') return [row.id];

    if (row.type === 'run') return [row.id, ...row.batches, ...row.calls.map(callId)];

    return row.type === 'batch' ? [row.id, ...row.calls.map(callId)] : [];
  });

  const shown = new Set(
    rows.filter((row) => row.type !== 'message' && row.open).map(({ id }) => id),
  );

  const open = !calls.every((id) => shown.has(id));

  return Object.fromEntries(calls.map((id) => [id, open]));
};
