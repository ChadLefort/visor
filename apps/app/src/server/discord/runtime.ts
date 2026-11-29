import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { createChatStarter, parseNewChat } from '~/server/chats/actions';
import { readProjectFolders } from '~/server/chats/projects';
import { type ChatTurnReader } from '~/server/chats/read-turn';
import { type SecretRows } from '~/server/database/secret-rows';
import { createDiscordConfigStore } from '~/server/discord/config';
import type { DiscordGateway } from '~/server/discord/gateway';
import { type DiscordReplyTask } from '~/server/discord/reply-task';
import { createDiscordService } from '~/server/discord/service';
import { type UnattendedAgent } from '~/server/models/unattended-model';
import { type PlanningActions } from '~/server/planning/actions';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { type SandboxRule } from '~/server/sandbox/rules';
import { type ReadSettings } from '~/server/settings/repository';
import { expandSkillCommand } from '~/server/skills/catalog';
import { type Speech } from '~/server/speech/speech';
import { type Engine } from '~/server/workflow/engine';

const context = BACKGROUND_CONTEXT;

export const openDiscord = (
  dependencies: FeatureContext & {
    engine: () => Engine;
    readSettings: ReadSettings;
    profileAgents: string;
    owner?: OwnerPrincipal;
    rules: readonly SandboxRule[];
    gateway?: (token: string) => DiscordGateway;
    secrets: SecretRows;
    replyTask: DiscordReplyTask;
    readTurn: ChatTurnReader;
    speech: Pick<Speech, 'hear'>;
    linkAdmittedChat: PlanningActions['linkAdmittedChat'];
    agent: UnattendedAgent;
  },
) => {
  const { engine, readSettings, speech } = dependencies;

  const startChat = createChatStarter({
    engine,
    settings: readSettings,
    profileAgents: dependencies.profileAgents,
    projects: readProjectFolders(dependencies),
    owner: dependencies.owner,
    linkAdmittedChat: dependencies.linkAdmittedChat,
  });

  return createDiscordService({
    config: createDiscordConfigStore(dependencies.secrets('discord')),
    // discord.js is about 20 MB of modules, so it loads only once there's a bot to run.
    openGateway:
      dependencies.gateway ??
      (async (token) =>
        (await import('~/server/discord/client')).createDiscordClient(token, dependencies.rules)),
    harness: dependencies.harness,
    root: dependencies.root,
    replyTask: dependencies.replyTask,
    // A new chat starts on the default model; when that can't run, the owner hears why.
    createChat: async (input) => {
      await dependencies.agent(
        { source: 'discord', label: 'Discord', view: 'models' },
        undefined,
        false,
      );

      return startChat(parseNewChat(input), undefined, 'discord');
    },
    message: async (chat, content, requestId, images) =>
      engine().message(
        chat,
        expandSkillCommand(content, (await readSettings()).skillsRoot),
        'followUp',
        requestId,
        images,
      ),
    readTurn: dependencies.readTurn,
    hear: (audio) => speech.hear(audio),
    context,
  });
};
