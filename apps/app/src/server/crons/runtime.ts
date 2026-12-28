import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { mentionInstances } from '@visor/shared/composer/mentions';

import { archiveWhenFinished } from '~/server/archive/archive';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { noteContinuedRun } from '~/server/automation/gate';
import type { AutomaticRunGate } from '~/server/automation/gate';
import { createChatStarter, parseNewChat } from '~/server/chats/actions';
import { readProjectDirectories } from '~/server/chats/projects';
import type { ChatTurnReader } from '~/server/chats/read-turn';
import type { StartChat } from '~/server/chats/start-chat-tool';
import { createCronActions } from '~/server/crons/actions';
import { createCronChatStarter } from '~/server/crons/chat';
import type { ResolveCronContext } from '~/server/crons/chat';
import { createCronRunChats } from '~/server/crons/run-chats';
import { createCronTask } from '~/server/crons/task';
import type { StartCronChat } from '~/server/crons/task';
import { conversationState } from '~/server/dashboard/board';
import type { DiscordService } from '~/server/discord/service';
import type { LinkService } from '~/server/link/service';
import type { ApplicationModelState } from '~/server/models/application-models';
import { chosenAgentSettings } from '~/server/models/ticket-agent-settings';
import type { UnattendedAgent } from '~/server/models/unattended-model';
import { createPlanningActions } from '~/server/planning/actions';
import { createPlanningContext } from '~/server/planning/context';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { Scripts } from '~/server/scripts/scripts';
import type { ReadSettings } from '~/server/settings/repository';
import { refusedForVm, requireModelForVm } from '~/server/vm-models/offers';
import type { VmVisors } from '~/server/vm-visors/service';
import type { Engine } from '~/server/workflow/engine';

const context = BACKGROUND_CONTEXT;

type ScheduledChatDependencies = {
  late: FeatureContext & {
    engine: () => Engine;
    discord: () => Pick<DiscordService, 'deliver'>;
    link: () => Pick<LinkService, 'view'>;
    vmVisors: () => Pick<VmVisors, 'crons' | 'stateOf'>;
  };
  scripts: Scripts;
  readSettings: ReadSettings;
  profileAgents: string;
  modelState: ApplicationModelState;
  agent: UnattendedAgent;
  owner?: OwnerPrincipal;
  now?: () => number;
};

type CronChatParts = {
  projects: () => Promise<string[]>;
  readTurn: ChatTurnReader;
  resolveContext: ResolveCronContext;
};

const createCronChats = (
  { late, now = Date.now, modelState, scripts, agent }: ScheduledChatDependencies,
  parts: CronChatParts,
) => {
  const store = { harness: late.harness, root: late.root, context };

  const cronRunChats = createCronRunChats({
    engine: late.engine,
    archiveWhenFinished: (chat, follow) => archiveWhenFinished(store, chat, follow),
    noteContinuedRun: (chat) => noteContinuedRun({ ...store, now }, chat),
  });

  const start = createCronChatStarter({
    ...parts,
    here: cronRunChats,
    inVms: () => late.vmVisors().crons,
    defaultAgent: () => modelState.initialAgentSettings(),
    refusedForVm: (model) => refusedForVm(modelState, model),
    scripts,
    agent,
    deliver: (chat, home) => late.discord().deliver(chat, home),
  });

  const startCronChat: StartCronChat = (cron, chat, run) =>
    start(cron, chat, run).catch(async (error: unknown) => {
      await late.vmVisors().crons.untilQuit(run.signal);

      throw error;
    });

  return {
    cronRunChats,
    startCronChat,
    dropChat: (chat: string) => late.vmVisors().crons.drop(chat),
    chatState: async (chat: string) =>
      (await late.vmVisors().stateOf(chat)) ?? conversationState(store, chat),
  };
};

export const createScheduledChats = (
  dependencies: ScheduledChatDependencies,
  readTurn: ChatTurnReader,
  gate: AutomaticRunGate,
) => {
  const { late } = dependencies;
  const planning = createPlanningContext({ harness: late.harness, root: late.root, context });

  const planningActions = createPlanningActions({
    harness: late.harness,
    root: late.root,
    owner: dependencies.owner,
    context,
  });

  const projects = readProjectDirectories(late);

  const cronChats = createCronChats(dependencies, {
    projects,
    readTurn,
    resolveContext: planning.resolveCron,
  });

  const { startCronChat, dropChat, chatState } = cronChats;

  const cronTask = createCronTask({ startChat: startCronChat, dropChat, gate, chatState });

  const startAgentChat = createChatStarter({
    engine: late.engine,
    settings: dependencies.readSettings,
    profileAgents: dependencies.profileAgents,
    projects,
    owner: dependencies.owner,
    linkAdmittedChat: planningActions.linkAdmittedChat,
    mentionInstances: () => mentionInstances(late.link().view()),
  });

  const startChat: StartChat = async ({ asides, said, ...input }, limits, model, key) => {
    return startAgentChat(
      {
        ...parseNewChat(
          model
            ? { ...input, agent: await chosenAgentSettings(dependencies.modelState, model) }
            : input,
        ),
        ...(asides ? { asides } : {}),
        ...(said ? { said } : {}),
      },
      undefined,
      'agent',
      limits,
      key,
    );
  };

  const crons = createCronActions({
    harness: late.harness,
    root: late.root,
    task: cronTask,
    requireModelForVm: (model) => requireModelForVm(dependencies.modelState, model),
    startChat: startCronChat,
    owner: dependencies.owner,
    now: dependencies.now ?? Date.now,
    chatState,
    gate,
    scripts: dependencies.scripts,
    context,
  });

  return { ...cronChats, cronTask, startChat, crons, planning, planningActions };
};
