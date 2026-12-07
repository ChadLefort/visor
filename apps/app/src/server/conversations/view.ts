import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, ConversationId, EntryId, Harness } from '@earendil-works/pi-durable';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { isChat } from '@visor/shared/types';
import type { DiffScope, Message } from '@visor/shared/types';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';

import { withArchiveMark } from '~/server/archive/archive';
import { readTicketState } from '~/server/conversations/tickets';
import { estimateActiveContext } from '~/server/models/agent';
import type { ApplicationModelState } from '~/server/models/application-models';
import { contextBurden } from '~/server/models/context-burden';
import type { UsageReader } from '~/server/models/runtime';
import type { CommitCounts } from '~/server/runtime/commits';
import { durableId } from '~/server/runtime/durable-ids';
import { directoryOrHome } from '~/server/runtime/home';
import { createCacheMissCounter } from '~/server/runtime/snapshot/session-usage';
import { readEarlier, readSnapshot } from '~/server/runtime/snapshot/snapshot';
import { entryImages } from '~/server/runtime/snapshot/snapshot-messages';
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

// The context's size is worked out from the whole transcript, so it's kept per conversation until
// a commit beyond a streaming reply's text and tool output could change it.
const contextEstimates = (commits: CommitCounts) => {
  const estimates = new Map<ConversationId, { settled: number; tokens: number }>();

  return async (conversation: Conversation) => {
    const settled = commits.settledConversations.get(conversation.id) ?? 0;
    const known = estimates.get(conversation.id);

    if (known?.settled === settled) return known.tokens;

    const tokens = estimateActiveContext(await conversation.context(context));

    estimates.set(conversation.id, { settled, tokens });

    return tokens;
  };
};

type InlineMessage = Omit<Message, 'images'> & { images?: ImageAttachment[] };

type InlineConversationSnapshot = Omit<ConversationSnapshot, 'messages'> & {
  messages: InlineMessage[];
};

const readEntryImage = async (engine: Engine, key: string, entryId: number, index: number) => {
  const conversation = await engine.conversationFor(key);
  const target = durableId<EntryId>(entryId);

  const {
    items: [entry],
  } = await conversation.entries({ minEntryId: target, maxEntryId: target }, 1, undefined, context);

  const found = entry?.id === target ? entryImages(entry)[index] : undefined;

  if (!found) return undefined;

  return new Response(Buffer.from(found.data, 'base64'), {
    headers: {
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'Content-Type': found.mimeType,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};

const createSnapshotReader = (
  { harness, root, engine, modelState, readSettings }: ConversationViewDependencies,
  usage: UsageReader,
  estimate: (conversation: Conversation) => Promise<number>,
) => {
  async function snapshot(key: string): Promise<InlineConversationSnapshot>;
  async function snapshot(
    key: string,
    options?: { imageRefs?: boolean },
  ): Promise<ConversationSnapshot>;
  async function snapshot(
    key: string,
    options?: { imageRefs?: boolean },
  ): Promise<ConversationSnapshot> {
    const conversation = await engine.conversationFor(key);
    const contextTokens = await estimate(conversation);
    const settings = await readSettings();
    const workflowOf = workflowLookup(settings);

    await modelState.whenLoaded();

    return harness.commit(
      (tx) =>
        readSnapshot(tx, conversation.id, {
          models: modelState.models,
          workflowOf,
          contextTokens,
          providerUsage: usage.read,
          archived: (read, ticket) => withArchiveMark(read, root.id, ticket),
          thinking: settings.showThinking === true,
          ...(options?.imageRefs ? { imageRefsKey: key } : {}),
        }),
      context,
    );
  }

  return snapshot;
};

export const createConversationViews = (
  dependencies: ConversationViewDependencies,
  usage: UsageReader,
  commits: CommitCounts,
) => {
  const { harness, engine, readSettings } = dependencies;
  const estimate = contextEstimates(commits);
  const readCacheMisses = createCacheMissCounter();
  const snapshot = createSnapshotReader(dependencies, usage, estimate);

  return {
    conversationId: async (key: string) => (await engine.conversationFor(key)).id,
    workingDirectory: async (key: string) => {
      const conversation = await engine.conversationFor(key);
      const ticket = await harness.commit((tx) => readTicketState(tx, conversation.id), context);

      return directoryOrHome(ticket.workspace ?? ticket.repository);
    },
    snapshot,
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
    image: (key: string, entryId: number, index: number) =>
      readEntryImage(engine, key, entryId, index),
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
