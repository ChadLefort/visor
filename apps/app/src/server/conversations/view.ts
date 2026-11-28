import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, ConversationId, Harness } from '@earendil-works/pi-durable';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import { type DiffScope, isChat } from '@visor/shared/types';
import { workflowLookup } from '@visor/shared/workflow-config';

import { withArchiveMark } from '~/server/archive/archive';
import { readTicketState } from '~/server/conversations/tickets';
import { estimateActiveContext } from '~/server/models/agent';
import { type ApplicationModelState } from '~/server/models/application-models';
import { contextBurden } from '~/server/models/context-burden';
import { type UsageReader } from '~/server/models/runtime';
import { type CommitCounts } from '~/server/runtime/commits';
import { folderOrHome } from '~/server/runtime/home';
import { createCacheMissCounter } from '~/server/runtime/snapshot/session-usage';
import { readEarlier, readSnapshot } from '~/server/runtime/snapshot/snapshot';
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

export const createConversationViews = (
  { harness, root, engine, modelState, readSettings }: ConversationViewDependencies,
  usage: UsageReader,
  commits: CommitCounts,
) => {
  const estimate = contextEstimates(commits);
  const readCacheMisses = createCacheMissCounter();

  return {
    conversationId: async (key: string) => (await engine.conversationFor(key)).id,
    // Where its shell starts: the worktree, else the project, else home, also once that folder is gone.
    workingDirectory: async (key: string) => {
      const conversation = await engine.conversationFor(key);
      const ticket = await harness.commit((tx) => readTicketState(tx, conversation.id), context);

      return folderOrHome(ticket.workspace ?? ticket.repository);
    },
    snapshot: async (key: string): Promise<ConversationSnapshot> => {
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
          }),
        context,
      );
    },
    cacheMisses: async (key: string) => {
      const conversation = await engine.conversationFor(key);

      return harness.commit((tx) => readCacheMisses(tx, conversation.id), context);
    },
    contextBurden: async (key: string) =>
      contextBurden(await (await engine.conversationFor(key)).context(context)),
    earlier: async (key: string, pages: number) => {
      const conversation = await engine.conversationFor(key);
      const thinking = (await readSettings()).showThinking === true;

      return harness.commit((tx) => readEarlier(tx, conversation.id, pages, { thinking }), context);
    },
    // The artifact as its own sandboxed page, or undefined when it doesn't exist.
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

      // A chat working in its folder diffs that checkout until it moves into a worktree, or the
      // worktree its agent made for the linked ticket.
      if (isChat(ticket) && !ticket.workspace && ticket.repository)
        return readWorkspaceDiff({ ...ticket, workspace: await workCheckout(ticket) }, scope);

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
