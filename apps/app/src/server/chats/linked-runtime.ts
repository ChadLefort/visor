import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { LINK_REPORT_PATH } from '@visor/shared/link';

import { setArchived } from '@/server/archive/archive';
import { createHandOffs } from '@/server/chats/hand-offs';
import {
  createLinkedChats,
  createLinkedReportTask,
  LinkedReportsDoc,
} from '@/server/chats/linked-chats';
import { createLinkedFrom } from '@/server/chats/linked-from';
import { projectFolders } from '@/server/chats/projects';
import { type ChatTurnReader, waitForIdleChat } from '@/server/chats/read-turn';
import { createRemoteChats } from '@/server/chats/remote-chats';
import { checkoutOf } from '@/server/chats/repository-identity';
import { type StartChat } from '@/server/chats/start-chat-tool';
import { type Targets } from '@/server/chats/targets-section';
import { ownerTickets } from '@/server/dashboard/board';
import { createInstanceStatus } from '@/server/instances/status';
import type { LinkService } from '@/server/link/service';
import { modelOption } from '@/server/models/agent';
import { type ApplicationModelState } from '@/server/models/application-models';
import { chosenAgentSettings } from '@/server/models/ticket-agent-settings';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { ensureTask } from '@/server/runtime/harness';
import type { Engine } from '@/server/workflow/engine';

const context = BACKGROUND_CONTEXT;

type LinkedChatDependencies = FeatureContext & {
  engine: () => Engine;
  link: () => LinkService;
};

// Chats agents hand between linked instances: started here for another, or there for this one.
export const createLinkedChatServices = (
  { late, modelState }: { late: LinkedChatDependencies; modelState: ApplicationModelState },
  startChat: StartChat,
  readTurn: ChatTurnReader,
) => {
  const linkedReportTask = createLinkedReportTask({
    readTurn,
    waitForIdle: (...wait) => waitForIdleChat(late.engine(), ...wait),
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
    projectFor: async (repository) =>
      checkoutOf(await projectFolders(late.harness(), late.root(), context), repository),
    track: (input) =>
      late.root().commit(async (tx) => {
        const { tracked } = await tx.doc(LinkedReportsDoc, late.root().id);
        const stored = tracked[input.chat];

        // One whose watcher ended, as when a report was refused, is watched again when carried on.
        if (stored === true) return;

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
    targets: createTargets(late, modelState),
    startChatOn: linkedChats.startOn,
  };
};

// The other linked instances, and whether each answers, with the models this one can run.
const createTargets = (
  late: LinkedChatDependencies,
  modelState: ApplicationModelState,
): Targets => {
  const others = async () => {
    const view = late.link().view();

    return view.linked ? view.members.filter((member) => member.url !== view.self) : [];
  };

  const status = createInstanceStatus(others);

  return async () => {
    await modelState.initialize();

    const [instances, online, models] = await Promise.all([
      others(),
      status.all(),
      modelState.availableModels(),
    ]);

    return {
      instances: instances.map(({ name, url }) => ({ name, online: online[url] === true })),
      models: models.map((model) => ({
        model: `${model.provider}/${model.id}`,
        name: model.name,
        thinkingLevels: modelOption(model).thinkingLevels,
      })),
    };
  };
};
