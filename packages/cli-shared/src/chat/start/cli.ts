import type { CliConfig } from '@visor/cli-shared/cli/config';
import { fail } from '@visor/cli-shared/cli/output';
import type { CommandContext } from '@visor/cli-shared/cli/program';
import { errorMessage } from '@visor/cli-shared/error-message';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { DashboardSchema } from '@visor/shared/home/dashboard';
import { defineCommand } from 'citty';

import { conversationActions, startChat } from '../backend/actions';
import { createChatBackend } from '../backend/client';
import type { ChatBackend } from '../backend/client';
import { durableSignIn } from '../backend/session';
import { latestChat } from '../sidebar/chat-groups';
import { readChatPlace } from '../sidebar/place';

type ChatArgs = { message?: string; latest: boolean };

const chatToOpen = async (backend: ChatBackend, { message, latest }: ChatArgs) => {
  if (!latest && !message) return undefined;

  const place = await readChatPlace();

  if (latest) {
    const last = latestChat(await backend.get(API_PATHS.dashboard, DashboardSchema), place);

    if (last && message) {
      await conversationActions(backend, last.key).send({
        content: message,
        requestId: crypto.randomUUID(),
      });
    }

    if (last || !message) return last?.key;
  }

  const { key } = await startChat(backend, {
    content: message ?? '',
    folder: place.folder,
    mode: 'folder',
    readMentions: true,
  });

  return key;
};

export const chatCommand = <Config extends CliConfig>(context: CommandContext<Config>) =>
  defineCommand({
    meta: { description: 'Chat with Visor about the project you are in' },
    args: {
      message: {
        type: 'positional',
        required: false,
        description: 'Start with this message',
      },
      continue: {
        type: 'boolean',
        alias: 'c',
        description: "Pick up this project's last chat",
      },
    },
    run: async ({ args }) => {
      try {
        const key = await chatToOpen(createChatBackend(durableSignIn), {
          message: args._.join(' ').trim() || undefined,
          latest: args.continue === true,
        });

        return await context.openView({ name: 'chat', key });
      } catch (error) {
        return process.exit(fail(errorMessage(error)));
      }
    },
  });
