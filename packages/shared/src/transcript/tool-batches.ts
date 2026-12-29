import type { LiveTool, Message } from '../chats/transcript';
import { lastReply } from '../chats/turn';
import {
  callAction,
  hiddenCall,
  mcpToolParts,
  TOOL_NAMES,
  toolInfo,
  toolKind,
} from '../tools/tool-catalog';
import { callArguments, finishedAttachment } from './tool-details';

export type ToolCall = { message: Message; liveTool?: LiveTool };

type ShownItem =
  | { type: 'message'; message: Message; liveTool?: LiveTool; index: number }
  | { type: 'batch'; key: string; calls: ToolCall[] };

export type RunItem = {
  type: 'run';
  key: string;
  items: ShownItem[];
  calls: ToolCall[];
  ended: boolean;
};

type TimelineItem = ShownItem | RunItem;

const liveMessage = (tool: LiveTool): Message => ({
  id: tool.id,
  role: 'tool',
  text: '',
  toolCallId: tool.id,
  toolName: tool.name,
  toolArguments: tool.arguments,
  toolPhase: 'call',
});

const actionStandsAlone = (actions: readonly string[] | undefined, args: string | undefined) => {
  const action = actions && callAction(args);

  return Boolean(action && actions.includes(action));
};

export const standsAlone = (message: Message, callArguments?: string) => {
  const info = toolInfo(message.toolName ?? '');
  const args = callArguments ?? message.toolArguments;

  return (
    (info?.standalone && !hiddenCall(message.toolName ?? '', message.toolArguments)) ||
    actionStandsAlone(info?.standaloneActions, args) ||
    Boolean(message.images?.length) ||
    Boolean(message.artifacts?.length) ||
    finishedAttachment(message, args)
  );
};

const callsIn = (items: readonly ShownItem[]) =>
  items.flatMap((item): ToolCall[] => {
    if (item.type === 'batch') return item.calls;

    const { message, liveTool } = item;

    return message.role === 'tool' ? [{ message, liveTool }] : [];
  });

const startsTurn = (item: ShownItem) =>
  item.type === 'message' &&
  item.message.role === 'user' &&
  !item.message.source &&
  !item.message.shell;

type CallArguments = ReturnType<typeof callArguments>;

export const toolStaysWithReport = (message: Message, callArguments?: string) =>
  message.toolName === TOOL_NAMES.generate_image ||
  standsAlone({ ...message, images: undefined }, callArguments);

const staysWithReport = (item: ShownItem, called: CallArguments) => {
  if (item.type === 'batch') return false;

  const { message } = item;

  if (message.role === 'tool') {
    return toolStaysWithReport(message, called.get(message.toolCallId ?? ''));
  }

  return Boolean(message.shell) || (message.role === 'system' && Boolean(message.error));
};

const foldRun = (
  key: string,
  turn: ShownItem[],
  ended: boolean,
  called: CallArguments,
): TimelineItem[] => {
  const reply = lastReply(turn.flatMap((item) => (item.type === 'message' ? [item.message] : [])));
  const report = turn.find((item) => item.type === 'message' && item.message === reply);
  const kept = turn.filter((item) => item !== report && staysWithReport(item, called));
  const items = turn.filter((item) => item !== report && !kept.includes(item));

  return [
    { type: 'run', key, items, calls: callsIn(items), ended },
    ...(report ? [report] : []),
    ...kept,
  ];
};

const withFoldedRuns = (items: ShownItem[], called: CallArguments) => {
  const starts = items.flatMap((item, index) => (startsTurn(item) ? [index] : []));
  const [first = items.length] = starts;

  return [
    ...items.slice(0, first),
    ...starts.flatMap((start, at): TimelineItem[] => {
      const end = starts[at + 1];
      const turn = items.slice(start, end);
      const [asked] = turn;

      return asked?.type === 'message' && asked.message.reportOnly
        ? foldRun(asked.message.id, turn, end !== undefined, called)
        : turn;
    }),
  ];
};

export const timelineItems = (messages: Message[], tools: LiveTool[]): TimelineItem[] => {
  const live = new Map(tools.map((tool) => [tool.id, tool]));
  const shown = new Set(messages.map((message) => message.toolCallId));
  const started = tools.filter((tool) => !shown.has(tool.id)).map(liveMessage);
  const called = callArguments(messages);
  const items: ShownItem[] = [];

  for (const [index, message] of [...messages, ...started].entries()) {
    if (hiddenCall(message.toolName ?? '', message.toolArguments) && !message.error) continue;

    const liveTool = message.toolPhase === 'call' ? live.get(message.toolCallId ?? '') : undefined;

    const last = items.at(-1);

    if (message.role !== 'tool' || standsAlone(message, called.get(message.toolCallId ?? ''))) {
      items.push({ type: 'message', message, liveTool, index });
    } else if (last?.type === 'batch') last.calls.push({ message, liveTool });
    else {
      items.push({
        type: 'batch',
        key: message.toolCallId ?? message.id,
        calls: [{ message, liveTool }],
      });
    }
  }

  return withFoldedRuns(items, called);
};

type BatchTurn = { last: boolean; running: boolean; streaming: boolean };

export const batchState = (calls: ToolCall[], { last, running, streaming }: BatchTurn) => ({
  working: last && (calls.some((call) => call.liveTool) || (running && !streaming)),
  stoppedOnFailure: last && !running && !streaming && Boolean(calls.at(-1)?.message.error),
});

const count = (one: string, many: (total: number) => string) => (total: number) =>
  total === 1 ? one : many(total);

const PHRASES: Record<string, (total: number) => string> = {
  read: count('read a file', (total) => `read ${total} files`),
  edit: count('edited a file', (total) => `edited ${total} files`),
  write: count('wrote a file', (total) => `wrote ${total} files`),
  command: count('ran a command', (total) => `ran ${total} commands`),
  search: count('searched the web', (total) => `searched the web ${total} times`),
  page: count('read a web page', (total) => `read ${total} web pages`),
  browser: () => 'used the browser',
  image: count('generated an image', (total) => `generated ${total} images`),
  agent: count('started an agent', (total) => `started ${total} agents`),
  tool: count('used a tool', (total) => `used ${total} tools`),
};

const groupOf = (name: string) => {
  const server = mcpToolParts(name)?.server;

  return server ? `used ${server}` : (toolInfo(name)?.batch ?? 'tool');
};

export const batchSummary = (calls: ToolCall[]) => {
  const totals = new Map<string, number>();

  for (const { message } of calls) {
    const group = groupOf(message.toolName ?? '');

    totals.set(group, (totals.get(group) ?? 0) + 1);
  }

  const summary = [...totals].map(([group, total]) => PHRASES[group]?.(total) ?? group).join(' · ');

  return summary.charAt(0).toUpperCase() + summary.slice(1);
};

export const RUN_STEPS = 'Prompt and steps';

export const batchKinds = (calls: ToolCall[]) => [
  ...new Set(calls.map(({ message }) => toolKind(message.toolName ?? ''))),
];

export const workingSummary = (calls: ToolCall[]) => {
  const done = calls.filter(
    ({ message, liveTool }) => !liveTool && message.toolPhase !== 'call',
  ).length;

  return done ? `Working · ${done} done` : 'Working';
};
