import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { createChatStarter, parseNewChat } from '~/server/chats/actions';
import { readProjectDirectories } from '~/server/chats/projects';
import type { ChatTurnReader } from '~/server/chats/read-turn';
import type { SecretRows } from '~/server/database/secret-rows';
import { createDiscordConfigStore } from '~/server/discord/config';
import type { DiscordGateway } from '~/server/discord/gateway';
import type { DiscordReplyTask } from '~/server/discord/reply-task';
import { createDiscordService } from '~/server/discord/service';
import type { UnattendedAgent } from '~/server/models/unattended-model';
import type { PlanningActions } from '~/server/planning/actions';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { ReadSettings } from '~/server/settings/repository';
import { expandSkillCommand } from '~/server/skills/catalog';
import type { Speech } from '~/server/speech/speech';
import type { VmVisors } from '~/server/vm-visors/service';
import type { Engine } from '~/server/workflow/engine';

const context = BACKGROUND_CONTEXT;

export const openDiscord = (
  dependencies: FeatureContext & {
    engine: () => Engine;
    vmVisors: () => Pick<VmVisors, 'holds' | 'message'>;
    readSettings: ReadSettings;
    profileAgents: string;
    owner?: OwnerPrincipal;
    gateway?: (token: string) => DiscordGateway;
    secrets: SecretRows;
    replyTask: DiscordReplyTask;
    readTurn: ChatTurnReader;
    speech: Pick<Speech, 'hear'>;
    linkAdmittedChat: PlanningActions['linkAdmittedChat'];
    agent: UnattendedAgent;
  },
) => {
  const { engine, readSettings, speech, vmVisors } = dependencies;

  const startChat = createChatStarter({
    engine,
    settings: readSettings,
    profileAgents: dependencies.profileAgents,
    projects: readProjectDirectories(dependencies),
    owner: dependencies.owner,
    linkAdmittedChat: dependencies.linkAdmittedChat,
  });

  return createDiscordService({
    config: createDiscordConfigStore(dependencies.secrets('discord')),
    // discord.js is about 20 MB of modules, so it loads only once there's a bot to run.
    openGateway:
      dependencies.gateway ??
      (async (token) => (await import('~/server/discord/client')).createDiscordClient(token)),
    harness: dependencies.harness,
    root: dependencies.root,
    replyTask: dependencies.replyTask,
    createChat: async (input) => {
      await dependencies.agent(
        { source: 'discord', label: 'Discord', view: 'models' },
        undefined,
        false,
      );

      return startChat({ ...parseNewChat(input), said: 'owner' }, undefined, 'discord');
    },
    message: async (chat, content, requestId, images) => {
      if (await vmVisors().holds(chat)) {
        return vmVisors().message(chat, content, requestId, images);
      }

      return engine().message(
        chat,
        await expandSkillCommand(content, (await readSettings()).skillsRoot),
        'followUp',
        requestId,
        images,
        undefined,
        'owner',
      );
    },
    readTurn: dependencies.readTurn,
    hear: (audio) => speech.hear(audio),
    context,
  });
};
