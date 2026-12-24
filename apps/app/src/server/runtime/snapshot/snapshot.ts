import type { Models } from '@earendil-works/pi-ai/models';
import { InboxDoc, LiveDoc } from '@earendil-works/pi-durable';
import type { ConversationId, EntryId, InboxItem, LiveState, Tx } from '@earendil-works/pi-durable';
import type { PermissionRequest } from '@visor/shared/agents/agent-access';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { LiveTool, Message, PendingMessage } from '@visor/shared/chats/transcript';
import { readSendMessage } from '@visor/shared/composer/send-notes';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import type { ShellCommand } from '@visor/shared/terminal/shell-command';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import type { WorkflowOf } from '@visor/shared/workflow/workflow-config';

import { readTurnPending, turnTools } from '~/server/antigravity/messages';
import { HandOffsDoc, visibleHandOffs } from '~/server/chats/hand-offs';
import { readClaudeArtifacts } from '~/server/claude-artifacts/documents';
import { attachClaudeArtifacts } from '~/server/claude-artifacts/extract';
import { ShellCommandDoc } from '~/server/conversation-shell/documents';
import { readTicket } from '~/server/conversations/tickets';
import { readCouncilView } from '~/server/council/view';
import { readAgentStatus } from '~/server/models/agent';
import type { ProviderUsageSelection } from '~/server/models/usage/provider-usage';
import { publicSplit, SplitDoc } from '~/server/orchestration/documents';
import { ArtifactsDoc, isOwnerMessage, TodosDoc, userText } from '~/server/workflow/documents';
import { publicAgents } from '~/server/workflow/subagents/documents';

import { durableId } from '../durable-ids';
import { readSessionUsage } from './session-usage';
import { readEntryMessages, TRANSCRIPT_PAGE } from './snapshot-messages';
import type { TranscriptOptions } from './snapshot-messages';
import type { TranscriptPage } from './transcript-page';

const PAGE = TRANSCRIPT_PAGE;

const shownMessages = async (
  tx: Tx,
  id: ConversationId,
  { entries, earlier }: Pick<TranscriptPage, 'entries' | 'earlier'>,
  knownArtifacts?: Awaited<ReturnType<typeof readClaudeArtifacts>>,
) => {
  const running: Record<string, ShellCommand> = {};
  const shown: Message[] = [];

  for (const { id: entry, messages, command } of entries) {
    shown.push(...messages);

    if (!command) continue;

    const stored = await tx.doc(ShellCommandDoc, id, command.requestId, command);
    const { task: _task, ...shell } = stored;

    // A running command's message stays as it started, so it doesn't change with every line of
    // output; that goes beside the messages until it ends.
    if (shell.status === 'running') running[String(entry)] = shell;

    shown.push({
      id: String(entry),
      role: 'user',
      text: command.command,
      shell: shell.status === 'running' ? command : shell,
    });
  }

  const known = knownArtifacts ?? (await readClaudeArtifacts(tx, id));

  return {
    messages: attachClaudeArtifacts(shown, known).messages,
    ...(earlier && entries[0] ? { earlier: true as const, before: String(entries[0].id) } : {}),
    ...(Object.keys(running).length ? { shells: running } : {}),
  };
};

type EntryRange = { pages?: number; skip?: number; before?: number };

const readMessages = async (
  tx: Tx,
  id: ConversationId,
  { pages = 1, skip = 0, before }: EntryRange,
  options: TranscriptOptions,
) => {
  const { items, next } = await tx.scanEntries(
    {
      conversationId: id,
      order: 'descending',
      ...(before === undefined ? {} : { maxEntryId: durableId<EntryId>(before - 1) }),
    },
    PAGE * pages + skip,
  );

  const entries = items
    .slice(skip)
    .toReversed()
    .map((entry) => readEntryMessages(entry, options));

  return shownMessages(tx, id, { entries, earlier: Boolean(next) });
};

export type EarlierAsk = { before: number } | { pages: number };

export const readEarlier = async (
  tx: Tx,
  id: ConversationId,
  ask: EarlierAsk,
  options: TranscriptOptions = {},
) => {
  let page = await readMessages(tx, id, 'before' in ask ? ask : { ...ask, skip: PAGE }, options);

  while ('before' in ask && !page.messages.length && page.before) {
    page = await readMessages(tx, id, { before: Number(page.before) }, options);
  }

  const { shells: _shells, ...earlier } = page;

  return earlier;
};

export const liveText = (live: Readonly<LiveState>) =>
  live.generation?.message?.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('') ?? '';

const liveTextEnded = (live: Readonly<LiveState>) => {
  const last = live.generation?.message?.content.at(-1);

  return last !== undefined && last.type !== 'text';
};

export const liveThinking = (live: Readonly<LiveState>) =>
  live.generation?.message?.content
    .flatMap((block) => (block.type === 'thinking' && !block.redacted ? [block.thinking] : []))
    .join('\n\n')
    .trim() ?? '';

