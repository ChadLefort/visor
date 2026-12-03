import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { LINK_REPORT_PATH } from '@visor/shared/link/link';

import { setArchived } from '~/server/archive/archive';
import { createHandOffs } from '~/server/chats/hand-offs';
import {
  createLinkedChats,
  createLinkedReportTask,
  LinkedReportsDoc,
} from '~/server/chats/linked-chats';
import { createLinkedFrom } from '~/server/chats/linked-from';
import { createTargets } from '~/server/chats/linked-targets';
import type { InstancesFor } from '~/server/chats/linked-targets';
import { checkoutFor } from '~/server/chats/projects';
import { idleChatWait } from '~/server/chats/read-turn';
import type { ChatTurnReader } from '~/server/chats/read-turn';
import { createRemoteChats } from '~/server/chats/remote-chats';
import type { StartChat } from '~/server/chats/start-chat-tool';
import { ownerTickets } from '~/server/dashboard/board';
import type { LinkService } from '~/server/link/service';
import type { ApplicationModelState } from '~/server/models/application-models';
import { chosenAgentSettings } from '~/server/models/ticket-agent-settings';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { ensureTask } from '~/server/runtime/harness';
import type { Engine } from '~/server/workflow/engine';

const context = BACKGROUND_CONTEXT;

type LinkedChatDependencies = FeatureContext & {
  engine: () => Engine;
  link: () => LinkService;
};

export const createLinkedChatServices = (
  {
    late,
    modelState,
    instancesFor,
  }: {
    late: LinkedChatDependencies;
    modelState: ApplicationModelState;
    instancesFor: InstancesFor;
  },
  startChat: StartChat,
  readTurn: ChatTurnReader,
) => {
  const linkedReportTask = createLinkedReportTask({
    readTurn,
    waitForIdle: idleChatWait(late.engine),
    send: (url, report) => late.link().ask(url, LINK_REPORT_PATH, report),
  });

  const conversationFor = (key: string) => late.engine().conversationFor(key);

  const remoteChats = createRemoteChats({
    conversationFor,
    harness: late.harness,
    other: (url) => late.link().other(url),
    ask: (...request) => late.link().ask(...request),
    context,
  });

  const linkedFrom = createLinkedFrom({
    conversationFor,
    tickets: (keys) => ownerTickets(late, keys),
    settingsFor: (model) => chosenAgentSettings(modelState, model),
    unarchive: (key) => setArchived(late, { key, archived: false }),
    context,
  });

  const linkedChats = createLinkedChats({
    link: late.link,
    start: startChat,
    projectFor: (repository) => checkoutFor(late, repository),
    track: (input) =>
      late.root().commit(async (tx) => {
        const { tracked } = await tx.doc(LinkedReportsDoc, late.root().id);
        const stored = tracked[input.chat];

        const started = await ensureTask(tx, stored, linkedReportTask, input);

        if (started) tracked[input.chat] = started;
      }, context),
    // Only a report that wakes the agent starts a turn; the rest join its context for later.
    deliver: async (key, { content, requestId, entry, wake }) => {
      const conversation = await late.engine().conversationFor(key);

      await conversation.submit(
        wake
          ? { type: 'input', whenBusy: 'followUp', content, requestId, entry }
          : {
              type: 'write',
              requestId,
              entry: { ...entry, model: [{ role: 'user', content, timestamp: Date.now() }] },
            },
        context,
      );
    },
    from: linkedFrom,
    remote: remoteChats,
  });

  const handOffs = createHandOffs({
    startOn: linkedChats.startOn,
    instance: (url) => late.link().other(url),
    conversationFor,
    context,
  });

  return {
    linkedReportTask,
    linkedChats,
    remoteChats,
    handOffs,
    targets: createTargets({ link: late.link, modelState, instancesFor }),
    startChatOn: linkedChats.startOn,
  };
};
