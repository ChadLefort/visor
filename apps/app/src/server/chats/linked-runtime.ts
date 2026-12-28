import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { LINK_REPORT_PATH } from '@visor/shared/link/link';
import { machineOf, vmAt } from '@visor/shared/link/vm-address';
import type { ModelChoice } from '@visor/shared/models/model-options';

import { setArchived } from '~/server/archive/archive';
import { createHandOffs } from '~/server/chats/hand-offs';
import type { InstanceRoute } from '~/server/chats/instance-route';
import {
  createLinkedChats,
  createLinkedReportTask,
  LinkedReportsDoc,
} from '~/server/chats/linked-chats';
import type { LinkedChatsOptions, LinkedReportInput } from '~/server/chats/linked-chats';
import { createLinkedFrom } from '~/server/chats/linked-from';
import { createTargets } from '~/server/chats/linked-targets';
import type { InstancesFor } from '~/server/chats/linked-targets';
import { checkoutFor } from '~/server/chats/projects';
import { idleChatWait } from '~/server/chats/read-turn';
import type { ChatTurnReader, IdleChatWait } from '~/server/chats/read-turn';
import { createRemoteChats } from '~/server/chats/remote-chats';
import type { StartChat } from '~/server/chats/start-chat-tool';
import { createVmChatFor } from '~/server/chats/vm-chats';
import { ownerTickets } from '~/server/dashboard/board';
import type { LinkService } from '~/server/link/service';
import type { ApplicationModelState } from '~/server/models/application-models';
import { chosenAgentSettings } from '~/server/models/ticket-agent-settings';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { ensureTask } from '~/server/runtime/harness';
import { requireModelForVm } from '~/server/vm-models/offers';
import type { VmVisors } from '~/server/vm-visors/service';
import type { Engine } from '~/server/workflow/engine';

const context = BACKGROUND_CONTEXT;

type LinkedChatDependencies = FeatureContext & {
  engine: () => Engine;
  link: () => LinkService;
  vmVisors: () => VmVisors;
};

export const createChatTurns = (
  late: Pick<LinkedChatDependencies, 'engine' | 'harness' | 'vmVisors'>,
  readTurn: ChatTurnReader,
) => {
  const vmVisors = () => late.vmVisors();
  const idleHere = idleChatWait(late);

  return {
    readTurn: async (chat: string, known?: string) =>
      (await vmVisors().holds(chat)) ? vmVisors().linked.readTurn(chat, known) : readTurn(chat),
    waitForIdle: async (...wait: Parameters<IdleChatWait>) =>
      ((await vmVisors().holds(wait[0])) ? vmVisors().linked.waitForIdle : idleHere)(...wait),
  };
};

const createLinkedReports = (
  late: LinkedChatDependencies,
  route: InstanceRoute,
  readTurn: ChatTurnReader,
) => {
  const vmVisors = () => late.vmVisors();

  const linkedReportTask = createLinkedReportTask({
    ...createChatTurns(late, readTurn),
    isVmGone: (vm) => vmVisors().linked.vms.isGone(vm),
    isVmMissing: (vm, readsAgain) => {
      const { isMissing, isStillMissing } = vmVisors().linked.vms;

      return readsAgain ? isStillMissing(vm) : isMissing(vm);
    },
    send: (url, report) => route.ask(url, LINK_REPORT_PATH, report),
  });

  const track = (input: LinkedReportInput) =>
    late.root().commit(async (tx) => {
      const { tracked } = await tx.doc(LinkedReportsDoc, late.root().id);
      const stored = tracked[input.chat];

      const started = await ensureTask(tx, stored, linkedReportTask, input);

      if (started) tracked[input.chat] = started;
    }, context);

  return { linkedReportTask, track };
};

const deliverIn =
  (late: LinkedChatDependencies): LinkedChatsOptions['deliver'] =>
  async (key, { content, requestId, entry, wake }) => {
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
  };

export const createLinkedChatServices = (
  {
    late,
    modelState,
    instancesFor,
    route,
  }: {
    late: LinkedChatDependencies;
    modelState: ApplicationModelState;
    instancesFor: InstancesFor;
    route: InstanceRoute;
  },
  startChat: StartChat,
  readTurn: ChatTurnReader,
) => {
  const vmVisors = () => late.vmVisors();

  const { linkedReportTask, track } = createLinkedReports(late, route, readTurn);
  const conversationFor = (key: string) => late.engine().conversationFor(key);

  const remoteChats = createRemoteChats({
    conversationFor,
    harness: late.harness,
    other: route.other,
    ask: route.ask,
    isAway: (url) => late.link().isAway(machineOf(url)),
    context,
  });

  const settingsFor = (model: ModelChoice) => chosenAgentSettings(modelState, model);

  const linkedFrom = createLinkedFrom({
    conversationFor,
    tickets: (keys) => ownerTickets(late, keys),
    vmTickets: (keys) => vmVisors().linked.tickets(keys),
    settingsFor,
    unarchive: (key) => setArchived(late, { key, archived: false }),
    context,
  });

  const projectFor = (repository: string) => checkoutFor(late, repository);

  const vmChatFor = createVmChatFor({
    vmVisors,
    projectFor,
    settingsFor,
    requireModelForVm: (model) => requireModelForVm(modelState, model),
    track,
  });

  const linkedChats = createLinkedChats({
    link: () => route,
    start: startChat,
    projectFor,
    track,
    deliver: deliverIn(late),
    from: linkedFrom,
    remote: remoteChats,
  });

  const handOffs = createHandOffs({
    startOn: linkedChats.startOn,
    instance: route.other,
    conversationFor,
    context,
  });

  return {
    linkedReportTask,
    linkedChats,
    vmChatFor,
    carryOnLinked: linkedFrom.send,
    remoteChats,
    handOffs,
    targets: createTargets({
      link: late.link,
      listed: () => {
        void vmVisors().linked.vms.load();

        const all = late.link().view().vms ?? [];

        const namesOf = (inVms: boolean) =>
          all.filter(({ url }) => Boolean(vmAt(url)) === inVms).map(({ name }) => name);

        return { places: namesOf(false), vms: namesOf(true) };
      },
      modelState,
      instancesFor,
    }),
    startChatOn: linkedChats.startOn,
  };
};
