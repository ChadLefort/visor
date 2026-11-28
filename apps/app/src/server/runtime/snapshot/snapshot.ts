import type { Models } from '@earendil-works/pi-ai/models';
import {
  type ConversationId,
  InboxDoc,
  type InboxItem,
  LiveDoc,
  type LiveState,
  type Tx,
} from '@earendil-works/pi-durable';
import type { PermissionRequest } from '@visor/shared/agent-access';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { readSendMessage } from '@visor/shared/send-notes';
import type { ShellCommand } from '@visor/shared/shell-command';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import { type LiveTool, type Message, type PendingMessage, type Ticket } from '@visor/shared/types';
import type { WorkflowOf } from '@visor/shared/workflow-config';

import { readTurnPending, turnTools } from '@/server/antigravity/messages';
import { HandOffsDoc, visibleHandOffs } from '@/server/chats/hand-offs';
import { SHELL_ENTRY, ShellCommandDoc } from '@/server/conversation-shell/documents';
import { readTicket } from '@/server/conversations/tickets';
import { readCouncilView } from '@/server/council/view';
import { readAgentStatus } from '@/server/models/agent';
import type { ProviderUsageSelection } from '@/server/models/usage/provider-usage';
import { publicSplit, SplitDoc } from '@/server/orchestration/documents';
import { ArtifactsDoc, isOwnerMessage, TodosDoc, userText } from '@/server/workflow/documents';
import { AgentsDoc, agentStatus } from '@/server/workflow/subagents/documents';

import { readSessionUsage } from './session-usage';
import { snapshotMessages, TRANSCRIPT_PAGE, type TranscriptOptions } from './snapshot-messages';

const PAGE = TRANSCRIPT_PAGE;

// The messages of `pages` pages of entries before the latest `skip`, and whether any are older.
const readMessages = async (
  tx: Tx,
  id: ConversationId,
  pages: number,
  skip: number,
  options: TranscriptOptions,
) => {
  const page = await tx.scanEntries(
    { conversationId: id, order: 'descending' },
    PAGE * pages + skip,
  );

  const entries = page.items.slice(skip);
  const shells: Record<string, ShellCommand> = {};
  const running: Record<string, ShellCommand> = {};

  for (const entry of entries) {
    if (entry.kind !== SHELL_ENTRY) continue;

    const initial = entry.data as ShellCommand;
    const stored = await tx.doc(ShellCommandDoc, id, initial.requestId, initial);
    const { task: _task, ...shell } = stored;

    // A running command's message stays as it started, so it doesn't change with every line of
    // output; that goes beside the messages until it ends.
    if (shell.status === 'running') running[String(entry.id)] = shell;

    shells[String(entry.id)] = shell.status === 'running' ? initial : shell;
  }

  return {
    messages: snapshotMessages(entries, shells, options),
    ...(page.next ? { earlier: true as const } : {}),
    ...(Object.keys(running).length ? { shells: running } : {}),
  };
};

/** Older messages than the latest page shows, `pages` pages of them, for a reader scrolling up. */
export const readEarlier = async (
  tx: Tx,
  id: ConversationId,
  pages: number,
  options: TranscriptOptions = {},
) => {
  const { shells: _shells, ...earlier } = await readMessages(tx, id, pages, PAGE, options);

  return earlier;
};

/** The text of the reply streaming in, as far as it has come. */
export const liveText = (live: Readonly<LiveState>) =>
  live.generation?.message?.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('') ?? '';

// The thinking streaming in, as far as it has come; a redacted block has none to show.
const liveThinking = (live: Readonly<LiveState>) =>
  live.generation?.message?.content
    .flatMap((block) => (block.type === 'thinking' && !block.redacted ? [block.thinking] : []))
    .join('\n\n')
    .trim() ?? '';

