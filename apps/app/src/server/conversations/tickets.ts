import { AgentDoc, InboxDoc, LiveDoc } from '@earendil-works/pi-durable';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { hasFinishedResponse, TICKET_KINDS, TicketSchema } from '@visor/shared/chats/ticket';
import type { Ticket, TicketStage, TicketState } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import { ticketDescription } from '@visor/shared/jira/ticket-description';
import { RequestError } from '@visor/shared/responses';
import { fallbackStageName, findStage, stageOutline } from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig, WorkflowOf } from '@visor/shared/workflow/workflow-config';

import { readPending } from '~/server/antigravity/messages';
import { ownerQuestion, pendingQuestion } from '~/server/chats/turn-end';
import { councilTasks, orphanedRuns } from '~/server/council/coordinator';
import { CouncilDoc } from '~/server/council/documents';
import { readableProviderError } from '~/server/models/provider-error';
import { providerTraits } from '~/server/models/provider-traits';
import { signInRefused } from '~/server/models/refusal';
import { SplitDoc } from '~/server/orchestration/documents';
import type { ConversationReuse } from '~/server/runtime/commits';
import {
  messageIdOf,
  snapshotMessages,
  TRANSCRIPT_PAGE,
} from '~/server/runtime/snapshot/snapshot-messages';
import { ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { itemWorkflow } from '~/server/workflow/item-workflow';
import { pullRequestsOf } from '~/server/workflow/pulls';
import { AgentsDoc, backgroundAgentsWorking } from '~/server/workflow/subagents/documents';

import { ownerWaitWords } from './owner-wait';

const logger = getLogger(['visor', 'snapshot']);

const namedStages = (ids: readonly string[], workflow: WorkflowConfig): TicketStage[] =>
  ids.map((id) => ({ id, name: findStage(workflow, id)?.name ?? fallbackStageName(id) }));

const itemStages = (item: StoredItem, workflow: WorkflowConfig): TicketStage[] => {
  const kind = TICKET_KINDS[item.kind].stages;

  const ids =
    kind === 'all' || item.lane
      ? (item.stageOutline ??
        item.stagePlan ??
        stageOutline(workflow, item.stage, item.lane ?? 'here'))
      : kind === 'first'
        ? [item.stage]
        : [];

  return namedStages(ids, workflow);
};

const publicTicket = (stored: StoredItem, id: ConversationId): TicketState | undefined => {
  const result = TicketSchema.safeParse({
    ...stored,
    stages: [],
    ...(stored.sourceRepo ? { repository: stored.sourceRepo } : {}),
    conversationId: String(stored.conversationId),
    pullRequests: stored.linkedPulls,
  });

  if (!result.success) {
    logger.warning('Skipping invalid ticket {ticketId} at {paths}', {
      ticketId: typeof stored.key === 'string' ? stored.key : String(id),
      paths: result.error.issues.map((issue) => issue.path),
    });

    return undefined;
  }

  const { pullRequests: linkedPulls, stages: _stages, ...ticket } = result.data;
  const pulls = pullRequestsOf({ ...ticket, linkedPulls });
  const { text, raw } = ticketDescription(ticket.description);

  return {
    ...ticket,
    description: text,
    ...(raw ? { descriptionDocument: raw } : {}),
    ...(pulls.length ? { pullRequests: pulls } : {}),
  };
};

export const readIdle = async (tx: Tx, id: ConversationId) => {
  // oxlint-disable-next-line visor/comments
  // Pi Durable's `tx.doc` creates missing docs on read; opening `AgentsDoc` before short-circuiting
  // initializes it during `admit` instead of committing on the first idle dashboard read.
  const [live, inbox, { agents }] = await Promise.all([
    tx.doc(LiveDoc, id),
    tx.doc(InboxDoc, id),
    tx.doc(AgentsDoc, id),
  ]);

  if (live.run) return { primary: false, all: false, quiet: false };

  const agentsWork =
    Object.keys(agents).length > 0 && (await backgroundAgentsWorking(tx, id)).length > 0;

  const quiet = !agentsWork && !(await councilTasks(tx, id)).length;
  const primary = inbox.items.every((item) => item.mode === 'write');

  return { primary, all: primary && quiet, quiet };
};

const TAIL_SCAN = 16;

export const readMessages = async (tx: Tx, id: ConversationId) => {
  const tail = await tx.scanEntries({ conversationId: id, order: 'descending' }, TAIL_SCAN);
  const recent = snapshotMessages(tail.items);

  if (
    tail.items.length < TAIL_SCAN ||
    recent.some((message) => message.role === 'user' && message.source !== 'agent')
  ) {
    return recent;
  }

  const { items } = await tx.scanEntries(
    { conversationId: id, order: 'descending' },
    TRANSCRIPT_PAGE,
  );

  return snapshotMessages(items);
};

export const readOwnerWait = async (tx: Tx, id: ConversationId) => {
  const { item } = await tx.doc(ItemDoc, id);

  if (!item) return undefined;

  const { proposal: split } = await tx.doc(SplitDoc, id);
  const { proposal, runs } = await tx.doc(CouncilDoc, id);
  const orphaned = await orphanedRuns(tx, runs);

  const undecided = runs.findLast(
    (run) => run.phase === 'decide' && (run.decision?.state !== 'running' || orphaned.has(run.id)),
  );

  return ownerWaitWords({
    status: item.status,
    splitParts: split?.lines.length,
    proposedCouncil: proposal?.council,
    undecidedCouncil: undecided?.council,
  });
};

const splitState = async (tx: Tx, id: ConversationId, item: StoredItem) => {
  const waits = await readOwnerWait(tx, id);
  const { runs, proposal } = await tx.doc(SplitDoc, id);

  return {
    waits,
    runsWork: Boolean(item.lane) && runs.some((run) => run.state === 'working'),
    proposed: Boolean(proposal),
  };
};

const withCompletion = async (
  tx: Tx,
  id: ConversationId,
  item: StoredItem,
  messages?: Message[],
) => {
  const shown = publicTicket(item, id);

  if (!shown) return undefined;

  const idle = await readIdle(tx, id);
  const split = await splitState(tx, id, item);

  if (shown.status === 'running' && idle.all && !split.runsWork) shown.status = 'waiting';

  const {
    items: [run],
  } = await tx.scanTasks({ conversationId: id, kind: 'pi.generation', order: 'descending' }, 1);

  if (run?.state.status !== 'terminal' || run.endedAt === undefined) return shown;

  const { outcome } = run.state;
  const at = new Date(run.endedAt).toISOString();
  const ended = { id: String(run.id), at };
  const ticket = { ...shown, ended };

  // A failed response leaves no message to show, so the provider's error goes on the ticket. It
  // shows even when not idle: a failed run keeps messages queued behind it, and they wait for the
  // owner's next one.
  if (outcome.status === 'failed') {
    const left = ticket.status === 'running' && idle.quiet && !split.runsWork;
    const { message } = outcome.error;

    return {
      ...ticket,
      ...(left ? { status: 'waiting' as const } : {}),
      failure: {
        message: readableProviderError(message),
        at,
        ...(signInRefused(message) ? { signIn: true as const } : {}),
      },
    };
  }

  if (!idle.primary || outcome.status !== 'completed') return ticket;

  if (!idle.all) {
    const question = pendingQuestion(messages ?? (await readMessages(tx, id)))?.question;

    if (!question) return ticket;

    const waiting = ticket.status === 'running' && !split.runsWork;

    return { ...ticket, question, ...(waiting ? { status: 'waiting' as const } : {}) };
  }

  const question =
    ownerQuestion(messages ?? (await readMessages(tx, id)), item.dismissedReplies) ?? split.waits;

  const proposed = split.proposed ? { splitProposed: true as const } : {};
  const asked = question ? { ...ticket, question, ...proposed } : ticket;

  return hasFinishedResponse(ticket) ? { ...asked, completion: ended } : asked;
};

const heardOf = async (tx: Tx, id: ConversationId, { linkedAsks }: StoredItem) => {
  if (!linkedAsks) return {};

  const sent = await Promise.all(
    linkedAsks.map(async (ask) => ({ ask, submission: await tx.submissionByRequest(id, ask) })),
  );

  const read = sent.flatMap(({ ask, submission }) =>
    submission && submission.status !== 'queued' ? [{ ask, entry: submission.entry }] : [],
  );

  return {
    heard: read.map(({ ask }) => ask),
    asks: read.flatMap(({ entry }) => (entry ? [messageIdOf(entry)] : [])),
  };
};

const itemTicket = async (tx: Tx, id: ConversationId, item: StoredItem, messages?: Message[]) => {
  const read = await withCompletion(tx, id, item, messages);

  if (!read) return undefined;

  const ticket = { ...read, ...(await heardOf(tx, id, item)) };

  const provider = (await tx.doc(AgentDoc, id)).model?.provider;

  if (!provider) return ticket;

  // A provider that is the agent asks the owner in the middle of its turn, which the chat shows as
  // waiting on them.
  const asking =
    providerTraits(provider).turnTool && ticket.status === 'running'
      ? readPending(
          ((await tx.doc(LiveDoc, id)).tools ?? []).filter((tool) => tool.status !== 'done'),
        )
      : undefined;

  return asking
    ? { ...ticket, provider, status: 'waiting' as const, question: asking.title }
    : { ...ticket, provider };
};

const requireTicket = async (tx: Tx, id: ConversationId, messages?: Message[]) => {
  const { item } = await tx.doc(ItemDoc, id);
  const ticket = item && (await itemTicket(tx, id, item, messages));

  if (!item || !ticket) throw new RequestError('not-found', 'Ticket not found.');

  return { item, ticket };
};

export const readTicketState = async (tx: Tx, id: ConversationId): Promise<TicketState> =>
  (await requireTicket(tx, id)).ticket;

export const readTicket = async (
  tx: Tx,
  id: ConversationId,
  workflowOf: WorkflowOf,
  messages?: Message[],
): Promise<Ticket> => {
  const { item, ticket } = await requireTicket(tx, id, messages);

  return { ...ticket, stages: itemStages(item, itemWorkflow(workflowOf, item)) };
};

export const readTicketStates = async (tx: Tx, entries: Record<string, ConversationId>) => {
  const tickets: TicketState[] = [];

  for (const id of Object.values(entries)) {
    const { item } = await tx.doc(ItemDoc, id);
    const ticket = item && (await itemTicket(tx, id, item));

    if (ticket) tickets.push(ticket);
  }

  return tickets;
};

// `reuse` holds tickets whose conversations haven't changed since they were read; their stages
// take their workflow's names again, which may have changed meanwhile.
export const readTickets = async (
  tx: Tx,
  entries: Record<string, ConversationId>,
  workflowOf: WorkflowOf,
  reuse?: ConversationReuse<Ticket>,
) => {
  const tickets: Ticket[] = [];

  for (const id of Object.values(entries)) {
    const kept = reuse?.get(id);

    if (kept) {
      tickets.push({
        ...kept,
        stages: namedStages(
          kept.stages.map((stage) => stage.id),
          itemWorkflow(workflowOf, kept),
        ),
      });
      continue;
    }

    const { item } = await tx.doc(ItemDoc, id);

    if (!item) continue;

    const state = await itemTicket(tx, id, item);

    if (!state) continue;

    const ticket = { ...state, stages: itemStages(item, itemWorkflow(workflowOf, item)) };

    reuse?.set(id, ticket);
    tickets.push(ticket);
  }

  return tickets;
};
