import {
  mcpToolParts,
  SAVED_TOOLS,
  toolDisplayInfo,
  toolKind,
} from '@visor/shared/tools/tool-catalog';
import type { LiveTool, Message } from '@visor/shared/types';
import * as z from 'zod/mini';

import { finishedAttachment } from './tool-details';

export type ToolCall = { message: Message; liveTool?: LiveTool };

export const TOOL_BATCH = 'data-tool-batch';

type TimelineItem =
  | { type: 'message'; message: Message; liveTool?: LiveTool; index: number }
  | { type: 'batch'; key: string; calls: ToolCall[] };

// Live tools start before their call reaches the transcript, so they need a message of their own.
const liveMessage = (tool: LiveTool): Message => ({
  id: tool.id,
  role: 'tool',
  text: '',
  toolCallId: tool.id,
  toolName: tool.name,
  toolArguments: tool.arguments,
  toolPhase: 'call',
});

const ActionSchema = z.object({ action: z.string() });

const actionOf = (message: Message) => {
  const saved = SAVED_TOOLS.get(message.toolName ?? '')?.action;

  if (saved) return saved;

  try {
    return ActionSchema.safeParse(JSON.parse(message.toolArguments ?? '')).data?.action;
  } catch {
    return undefined;
  }
};

const actionStandsAlone = (actions: readonly string[] | undefined, message: Message) => {
  const action = actions && actionOf(message);

  return Boolean(action && actions.includes(action));
};

export const standsAlone = (message: Message) => {
  const info = toolDisplayInfo(message.toolName ?? '');

  return (
    info?.standalone ||
    actionStandsAlone(info?.standaloneActions, message) ||
    Boolean(message.images?.length) ||
    finishedAttachment(message)
  );
};

export const timelineItems = (messages: Message[], tools: LiveTool[]) => {
  const live = new Map(tools.map((tool) => [tool.id, tool]));
  const shown = new Set(messages.map((message) => message.toolCallId));
  const started = tools.filter((tool) => !shown.has(tool.id)).map(liveMessage);
  const items: TimelineItem[] = [];

  for (const [index, message] of [...messages, ...started].entries()) {
    // Its replies show as buttons above the composer instead; a refused call shows like any failure.
    if (toolDisplayInfo(message.toolName ?? '')?.hidden && !message.error) continue;

    const liveTool = message.toolPhase === 'call' ? live.get(message.toolCallId ?? '') : undefined;

    const last = items.at(-1);

    if (message.role !== 'tool' || standsAlone(message)) {
      items.push({ type: 'message', message, liveTool, index });
    } else if (last?.type === 'batch') last.calls.push({ message, liveTool });
    else {
      items.push({
        type: 'batch',
        // A live tool's id is its call's, so the batch survives the call reaching the transcript.
        key: message.toolCallId ?? message.id,
        calls: [{ message, liveTool }],
      });
    }
  }

  return items;
};

type BatchTurn = { last: boolean; running: boolean; streaming: boolean };

/**
 * Only the batch Visor is working in stays open by itself, along with a turn's last batch when it
 * ended on a failure, since that's probably why Visor stopped.
 */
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

  return server ? `used ${server}` : (toolDisplayInfo(name)?.batch ?? 'tool');
};

/** A finished batch in a line, like "Searched the web · read 2 files". */
export const batchSummary = (calls: ToolCall[]) => {
  const totals = new Map<string, number>();

  for (const { message } of calls) {
    const group = groupOf(message.toolName ?? '');

    totals.set(group, (totals.get(group) ?? 0) + 1);
  }

  const summary = [...totals].map(([group, total]) => PHRASES[group]?.(total) ?? group).join(' · ');

  return summary.charAt(0).toUpperCase() + summary.slice(1);
};

export const batchKinds = (calls: ToolCall[]) => [
  ...new Set(calls.map(({ message }) => toolKind(message.toolName ?? ''))),
];

/** What the batch shows while Visor is in it, like "Working · 3 done". */
export const workingSummary = (calls: ToolCall[]) => {
  const done = calls.filter(
    ({ message, liveTool }) => !liveTool && message.toolPhase !== 'call',
  ).length;

  return done ? `Working · ${done} done` : 'Working';
};
