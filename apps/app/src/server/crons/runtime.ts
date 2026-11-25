import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { INTERACTIVE_ONLY, interactiveOnly } from '@visor/shared/agent-turn';
import { mentionInstances } from '@visor/shared/mentions';
import { WorkflowControlError } from '@visor/shared/responses';

import { archiveWhenFinished } from '@/server/archive/archive';
import type { OwnerPrincipal } from '@/server/auth/principal';
import { type AutomaticRunGate, noteContinuedRun } from '@/server/automation/gate';
import { createChatStarter, parseNewChat } from '@/server/chats/actions';
import { readProjectFolders } from '@/server/chats/projects';
import type { ChatTurnReader } from '@/server/chats/read-turn';
import { type StartChat } from '@/server/chats/start-chat-tool';
import { createCronActions } from '@/server/crons/actions';
import { createCronChatStarter } from '@/server/crons/chat';
import { createCronTask } from '@/server/crons/task';
import { conversationState } from '@/server/dashboard/board';
import { type DiscordService } from '@/server/discord/service';
import { type LinkService } from '@/server/link/service';
import { type ApplicationModelState } from '@/server/models/application-models';
import { chosenAgentSettings } from '@/server/models/ticket-agent-settings';
import { type UnattendedAgent } from '@/server/models/unattended-model';
import { createPlanningActions } from '@/server/planning/actions';
import { createPlanningContext } from '@/server/planning/context';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { type Scripts } from '@/server/scripts/scripts';
import { type ReadSettings } from '@/server/settings/repository';
import { type Engine } from '@/server/workflow/engine';

const context = BACKGROUND_CONTEXT;

type ScheduledChatDependencies = {
  late: FeatureContext & {
    engine: () => Engine;
    discord: () => Pick<DiscordService, 'deliver'>;
    link: () => Pick<LinkService, 'view'>;
  };
  scripts: Scripts;
  readSettings: ReadSettings;
  /** The `agents` folder in Visor's profile. */
  profileAgents: string;
  modelState: ApplicationModelState;
  agent: UnattendedAgent;
  owner?: OwnerPrincipal;
  now?: () => number;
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

  const projects = readProjectFolders(late);

  const startCronChat = createCronChatStarter({
    engine: late.engine,
    projects,
    scripts: dependencies.scripts,
    agent: dependencies.agent,
    resolveContext: planning.resolveCron,
    readTurn,
    deliver: (chat, home) => late.discord().deliver(chat, home),
    archiveWhenFinished: (chat, follow) =>
      archiveWhenFinished({ harness: late.harness, root: late.root, context }, chat, follow),
    noteContinuedRun: (chat) =>
      noteContinuedRun(
        { harness: late.harness, root: late.root, context, now: dependencies.now ?? Date.now },
        chat,
      ),
  });

  const chatState = (chat: string) =>
    conversationState({ harness: late.harness, root: late.root, context }, chat);

  const cronTask = createCronTask({ startChat: startCronChat, gate, chatState });

  const startAgentChat = createChatStarter({
    engine: late.engine,
    settings: dependencies.readSettings,
    profileAgents: dependencies.profileAgents,
    projects,
    owner: dependencies.owner,
    linkAdmittedChat: planningActions.linkAdmittedChat,
    mentionInstances: () => mentionInstances(late.link().view()),
  });

  const startChat: StartChat = async ({ asides, ...input }, limits, model, key) => {
    // An agent's prompt never goes to a model that only answers the owner.
    if (model && interactiveOnly(model.provider))
      throw new WorkflowControlError('invalid-request', INTERACTIVE_ONLY);

    return startAgentChat(
      {
        ...parseNewChat(
          model
            ? { ...input, agent: await chosenAgentSettings(dependencies.modelState, model) }
            : input,
        ),
        ...(asides ? { asides } : {}),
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
    startChat: startCronChat,
    owner: dependencies.owner,
    now: dependencies.now ?? Date.now,
    chatState,
    gate,
    context,
  });

  return { startCronChat, cronTask, startChat, crons, planning, planningActions };
};
