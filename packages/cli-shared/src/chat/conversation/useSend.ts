import { useRenderer } from '@opentui/react';
import { useToast } from '@visor/cli-shared/components/Toast';
import { copyText } from '@visor/cli-shared/hooks/useSelectionClipboard';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { parseCommand } from '@visor/shared/composer/slash-commands';

import type { ConversationActions } from '../backend/actions';
import { chatCommands } from '../composer/chat-commands';
import { useChatStore } from '../screen/store';
import { useRun } from './useRun';

type SendOptions = {
  snapshot: ConversationSnapshot;
  agent?: StageAgentProgress;
  actions: ConversationActions;
  draftKey: string;
  leave: () => void;
};

const SHELL = /^(!!?)\s*([\s\S]+)$/;

export const useSend = ({ snapshot, agent, actions, draftKey, leave }: SendOptions) => {
  const renderer = useRenderer();
  const store = useChatStore();
  const run = useRun();
  const { toast } = useToast();

  const commands = agent
    ? []
    : chatCommands({
        snapshot,
        actions,
        store,
        run,
        say: (message) => toast(message, 'info'),
        copy: (text) => {
          copyText(renderer, text);
          toast('Copied the last reply.');
        },
        quit: leave,
      });

  const send = (text: string) => {
    const deliver = (action: () => Promise<unknown>) =>
      run(action, () => {
        const { drafts, draft } = store.getState();

        if (!drafts[draftKey]) draft(draftKey, text);
      });

    if (agent) return deliver(() => actions.steer(agent.id, text));

    const typed = parseCommand(commands, text);

    if (typed) return typed.command.run(typed.argument);

    const [, mark, command] = SHELL.exec(text) ?? [];

    if (command) return deliver(() => actions.shell(command, mark === '!'));

    deliver(() => actions.send(text));
  };

  return { commands, send };
};
