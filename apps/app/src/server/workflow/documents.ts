import type { Context } from '@earendil-works/chord/context';
import { defineDoc, defineDocFamily } from '@earendil-works/pi-durable';
import type {
  ConversationId,
  DocumentReader,
  InboxItem,
  SubmissionId,
  Tx,
  UserInput,
} from '@earendil-works/pi-durable';
import type { ArtifactSummary } from '@visor/shared/chats/artifacts';
import type { PullRequest, Stage, Ticket, WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { SEND_ENTRY } from '@visor/shared/composer/send-notes';
import { RequestError } from '@visor/shared/responses';
import type { ConversationTodo } from '@visor/shared/todos/todos';
import * as z from 'zod/mini';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import type { PlanningSources } from '~/server/planning/sources';
import { durableId } from '~/server/runtime/durable-ids';

type Board = {
  tickets: Record<string, ConversationId>;
};

export const BoardDoc = defineDoc<Board>({
  kind: 'sdlc.board',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ tickets: {} }),
});

export const ticketId = (
  board: { readonly tickets: Readonly<Record<string, ConversationId>> } | undefined,
  key: string,
) => (board && Object.hasOwn(board.tickets, key) ? board.tickets[key] : undefined);

export const WORKFLOW_ENTRY = 'durable.workflow';

export const isOwnerMessage = (item: InboxItem): item is Exclude<InboxItem, { mode: 'write' }> =>
  item.mode !== 'write' && (item.entry === undefined || item.entry.kind === SEND_ENTRY);

export const userText = (content: UserInput) =>
  typeof content === 'string'
    ? content
    : content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');

// Anthropic refuses an empty text block, so text with no words adds none.
export const textBlocks = (text: string) => (text.trim() ? [{ type: 'text' as const, text }] : []);

export type StoredItem = Omit<Ticket, 'conversationId' | 'pullRequests' | 'stages'> & {
  conversationId: ConversationId;
  owner: OwnerPrincipal;
  sourceRepo?: string;
  planningSources?: PlanningSources;
  guarded?: true;
  releasedHold?: NonNullable<Ticket['pushHold']> & { requestId: string };
  sandboxed?: true;
  vm?: string;
  unattended?: true;
  readOnly?: string[];
  stagePlan?: Stage[];
  stageOutline?: Stage[];
  commentIds?: string[];
  linkedPulls?: PullRequest[];
  ownerReplied?: string;
  cronAsked?: string;
  councilAwaitsWorktree?: string;
  permission?: { command: string };
};

// The stages every item ran through before the owner could edit them. Items stored then were all
// planned from these.
const FIXED_STAGES = [
  'research',
  'branch',
  'reproduce',
  'implement',
  'validate',
  'review',
  'publish',
  'babysit',
];

export const ItemDoc = defineDoc<{ item: StoredItem | null }>({
  kind: 'durable.item',
  version: 4,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ item: null }),
  migrate: (value, from) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- pi-durable hands migrate the stored JSON and wants the doc's type back, and StoredItem has no schema to parse it with.
    const item = value.item as
      | (Omit<StoredItem, 'workspaceRuntime'> & {
          workspaceRuntime?: StoredItem['workspaceRuntime'] | 'container';
          container?: unknown;
          skipReproduce?: boolean;
          sentNow?: string[];
        })
      | null;

    if (item?.skipReproduce) item.stagePlan = FIXED_STAGES.filter((stage) => stage !== 'reproduce');

    // A plan from the fixed stages left the others out, which still show as skipped.
    if (from < 3 && item?.kind === 'coding' && item.stagePlan) item.stageOutline = FIXED_STAGES;

    if (!item) return { item: null };

    const { workspaceRuntime, container, skipReproduce, sentNow, ...kept } = item;

    return {
      item: {
        ...kept,
        ...(workspaceRuntime && workspaceRuntime !== 'container' ? { workspaceRuntime } : {}),
      },
    };
  },
});

const filled = z.string().check(z.minLength(1));

const OldWorkspaceSpecSchema = z.object({
  sourceRepo: filled,
  managedRoot: filled,
  resourceId: filled,
  branch: z.catch(z.optional(z.string()), undefined),
  baseCommit: z.catch(z.optional(z.string()), undefined),
  servicePlan: z.catch(
    z.optional(z.object({ services: z.optional(z.array(z.string())) })),
    undefined,
  ),
});

