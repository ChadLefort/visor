import { useRenderer } from '@opentui/react';
import { useToast } from '@visor/cli-shared/components/Toast';
import { copyText } from '@visor/cli-shared/hooks/useSelectionClipboard';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { parseCommand } from '@visor/shared/composer/slash-commands';

import { conversationPath } from '../backend/actions';
import type { ConversationActions } from '../backend/actions';
import { chatCommands } from '../composer/chat-commands';
import { useBoxCommands } from '../composer/useBoxCommands';
import { useModelCatalog } from '../palette/useModelCatalog';
import { outgoing } from '../screen/outgoing';
import type { Outgoing } from '../screen/outgoing';
import { useChat, useChatStore } from '../screen/store';
import { useSkills } from '../suggestions/useSkills';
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
  const slashing = useChat((state) => (state.drafts[draftKey] ?? '').startsWith('/'));
  const skills = useSkills(slashing);
  const catalog = useModelCatalog(`${conversationPath(snapshot.ticket.key)}/models`, slashing).data;

  const box = useBoxCommands(draftKey);

  const commandsFor = ({ images, giveBack }: Outgoing) =>
    agent
      ? []
      : chatCommands({
          snapshot,
          actions,
          store,
          run: (action) => run(action, giveBack),
          say: (message) => toast(message, 'info'),
          copy: (text) => {
            copyText(renderer, text);
            toast('Copied the last reply.');
          },
          quit: leave,
          images,
          box,
          skills,
          models: catalog?.models ?? [],
        });

  const send = (text: string, files: FileMention[] = []) => {
    const letter = outgoing(store, draftKey, { text, files });

    const deliver = (action: () => Promise<unknown>) =>
      run(async () => {
        await action();
        store.getState().unstash(draftKey);
      }, letter.giveBack);

    if (agent) return deliver(() => actions.steer(agent.id, text));

    const typed = parseCommand(commandsFor(letter), text);

    if (typed) return typed.command.run(typed.argument);

    const [, mark, command] = SHELL.exec(text) ?? [];

    if (command) return deliver(() => actions.shell(command, mark === '!'));

    deliver(() => actions.send(text, files, undefined, letter.images()));
  };

  return { commands: commandsFor(outgoing(store, draftKey, { text: '', files: [] })), send };
};