// The latest visible messages and in-flight output of one conversation, primary or subagent.
export const readTranscript = async (
  tx: Tx,
  id: ConversationId,
  options: TranscriptOptions = {},
): Promise<{
  messages: Message[];
  earlier?: true;
  shells?: Record<string, ShellCommand>;
  partial: string;
  partialThinking?: string;
  tools: LiveTool[];
  permission?: PermissionRequest;
}> => {
  const latest = await readMessages(tx, id, 1, 0, options);
  const live = await tx.doc(LiveDoc, id);
  const running = live.tools?.filter((tool) => tool.status !== 'done') ?? [];
  // Antigravity's turn is the reply: its text streams in as one, and its steps are its tools.
  const turn = running.find((tool) => tool.name === TOOL_NAMES.antigravity);
  const pending = turn ? readTurnPending(turn.details) : undefined;
  const thinking = options.thinking && !turn ? liveThinking(live) : '';

  return {
    ...latest,
    partial: turn ? (turn.output ?? '') : liveText(live),
    ...(thinking ? { partialThinking: thinking } : {}),
    tools: running.flatMap((tool) =>
      tool === turn
        ? turnTools(tool.details, tool.callId)
        : [{ id: tool.callId, name: tool.name, arguments: '', output: tool.output ?? '' }],
    ),
    ...(pending ? { permission: pending } : {}),
  };
};

// What the turn is doing while nothing shows yet: since when, or waiting to retry.
const responseActivity = async (tx: Tx, live: LiveState) => {
  const run = live.run;

  if (!run) return undefined;

  const startedAt = (await tx.task(run.taskId))?.startedAt;
  const { generation } = live;

  return {
    id: String(run.taskId),
    ...(startedAt ? { since: new Date(startedAt).toISOString() } : {}),
    ...(generation?.retry ? { retryAt: new Date(generation.retry.at).toISOString() } : {}),
  };
};

// A message waiting for the next boundary, as the owner wrote it.
const pendingMessage = (item: Exclude<InboxItem, { mode: 'write' }>): PendingMessage => {
  const { content } = item;

  return {
    id: String(item.id),
    mode: item.mode,
    ...readSendMessage(userText(content), item.entry),
    images:
      typeof content === 'string' ? 0 : content.filter((block) => block.type === 'image').length,
  };
};

export const readSnapshot = async (
  tx: Tx,
  id: ConversationId,
  {
    models,
    workflowOf,
    contextTokens,
    providerUsage,
    archived,
    thinking,
  }: {
    models: Models;
    /** Names the ticket's stages from the workflow it follows. */
    workflowOf: WorkflowOf;
    contextTokens: number;
    providerUsage?: (selection?: ProviderUsageSelection) => ProviderUsageSnapshot;
    /** Marks the ticket archived while it is, as the dashboard no longer lists it then. */
    archived: (tx: Tx, ticket: Ticket) => Promise<Ticket>;
    /** Whether the owner turned on thinking in Settings. */
    thinking: boolean;
  },
): Promise<ConversationSnapshot> => {
  // oxlint-disable-next-line react-doctor/async-parallel -- Each tx.doc read runs its own SQLite transaction on one connection, so the reads don't overlap.
  const ticket = await archived(tx, await readTicket(tx, id, workflowOf));
  const live = await tx.doc(LiveDoc, id);
  const inbox = await tx.doc(InboxDoc, id);
  const agents = Object.values((await tx.doc(AgentsDoc, id)).agents);
  const split = publicSplit(await tx.doc(SplitDoc, id));
  const council = await readCouncilView(tx, id);

  return {
    ...(live.run ? { responseActivity: await responseActivity(tx, live) } : {}),
    agents: await Promise.all(
      agents.map(async ({ conversationId: _conversationId, call: _call, ...agent }) => ({
        ...agent,
        status: await agentStatus(tx, agent),
      })),
    ),
    todos: (await tx.doc(TodosDoc, id)).items.map((item) => ({ ...item })),
    artifacts: (await tx.doc(ArtifactsDoc, id)).items.map((item) => ({
      ...item,
      versions: [...item.versions],
    })),
    handOffs: visibleHandOffs((await tx.doc(HandOffsDoc, id)).items),
    ...(split ? { split } : {}),
    ...(council.proposal || council.runs.length ? { council } : {}),
    agent: await readAgentStatus(tx, id, models, contextTokens, providerUsage),
    ticket,
    ...(await readTranscript(tx, id, { thinking })),
    pending: inbox.items.filter(isOwnerMessage).map(pendingMessage),
    usage: await readSessionUsage(tx, id),
  };
};
