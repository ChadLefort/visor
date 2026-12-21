import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, ConversationId, Harness, LiveState } from '@earendil-works/pi-durable';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { isChat } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import type { DiffScope } from '@visor/shared/git/diff-scopes';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';

import { withArchiveMark } from '~/server/archive/archive';
import { readEntryImage } from '~/server/conversations/entry-image';
import { readTicketState } from '~/server/conversations/tickets';
import { estimateActiveContext } from '~/server/models/agent';
import type { ApplicationModelState } from '~/server/models/application-models';
import { contextBurden } from '~/server/models/context-burden';
import { providerTraits } from '~/server/models/provider-traits';
import type { UsageReader } from '~/server/models/runtime';
import { withCompletionViewIn } from '~/server/notices/cleared';
import type { CommitCounts } from '~/server/runtime/commits';
import { directoryOrHome } from '~/server/runtime/home';
import { createCacheMissCounter } from '~/server/runtime/snapshot/session-usage';
import { readEarlier, readSnapshot, withLive } from '~/server/runtime/snapshot/snapshot';
import type { ReadSettings } from '~/server/settings/repository';
import { artifactResponse, readArtifact, removeArtifacts } from '~/server/workflow/artifacts';
import { WorkspaceDoc } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';
import { readWorkspaceDiff, workCheckout } from '~/server/workspaces/diff';

const context = BACKGROUND_CONTEXT;

type ConversationViewDependencies = {
  harness: Harness;
  root: Conversation;
  engine: Engine;
  modelState: Pick<ApplicationModelState, 'models' | 'whenLoaded'>;
  readSettings: ReadSettings;
};

const contextEstimates = (commits: CommitCounts) => {
  const estimates = new Map<ConversationId, { entries: number; tokens: number }>();

  return async (conversation: Conversation) => {
    const entries = commits.entryConversations.get(conversation.id) ?? 0;
    const known = estimates.get(conversation.id);

    if (known?.entries === entries) return known.tokens;

    const tokens = await estimateActiveContext(await conversation.context(context));

    estimates.set(conversation.id, { entries, tokens });

    return tokens;
  };
};

type InlineMessage = Omit<Message, 'images'> & { images?: ImageAttachment[] };

type InlineConversationSnapshot = Omit<ConversationSnapshot, 'messages'> & {
  messages: InlineMessage[];
};

type SnapshotOptions = { imageRefs?: boolean };

const createSnapshotReader = (
  { harness, root, engine, modelState, readSettings }: ConversationViewDependencies,
  usage: UsageReader,
  estimate: (conversation: Conversation) => Promise<number>,
) => {
  const read = async (key: string, options?: SnapshotOptions) => {
    const conversation = await engine.conversationFor(key);
    const contextTokens = await estimate(conversation);
    const settings = await readSettings();
    const workflowOf = workflowLookup(settings);
    const thinking = settings.showThinking === true;

    await modelState.whenLoaded();

    const value = await harness.commit(
      (tx) =>
        readSnapshot(tx, conversation.id, {
          models: modelState.models,
          workflowOf,
          contextTokens,
          providerUsage: usage.read,
          marked: async (read, ticket) =>
            withCompletionViewIn(read, root.id, await withArchiveMark(read, root.id, ticket)),
          thinking,
          ...(options?.imageRefs ? { imageRefsKey: key } : {}),
        }),
      context,
    );

    return { value, thinking };
  };

  async function snapshot(key: string): Promise<InlineConversationSnapshot>;
  async function snapshot(key: string, options?: SnapshotOptions): Promise<ConversationSnapshot>;
  async function snapshot(key: string, options?: SnapshotOptions): Promise<ConversationSnapshot> {
    return (await read(key, options)).value;
  }

  return { read, snapshot };
};

// oxlint-disable-next-line visor/comments -- usage and settings change outside Pi Durable commits
// Usage and settings live outside the Harness, so a stream reads them again at least this often.
const FOLLOW_REUSE_MS = 5000;

type Held = { settled: number; at: number; value: ConversationSnapshot; thinking: boolean };

