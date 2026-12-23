import { useRenderer } from '@opentui/react';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { copyText } from '@visor/cli-shared/hooks/useSelectionClipboard';
import { useOpenLink } from '@visor/cli-shared/navigation/useOpenLink';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { apiPath } from '@visor/shared/api/api-paths';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { parseCommand } from '@visor/shared/composer/slash-commands';

import type { ConversationActions } from '../backend/actions';
import { useModelCatalog } from '../backend/useModelCatalog';
import { chatCommands } from '../composer/chat-commands';
import { useBoxCommands } from '../composer/useBoxCommands';
import { shellCommand } from '../drafts/shell-mode';
import { useExternalLinks } from '../links/useWorkState';
import { outgoing } from '../screen/outgoing';
import type { Outgoing } from '../screen/outgoing';
import { useChat, useChatStore } from '../screen/store';
import { useSkills } from '../suggestions/useSkills';
import { useShowThinking } from '../thinking/useShowThinking';

type SendOptions = {
  snapshot: ConversationSnapshot;
  agent?: StageAgentProgress;
  actions: ConversationActions;
  stop?: () => Promise<unknown>;
  draftKey: string;
  tall: boolean;
  leave: () => void;
};

const useCommandTools = (ticket: Ticket, wanted: boolean) => ({
  skills: useSkills(wanted),
  models: useModelCatalog(apiPath('chatModels', { key: ticket.key }), wanted).data?.models,
  links: useExternalLinks(ticket, wanted),
  openLink: useOpenLink(),
  showThinking: useShowThinking(ticket.key),
});

const useDeliver = (draftKey: string, ticket: Ticket) => {
  const store = useChatStore();
  const run = useRun();

  return (
    { take, giveBack, carried }: Outgoing,
    action: (taken: ReturnType<Outgoing['take']>) => Promise<unknown>,
  ) =>
    run(async () => {
      const { markSent, unstash } = store.getState();

      await action(take());
      markSent(conversationDirectory(ticket), carried(), ticket);
      unstash(draftKey);
    }, giveBack);
};

export const useSend = (options: SendOptions) => {
  const { snapshot, agent, actions, stop, draftKey, tall, leave } = options;
  const renderer = useRenderer();
  const store = useChatStore();
  const run = useRun();
  const { toast } = useToast();
  const slashing = useChat((state) => (state.drafts[draftKey] ?? '').startsWith('/'));
  const tools = useCommandTools(snapshot.ticket, slashing);

  const box = useBoxCommands(draftKey, leave);
  const deliver = useDeliver(draftKey, snapshot.ticket);

  const commandsFor = ({ take, giveBack }: Outgoing) =>
    agent
      ? []
      : chatCommands({
          snapshot,
          actions,
          stop,
          store,
          run: (action) => run(action, giveBack),
          say: (message) => toast(message, 'info'),
          copy: (text) => {
            copyText(renderer, text);
            toast('Copied the last reply.');
          },
          take,
          box,
          tall,
          ...tools,
        });

  const send = (text: string) => {
    const letter = outgoing(store, draftKey, { text });

    if (agent) {
      return deliver(letter, ({ requestId }) => actions.steer(agent.id, text, requestId));
    }

    const typed = parseCommand(commandsFor(letter), text);

    if (typed) return typed.command.isDisabled ? false : typed.command.run(typed.argument);

    const command = shellCommand(text);

    if (command) return deliver(letter, ({ requestId }) => actions.shell(command, requestId));

    deliver(outgoing(store, draftKey, { text, carries: 'all' }), actions.send);
  };

  return { commands: commandsFor(outgoing(store, draftKey, { text: '' })), send };
};
