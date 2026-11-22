import type { Context } from '@earendil-works/chord/context';
import type { JsonValue } from '@earendil-works/chord/json';
import {
  type ConversationId,
  defineDoc,
  defineDocFamily,
  type DocumentReader,
  type InboxItem,
  type SubmissionId,
  type Tx,
  type UserInput,
} from '@earendil-works/pi-durable';
import type { ArtifactSummary } from '@visor/shared/artifacts';
import { RequestError } from '@visor/shared/responses';
import { SEND_ENTRY } from '@visor/shared/send-notes';
import type { ConversationTodo } from '@visor/shared/todos';
import type { PullRequest, Stage, Ticket, WorkspaceRuntime } from '@visor/shared/types';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import type { PlanningSources } from '@/server/planning/sources';

type Board = {
  tickets: Record<string, ConversationId>;
  /**
   * Where older profiles kept the Jira watcher's state and task and the chat pruner's task. Opening
   * the profile moves them to their own documents.
   */
  jira?: JsonValue;
  watcher?: string;
  pruner?: string;
};

export const BoardDoc = defineDoc<Board>({
  kind: 'sdlc.board',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ tickets: {} }),
});

/** The conversation a board key names; a key like `constructor` names none. */
export const ticketId = (
  board: { readonly tickets: Readonly<Record<string, ConversationId>> } | undefined,
  key: string,
) => (board && Object.hasOwn(board.tickets, key) ? board.tickets[key] : undefined);

/** The stage instruction the workflow hands a ticket's agent, with its stage context. */
export const WORKFLOW_ENTRY = 'durable.workflow';

/**
 * A message someone sent the conversation, waiting for the next boundary: plain user input, not a
 * stage instruction or a subagent's report. Send outcomes belong to the owner's input.
 */
export const isOwnerMessage = (item: InboxItem): item is Exclude<InboxItem, { mode: 'write' }> =>
  item.mode !== 'write' && (item.entry === undefined || item.entry.kind === SEND_ENTRY);

/** The text of a message's content, one line per text block; images are counted elsewhere. */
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
  /** Sources admitted with this run, independent of schedule edits and bounded run history. */
  planningSources?: PlanningSources;
  /** A chat a ticket's agent started: it keeps the ticket's hard rules, though not its stages. */
  guarded?: true;
  /** The push hold the owner's reply lifted, which comes back if they withdraw that reply unread. */
  releasedHold?: NonNullable<Ticket['pushHold']> & { requestId: string };
  /** A sandboxed cron's chat, or one a sandboxed chat started: its tools work in the sandbox. */
  sandboxed?: true;
  /** A chat a cron's or the heartbeat's chat started, so its cost is an automatic run's too. */
  unattended?: true;
  /**
   * A memory review's chat: its file tools write nothing, and its commands can read these folders,
   * the project and its worktrees, and change nothing in them.
   */
  readOnly?: string[];
  /** The stages the work runs through, in order, set when its first stage reports. */
  stagePlan?: Stage[];
  /** Every stage the plan was made from, in order, including the ones it left out. */
  stageOutline?: Stage[];
  /** The code comments the owner's messages carried, which are the ones the agent can resolve. */
  commentIds?: string[];
  /** Pull requests linked besides the current one, like a part in another repository. */
  linkedPulls?: PullRequest[];
  /**
   * The owner has written to it since its stages started, which choices only they make, like its
   * workflow, wait for. Other senders, like the heartbeat or a report, don't count.
   */
  ownerReplied?: true;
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
  version: 3,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ item: null }),
  migrate: (value, from) => {
    const item = value.item as
      (StoredItem & { skipReproduce?: boolean; sentNow?: string[] }) | null;

    if (item?.skipReproduce) item.stagePlan = FIXED_STAGES.filter((stage) => stage !== 'reproduce');

    // A plan from the fixed stages left the others out, which still show as skipped.
    if (from < 3 && item?.kind === 'coding' && item.stagePlan) item.stageOutline = FIXED_STAGES;

    if (item) {
      delete item.skipReproduce;
      delete item.sentNow;
    }

    return { item };
  },
});

// The managed worktree and the dev servers it runs, owned by one item.
export const WorkspaceDoc = defineDoc<{
  mode?: WorkspaceRuntime;
  /** The proxy name the CLI keeps for the worktree, fixed when it's prepared. */
  host?: string;
  sourceRepo?: string;
  workspace?: string;
  branch?: string;
  /** Where the branch left the default branch, for the "Against main" diff. */
  baseCommit?: string;
  services?: string[];
}>({
  kind: 'durable.workspace',
  version: 2,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({}),
  // Version 1 kept the old managed protocol's spec and receipts.
  migrate: (value) => {
    const spec = value.spec as
      | {
          sourceRepo?: string;
          managedRoot?: string;
          resourceId?: string;
          branch?: string;
          baseCommit?: string;
          servicePlan?: { services?: string[] };
        }
      | undefined;

    if (!spec?.sourceRepo || !spec.managedRoot || !spec.resourceId) return {};

    return {
      sourceRepo: spec.sourceRepo,
      workspace: `${spec.managedRoot}/${spec.resourceId}`,
      ...(spec.branch ? { branch: spec.branch } : {}),
      ...(spec.baseCommit ? { baseCommit: spec.baseCommit } : {}),
      services: spec.servicePlan?.services ?? [],
    };
  },
});

/** What `found` gives, or nothing when the conversation it looks for is gone; other failures throw. */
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
  migrate: (value) => ({
    ...(value.owner !== undefined ? { owner: value.owner as ConversationId } : {}),
  }),
});

/** `reminded` is the stage round whose report was last held back for open todos. */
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
  // Each version is written once.
  checkpointWhen: () => true,
  fork: 'initial',
  initial: (content) => ({ content }),
});

/** Where every version used to live, together; older artifacts are still read from it. */
export const ArtifactContentDoc = defineDoc<{ content: Record<string, string> }>({
  kind: 'durable.artifact-content',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ content: {} }),
});

export const readOwner = async (read: DocumentReader, id: ConversationId, context: Context) =>
  (await read.snapshot(ParentDoc, id, context))?.owner ?? id;

/** The conversation that owns `id`, itself or a subagent's parent, and that owner's item. */
export const readOwnedItem = async (read: DocumentReader, id: ConversationId, context: Context) => {
  const owner = await readOwner(read, id, context);
  const item = (await read.snapshot(ItemDoc, owner, context))?.item ?? undefined;

  return { owner, item };
};