const liveTranscript = (
  live: Readonly<LiveState>,
  showThinking: boolean | undefined,
): {
  partial: string;
  partialEnded?: true;
  partialThinking?: string;
  tools: LiveTool[];
  permission?: PermissionRequest;
} => {
  const running = live.tools?.filter((tool) => tool.status !== 'done') ?? [];
  // Antigravity's turn is the reply: its text streams in as one, and its steps are its tools.
  const turn = running.find((tool) => tool.name === TOOL_NAMES.antigravity);
  const pending = turn ? readTurnPending(turn.details) : undefined;
  const thinking = showThinking && !turn ? liveThinking(live) : '';
  const partial = turn ? (turn.output ?? '') : liveText(live);

  return {
    partial,
    ...(partial && !turn && liveTextEnded(live) ? { partialEnded: true as const } : {}),
    ...(thinking ? { partialThinking: thinking } : {}),
    tools: running.flatMap((tool) =>
      tool === turn
        ? turnTools(tool.details, tool.callId)
        : [{ id: tool.callId, name: tool.name, arguments: '', output: tool.output ?? '' }],
    ),
    ...(pending ? { permission: pending } : {}),
  };
};

export const readTranscript = async (
  tx: Tx,
  id: ConversationId,
  options: TranscriptOptions = {},
) => ({
  ...(await readMessages(tx, id, {}, options)),
  ...liveTranscript(await tx.doc(LiveDoc, id), options.thinking),
});

const retryAt = ({ generation }: Readonly<LiveState>) =>
  generation?.retry ? { retryAt: new Date(generation.retry.at).toISOString() } : {};

const responseActivity = async (tx: Tx, live: LiveState) => {
  const run = live.run;

  if (!run) return undefined;

  const startedAt = (await tx.task(run.taskId))?.startedAt;

  return {
    id: String(run.taskId),
    ...(startedAt ? { since: new Date(startedAt).toISOString() } : {}),
    ...retryAt(live),
  };
};

export const withLive = (
  snapshot: ConversationSnapshot,
  live: Readonly<LiveState>,
  showThinking: boolean,
): ConversationSnapshot => {
  const {
    responseActivity: activity,
    partial: _partial,
    partialEnded: _ended,
    partialThinking: _thinking,
    permission: _permission,
    ...settled
  } = snapshot;

  return {
    ...(activity
      ? {
          responseActivity: {
            id: activity.id,
            ...(activity.since ? { since: activity.since } : {}),
            ...retryAt(live),
          },
        }
      : {}),
    ...settled,
    ...liveTranscript(live, showThinking),
  };
};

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
    marked,
    page,
  }: {
    models: Models;
    workflowOf: WorkflowOf;
    contextTokens: number;
    providerUsage?: (selection?: ProviderUsageSelection) => ProviderUsageSnapshot;
    marked: (tx: Tx, ticket: Ticket) => Promise<Ticket>;
    page: TranscriptPage;
  },
): Promise<ConversationSnapshot> => {
  /* oxlint-disable react-doctor/async-parallel -- Each tx.doc read runs its own SQLite transaction on one connection, so the reads don't overlap. */
  const live = await tx.doc(LiveDoc, id);
  const claudeArtifacts = await readClaudeArtifacts(tx, id);

  const transcript = {
    ...(await shownMessages(tx, id, page, claudeArtifacts)),
    ...liveTranscript(live, page.thinking),
  };

  const questionMessages = transcript.messages.some((message) => message.shell)
    ? transcript.messages.filter((message) => !message.shell)
    : transcript.messages;

  const ticket = await marked(tx, await readTicket(tx, id, workflowOf, questionMessages));
  const inbox = await tx.doc(InboxDoc, id);
  const agents = await publicAgents(tx, id);
  const split = publicSplit(await tx.doc(SplitDoc, id), workflowOf);
  const council = await readCouncilView(tx, id);

  /* oxlint-enable react-doctor/async-parallel */

  return {
    ...(live.run ? { responseActivity: await responseActivity(tx, live) } : {}),
    agents,
    todos: (await tx.doc(TodosDoc, id)).items.map((item) => ({ ...item })),
    artifacts: (await tx.doc(ArtifactsDoc, id)).items.map((item) => ({
      ...item,
      versions: [...item.versions],
    })),
    ...(claudeArtifacts.length > 0 ? { claudeArtifacts } : {}),
    handOffs: visibleHandOffs((await tx.doc(HandOffsDoc, id)).items),
    ...(split ? { split } : {}),
    ...(council.proposal || council.runs.length ? { council } : {}),
    agent: await readAgentStatus(tx, id, models, contextTokens, providerUsage),
    ticket,
    ...transcript,
    pending: inbox.items.filter(isOwnerMessage).map(pendingMessage),
    usage: await readSessionUsage(tx, id),
  };
};