export const WorkspaceDoc = defineDoc<{
  mode?: WorkspaceRuntime;
  sourceRepo?: string;
  workspace?: string;
  branch?: string;
  baseCommit?: string;
  services?: string[];
}>({
  kind: 'durable.workspace',
  version: 3,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({}),
  // Version 1 kept the old managed protocol's spec and receipts.
  migrate: (value, from) => {
    if (from > 1) {
      const { mode, ...kept } = value;

      return mode === 'container' ? kept : value;
    }

    const parsed = OldWorkspaceSpecSchema.safeParse(value.spec);

    if (!parsed.success) return {};

    const spec = parsed.data;

    return {
      sourceRepo: spec.sourceRepo,
      workspace: `${spec.managedRoot}/${spec.resourceId}`,
      ...(spec.branch ? { branch: spec.branch } : {}),
      ...(spec.baseCommit ? { baseCommit: spec.baseCommit } : {}),
      services: spec.servicePlan?.services ?? [],
    };
  },
});

export const unlessGone = <T>(found: Promise<T>) =>
  found.catch((error: unknown) => {
    if (error instanceof RequestError && error.code === 'not-found') return undefined;

    throw error;
  });

export const requireItem = async (tx: Tx, id: ConversationId) => {
  const { item } = await tx.doc(ItemDoc, id);

  if (!item) throw new RequestError('not-found', 'Ticket not found.');

  return item;
};

export const spendOwnersWord = async (tx: Tx, id: ConversationId) => {
  const { item } = await tx.doc(ItemDoc, id);

  if (!item) return;

  delete item.ownerReplied;
  delete item.cronAsked;
};

export const markChanged = async (tx: Tx, id: ConversationId) => {
  const { item } = await tx.doc(ItemDoc, id);

  if (item) item.updatedAt = new Date().toISOString();
};

/**
 * Follows the owner's reply that lifted the item's push hold when it leaves the inbox unread: sent
 * on as `requestId`, or withdrawn, which puts the hold back since nothing was reviewed. Reads before
 * it writes, so call it before the commit's first write.
 */
export const releaseHoldTo = async (
  tx: Tx,
  item: StoredItem,
  { withdrawn, requestId }: { withdrawn: SubmissionId[]; requestId?: string },
) => {
  const released = item.releasedHold;
  const reply = released && (await tx.submissionByRequest(item.conversationId, released.requestId));

  if (!released || !reply || !withdrawn.includes(reply.id)) return;

  if (requestId) {
    released.requestId = requestId;

    return;
  }

  item.pushHold = { pull: released.pull, since: released.since };
  delete item.releasedHold;
};

export const ParentDoc = defineDoc<{ owner?: ConversationId }>({
  kind: 'durable.parent',
  version: 2,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({}),
  migrate: (value) =>
    typeof value.owner === 'number' ? { owner: durableId<ConversationId>(value.owner) } : {},
});

export const TodosDoc = defineDoc<{
  items: ConversationTodo[];
  reminded?: string;
  /** The highest owner todo number given out, so one cleared away is never reused. */
  ownerTodos?: number;
}>({
  kind: 'durable.todos',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ items: [] }),
});

// Artifacts belong to the item's conversation. Summaries ride along in every snapshot, so the
// content, which can be large, lives in its own document, one per `id@version`.
export const ArtifactsDoc = defineDoc<{ items: ArtifactSummary[] }>({
  kind: 'durable.artifacts',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ items: [] }),
});

export const ArtifactVersionDoc = defineDocFamily<{ content: string }, string>({
  kind: 'durable.artifact-version',
  family: true,
  version: 1,
  scope: 'conversation',
  history: 'latest',
  checkpointWhen: () => true,
  fork: 'initial',
  initial: (content) => ({ content }),
});

export const readOwner = async (read: DocumentReader, id: ConversationId, context: Context) =>
  (await read.snapshot(ParentDoc, id, context))?.owner ?? id;

export const readOwnedItem = async (read: DocumentReader, id: ConversationId, context: Context) => {
  const owner = await readOwner(read, id, context);
  const item = (await read.snapshot(ItemDoc, owner, context))?.item ?? undefined;

  return { owner, item };
};