const reusable = (held: Held, settled: number, live: Readonly<LiveState>) =>
  held.settled === settled &&
  Date.now() - held.at < FOLLOW_REUSE_MS &&
  (live.run ? String(live.run.taskId) : undefined) === held.value.responseActivity?.id &&
  // oxlint-disable-next-line visor/comments -- a turn-tool provider asks through live tools
  // A provider that is the agent asks the owner through its live tools, which its ticket shows.
  !providerTraits(held.value.ticket.provider).turnTool;

const createFollower =
  (
    read: ReturnType<typeof createSnapshotReader>['read'],
    commits: CommitCounts,
    root: ConversationId,
  ) =>
  (key: string, id: ConversationId, options?: SnapshotOptions) => {
    let held: Held | undefined;

    const settled = () =>
      (commits.settledConversations.get(id) ?? 0) + (commits.settledConversations.get(root) ?? 0);

    return async (live: Readonly<LiveState> | undefined): Promise<ConversationSnapshot> => {
      const before = settled();

      if (held && live && reusable(held, before, live)) {
        return withLive(held.value, live, held.thinking);
      }

      const { value, thinking } = await read(key, options);

      held = { settled: before, at: Date.now(), value, thinking };

      return value;
    };
  };

export const createConversationViews = (
  dependencies: ConversationViewDependencies,
  usage: UsageReader,
  commits: CommitCounts,
) => {
  const { harness, engine, readSettings } = dependencies;
  const estimate = contextEstimates(commits);
  const readCacheMisses = createCacheMissCounter();
  const { read, snapshot } = createSnapshotReader(dependencies, usage, estimate);

  return {
    conversationId: async (key: string) => (await engine.conversationFor(key)).id,
    workingDirectory: async (key: string) => {
      const conversation = await engine.conversationFor(key);
      const ticket = await harness.commit((tx) => readTicketState(tx, conversation.id), context);

      return directoryOrHome(ticket.workspace ?? ticket.repository);
    },
    snapshot,
    follow: createFollower(read, commits, dependencies.root.id),
    cacheMisses: async (key: string) => {
      const conversation = await engine.conversationFor(key);

      return harness.commit((tx) => readCacheMisses(tx, conversation.id), context);
    },
    contextBurden: async (key: string) =>
      contextBurden(await (await engine.conversationFor(key)).context(context)),
    earlier: async (key: string, pages: number, options?: { imageRefs?: boolean }) => {
      const conversation = await engine.conversationFor(key);
      const thinking = (await readSettings()).showThinking === true;

      return harness.commit(
        (tx) =>
          readEarlier(tx, conversation.id, pages, {
            thinking,
            ...(options?.imageRefs ? { imageRefsKey: key } : {}),
          }),
        context,
      );
    },
    image: async (key: string, entryId: number, index: number) =>
      readEntryImage(await engine.conversationFor(key), entryId, index, context),
    artifact: async (key: string, id: string, version?: number) => {
      const conversation = await engine.conversationFor(key);
      const found = await readArtifact(harness, conversation.id, id, version, context);

      if (!found) return undefined;

      const { instances = [] } = await readSettings();

      return artifactResponse(
        found,
        instances.map((instance) => instance.url),
      );
    },
    deleteArtifact: async (key: string, id: string) => {
      const conversation = await engine.conversationFor(key);

      return harness.commit((tx) => removeArtifacts(tx, conversation.id, id), context);
    },
    diffForTicket: async (key: string, scope: DiffScope) => {
      const conversation = await engine.conversationFor(key);
      const ticket = await harness.commit((tx) => readTicketState(tx, conversation.id), context);
      const workspace = await harness.snapshot(WorkspaceDoc, conversation.id, context);

      if (isChat(ticket) && !ticket.workspace && ticket.repository) {
        return readWorkspaceDiff({ ...ticket, workspace: await workCheckout(ticket) }, scope);
      }

      return readWorkspaceDiff(ticket, scope, workspace?.baseCommit);
    },
    checkout: async (key: string) => {
      const conversation = await engine.conversationFor(key);

      return workCheckout(
        await harness.commit((tx) => readTicketState(tx, conversation.id), context),
      );
    },
  };
};
