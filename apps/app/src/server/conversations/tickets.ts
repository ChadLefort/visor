import {
  AgentDoc,
  type ConversationId,
  InboxDoc,
  LiveDoc,
  type Tx,
} from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { RequestError } from '@visor/shared/responses';
import {
  hasFinishedResponse,
  hasStages,
  isChat,
  type Ticket,
  TICKET_KINDS,
  TicketSchema,
  type TicketStage,
  type TicketState,
} from '@visor/shared/types';
import {
  fallbackStageName,
  findStage,
  stageOutline,
  type WorkflowConfig,
  type WorkflowOf,
} from '@visor/shared/workflow-config';

import { readPending } from '~/server/antigravity/messages';
import { ownerQuestion } from '~/server/chats/turn-end';
import { readableProviderError } from '~/server/models/provider-error';
import { providerTraits } from '~/server/models/provider-traits';
import { SplitDoc } from '~/server/orchestration/documents';
import type { ConversationReuse } from '~/server/runtime/commits';
import { snapshotMessages, TRANSCRIPT_PAGE } from '~/server/runtime/snapshot/snapshot-messages';
import { ItemDoc, type StoredItem } from '~/server/workflow/documents';
import { itemWorkflow } from '~/server/workflow/item-workflow';
import { pullRequestsOf } from '~/server/workflow/pulls';
import { backgroundAgentsWorking } from '~/server/workflow/subagents/documents';

const logger = getLogger(['visor', 'snapshot']);

const namedStages = (ids: readonly string[], workflow: WorkflowConfig): TicketStage[] =>
  ids.map((id) => ({ id, name: findStage(workflow, id)?.name ?? fallbackStageName(id) }));

/**
 * The stages a client shows for the item, named as the workflow names them now: what its plan was
 * made from, or before the first stage plans it, what the workflow would plan. A general task has
 * only its first stage, and a chat none.
 */
export const itemStages = (item: StoredItem, workflow: WorkflowConfig): TicketStage[] => {
  const kind = TICKET_KINDS[item.kind].stages;

  // Work on the split lane runs through every stage of it, whatever its kind.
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
  // Parsing strips private keys at every depth and detaches the commit's nested draft objects.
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

  return { ...ticket, ...(pulls.length ? { pullRequests: pulls } : {}) };
};

// In a staged item a background subagent still working keeps it busy, though its primary is
// quiet: the stage can't end without the report. A chat's turn is over when its primary is,
// so Discord and voice post each reply as it comes.
const isIdle = async (tx: Tx, id: ConversationId, staged: boolean) => {
  const live = await tx.doc(LiveDoc, id);
  const inbox = await tx.doc(InboxDoc, id);

  return (
    !live.run &&
    !inbox.items.some((item) => item.mode !== 'write') &&
    !(staged && (await backgroundAgentsWorking(tx, id)).length)
  );
};

// As far back as the transcript reads, so a long run of subagent reports after it doesn't hide it.
const readQuestion = async (tx: Tx, id: ConversationId) => {
  const { items } = await tx.scanEntries(
    { conversationId: id, order: 'descending' },
    TRANSCRIPT_PAGE,
  );

  return ownerQuestion(snapshotMessages(items));
};

// Work that split keeps working while a run does, and waits on the owner while its proposal does,
// as a chat does while the runs it proposed wait for Start.
const splitState = async (
  tx: Tx,
  id: ConversationId,
  item: StoredItem,
): Promise<{ runsWork: boolean; proposal?: string }> => {
  if (!item.lane && !isChat(item)) return { runsWork: false };

  const split = await tx.doc(SplitDoc, id);

  return {
    runsWork: Boolean(item.lane) && split.runs.some((run) => run.state === 'working'),
    ...(split.proposal
      ? {
          proposal: `Proposed a split into ${split.proposal.lines.length} part${split.proposal.lines.length === 1 ? '' : 's'}, waiting for you to start it.`,
        }
      : {}),
  };
};

const withCompletion = async (tx: Tx, id: ConversationId, item: StoredItem) => {
  const ticket = publicTicket(item, id);

  if (!ticket) return undefined;

  const idle = await isIdle(tx, id, hasStages(ticket));
  const split = await splitState(tx, id, item);

  // A running item whose agent went quiet without reporting is waiting on the owner, unless runs
  // it started are still at work.
  if (ticket.status === 'running' && idle && !split.runsWork) ticket.status = 'waiting';

  const {
    items: [run],
  } = await tx.scanTasks({ conversationId: id, kind: 'pi.generation', order: 'descending' }, 1);

  if (run?.state.status !== 'terminal' || run.endedAt === undefined) return ticket;

  const { outcome } = run.state;
  const at = new Date(run.endedAt).toISOString();

  // A failed response leaves no message to show, so the provider's error goes on the ticket. It
  // shows even when not idle: a failed run keeps messages queued behind it, and they wait for the
  // owner's next one.
  if (outcome.status === 'failed')
    return { ...ticket, failure: { message: readableProviderError(outcome.error.message), at } };

  if (!idle || outcome.status !== 'completed') return ticket;

  const question = (await readQuestion(tx, id)) ?? split.proposal;
  const proposed = split.proposal ? { splitProposed: true as const } : {};
  const asked = question ? { ...ticket, question, ...proposed } : ticket;

  return hasFinishedResponse(ticket) ? { ...asked, completion: { id: String(run.id), at } } : asked;
};

const itemTicket = async (tx: Tx, id: ConversationId, item: StoredItem) => {
  const ticket = await withCompletion(tx, id, item);

  if (!ticket) return undefined;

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

const requireTicket = async (tx: Tx, id: ConversationId) => {
  const { item } = await tx.doc(ItemDoc, id);
  const ticket = item && (await itemTicket(tx, id, item));

  if (!item || !ticket) throw new RequestError('not-found', 'Ticket not found.');

  return { item, ticket };
};

/** The ticket's state, for Visor's own checks, like whether it's running. */
export const readTicketState = async (tx: Tx, id: ConversationId): Promise<TicketState> =>
  (await requireTicket(tx, id)).ticket;

/** The ticket as a client sees it, its stages named by the workflow it follows. */
export const readTicket = async (
  tx: Tx,
  id: ConversationId,
  workflowOf: WorkflowOf,
): Promise<Ticket> => {
  const { item, ticket } = await requireTicket(tx, id);

  return { ...ticket, stages: itemStages(item, itemWorkflow(workflowOf, item)) };
};

/** Several tickets' states. Board entries from before the current item format are skipped. */
export const readTicketStates = async (tx: Tx, entries: Record<string, ConversationId>) => {
  const tickets: TicketState[] = [];

  for (const id of Object.values(entries)) {
    const { item } = await tx.doc(ItemDoc, id);
    const ticket = item && (await itemTicket(tx, id, item));

    if (ticket) tickets.push(ticket);
  }

  return tickets;
};

// Board entries from before the current item format have no item document and are skipped.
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
