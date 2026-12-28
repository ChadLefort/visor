import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, Harness, Tx } from '@earendil-works/pi-durable';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { isChat } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import type { DiffScope } from '@visor/shared/git/diff-scopes';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';

import { withArchiveMark } from '~/server/archive/archive';
import { createPromiseCache } from '~/server/cache/promises';
import { readEntryImage } from '~/server/conversations/entry-image';
import { createFollower } from '~/server/conversations/follower';
import type { SnapshotOptions, SnapshotRead } from '~/server/conversations/follower';
import { readTicketState } from '~/server/conversations/tickets';
import { estimateActiveContext, loadContextCounter } from '~/server/models/agent';
import type { ApplicationModelState } from '~/server/models/application-models';
import { contextBurden } from '~/server/models/context-burden';
import type { UsageReader } from '~/server/models/runtime';
import { withCompletionViewIn } from '~/server/notices/cleared';
import type { CommitCounts } from '~/server/runtime/commits';
import { directoryOrHome } from '~/server/runtime/home';
import { createCacheMissCounter } from '~/server/runtime/snapshot/session-usage';
import { readEarlier, readSnapshot } from '~/server/runtime/snapshot/snapshot';
import type { EarlierAsk } from '~/server/runtime/snapshot/snapshot';
import { readTranscriptPage } from '~/server/runtime/snapshot/transcript-page';
import type { TranscriptPage } from '~/server/runtime/snapshot/transcript-page';
import type { ReadSettings, SettingsRepository } from '~/server/settings/repository';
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
  options: { settings: Pick<SettingsRepository, 'appearance'> };
};

const KEPT_ESTIMATES = 256;

const contextEstimates = () => {
  const estimates = createPromiseCache<string, number>({
    maxEntries: KEPT_ESTIMATES,
    lastGood: true,
  });

  const keyOf = ({ id }: Conversation, { newest }: TranscriptPage) => `${id}:${newest}`;

  return {
    known: (conversation: Conversation, page: TranscriptPage) =>
      page.contextTokens ?? estimates.last(keyOf(conversation, page))?.value,
    read: (conversation: Conversation, page: TranscriptPage) =>
      estimates.read(keyOf(conversation, page), async () =>
        estimateActiveContext(await conversation.context(context)),
      ),
  };
};

type InlineMessage = Omit<Message, 'images'> & { images?: ImageAttachment[] };

type InlineConversationSnapshot = Omit<ConversationSnapshot, 'messages'> & {
  messages: InlineMessage[];
};

const createSnapshotReader = (
  { harness, root, engine, modelState, readSettings }: ConversationViewDependencies,
  usage: UsageReader,
) => {
  const estimates = contextEstimates();

  const read = async (
    key: string,
    options?: SnapshotOptions,
    kept?: TranscriptPage,
  ): Promise<SnapshotRead> => {
    const conversation = await engine.conversationFor(key);
    const settings = await readSettings();
    const workflowOf = workflowLookup(settings);
    const count = await loadContextCounter();

    await modelState.whenLoaded();

    const pageOf = (tx: Tx, from?: TranscriptPage) =>
      readTranscriptPage(
        tx,
        conversation.id,
        {
          count,
          thinking: settings.showThinking === true,
          ...(options?.imageRefs ? { imageRefsKey: key } : {}),
        },
        from,
      );

    const valueOf = (tx: Tx, page: TranscriptPage, contextTokens: number) =>
      readSnapshot(tx, conversation.id, {
        models: modelState.models,
        workflowOf,
        contextTokens,
        providerUsage: usage.read,
        marked: async (read, ticket) =>
          withCompletionViewIn(read, root.id, await withArchiveMark(read, root.id, ticket)),
        page,
      });

    const { page: first, value } = await harness.commit(async (tx) => {
      const page = await pageOf(tx, kept);
      const contextTokens = estimates.known(conversation, page);

      return {
        page,
        value: contextTokens === undefined ? undefined : await valueOf(tx, page, contextTokens),
      };
    }, context);

    if (value) return { page: first, value };

    // oxlint-disable-next-line visor/comments -- Pi Durable runs one commit at a time
    // The whole context is read between two commits, since inside one it would wait for itself.
    const estimated = await estimates.read(conversation, first);

    return harness.commit(async (tx) => {
      const page = await pageOf(tx, first);

      return { page, value: await valueOf(tx, page, page.contextTokens ?? estimated) };
    }, context);
  };

  async function snapshot(key: string): Promise<InlineConversationSnapshot>;
  async function snapshot(key: string, options?: SnapshotOptions): Promise<ConversationSnapshot>;
  async function snapshot(key: string, options?: SnapshotOptions): Promise<ConversationSnapshot> {
    return (await read(key, options)).value;
  }

  return { read, snapshot };
};

export const createConversationViews = (
  dependencies: ConversationViewDependencies,
  usage: UsageReader,
  commits: CommitCounts,
) => {
  const { harness, engine, readSettings, options } = dependencies;
  const readCacheMisses = createCacheMissCounter();
  const { read, snapshot } = createSnapshotReader(dependencies, usage);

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
    earlier: async (key: string, ask: EarlierAsk, options?: { imageRefs?: boolean }) => {
      const conversation = await engine.conversationFor(key);
      const thinking = (await readSettings()).showThinking === true;

      return harness.commit(
        (tx) =>
          readEarlier(tx, conversation.id, ask, {
            thinking,
            ...(options?.imageRefs ? { imageRefsKey: key } : {}),
          }),
        context,
      );
    },
    image: async (key: string, entryId: number, index: number) =>
      readEntryImage(await engine.conversationFor(key), entryId, index, context),
    artifact: async (key: string, id: string, version?: number, inline?: boolean) => {
      const conversation = await engine.conversationFor(key);
      const found = await readArtifact(harness, conversation.id, id, version, context);

      if (!found) return undefined;

      const { instances = [] } = await readSettings();

      return artifactResponse(found, {
        instances: instances.map((instance) => instance.url),
        appearance: await options.settings.appearance.read(),
        inline,
      });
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
