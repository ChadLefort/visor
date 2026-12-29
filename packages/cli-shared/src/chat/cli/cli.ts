import type { CliConfig } from '@visor/cli-shared/cli/config';
import { fail } from '@visor/cli-shared/cli/output';
import type { CommandContext } from '@visor/cli-shared/cli/program';
import { errorMessage } from '@visor/cli-shared/error-message';
import { THINKING_LEVELS } from '@visor/shared/models/model-options';
import { defineCommand } from 'citty';

import { createChatBackend } from '../backend/client';
import type { ChatBackend } from '../backend/client';
import { durableSignIn } from '../backend/session';
import { readChatPlace } from '../sidebar/place';
import { askChat } from './ask-chat';
import type { ChatRequest } from './ask-chat';
import { pipedText } from './piped-text';
import { waitForReply } from './reply';
import { saysAnything } from './typed-message';

const NOTHING_TO_ASK = 'Add a message, like visor chat -p "Fix the login page".';

const RESUME_ALONE =
  '--resume opens the list of chats, so it takes no message and no other options.';

const THINKING = {
  type: 'enum' as const,
  options: [...THINKING_LEVELS],
  description: 'Thinking level',
};

const ARGS = {
  message: {
    type: 'positional',
    required: false,
    description: 'Start with this message. @path attaches a file or image',
  },
  print: {
    type: 'boolean',
    alias: 'p',
    description: 'Print the reply and exit, as it also does in a pipe or a script',
  },
  continue: {
    type: 'boolean',
    alias: 'c',
    description: "Pick up this project's last chat",
  },
  resume: { type: 'boolean', alias: 'r', description: 'Pick a chat from the list' },
  session: { type: 'string', valueHint: 'key', description: 'Go on with the chat with this key' },
  model: {
    type: 'string',
    valueHint: 'model',
    description: 'Model to use, like opus, opus:high or anthropic/claude-opus-5-6',
  },
  thinking: THINKING,
  name: { type: 'string', alias: 'n', valueHint: 'name', description: 'Name the chat' },
} as const;

const printReply = async (backend: ChatBackend, request: ChatRequest) => {
  if (!saysAnything(request.typed)) return fail(NOTHING_TO_ASK);

  const { key, after } = await askChat(backend, await readChatPlace(), request);

  if (!key) return fail(NOTHING_TO_ASK);

  const { text, problem } = await waitForReply(backend, { key, after }, (error) => fail(error));

  if (text) await Bun.write(Bun.stdout, `${text}\n`);

  return problem ? fail(problem, `Open it with visor chat --session ${key}`) : 0;
};

export const chatCommand = <Config extends CliConfig>(context: CommandContext<Config>) =>
  defineCommand({
    meta: { description: 'Chat with Visor about the project you are in' },
    args: ARGS,
    run: async ({ args }) => {
      const { print, resume, session, model, thinking, name } = args;
      const others = [print, args.continue, session, model, thinking, name, args._[0]];

      try {
        if (resume) {
          return others.some((given) => given !== undefined && given !== false)
            ? process.exit(fail(RESUME_ALONE))
            : await context.openView({ name: 'chat-menu' });
        }

        const backend = createChatBackend(durableSignIn);

        const request: ChatRequest = {
          typed: { words: args._, piped: process.stdin.isTTY ? '' : await pipedText(args._) },
          latest: args.continue === true,
          session,
          model,
          thinking,
          name,
        };

        if (print || !context.canDraw()) return process.exit(await printReply(backend, request));

        const { key, agent } = await askChat(backend, await readChatPlace(), request);

        return await context.openView({ name: 'chat', key, about: agent && { agent } });
      } catch (error) {
        return process.exit(fail(errorMessage(error)));
      }
    },
  });
