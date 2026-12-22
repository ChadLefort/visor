import { nextButton } from '../dock/dock-list';
import type { DockContents } from '../dock/dock-list';
import { usePaneMoves } from '../keys/keys';
import { withoutHints } from '../keys/moves';
import type { PaneMove } from '../keys/moves';
import type { ChatState } from '../screen/store';
import { parentChat } from '../side-chat/parent-chat';
import type { openedAgent } from './conversation-view';
import { interruptMove } from './interrupt';
import type { InterruptOptions } from './interrupt';

type Opened = ReturnType<typeof openedAgent>;

type ConversationKeysOptions = Omit<InterruptOptions, 'agent'> & {
  opened: Opened;
  dock: DockContents;
};

const agentMoves = ({ agent, beside }: Opened, state: ChatState): PaneMove[] => {
  const { pane, diff, closeAgent, openAgent, write } = state;

  if (!agent || diff || pane !== 'transcript') return [];

  const turn = (by: number) => () => {
    const next = beside[(beside.indexOf(agent) + by + beside.length) % beside.length];

    if (next) openAgent(next.id);
  };

  const leaveToWrite = () => {
    closeAgent();
    write();
  };

  return [
    { key: 'q', label: 'Back', run: closeAgent },
    { key: 'esc', run: closeAgent },
    { key: 'H/L', label: agent.council ? 'Other members' : 'Other subagents' },
    { key: 'H', run: turn(-1) },
    { key: 'L', run: turn(1) },
    ...(agent.council ? [{ key: 'ctrl+j', run: leaveToWrite }] : []),
  ];
};

const parentMoves = (state: ChatState): PaneMove[] => {
  const parent = parentChat(state);

  return parent ? [{ key: 'ctrl+b', label: 'Back to the chat', run: parent.open }] : [];
};

export const useConversationKeys = ({ opened, dock, ...options }: ConversationKeysOptions) => {
  const { agent } = opened;
  const { editor, stop } = options;

  usePaneMoves('conversation', (state) => {
    const interrupt = interruptMove(state, { ...options, agent });
    const stops = interrupt?.run === stop;
    const interrupts = interrupt ? [interrupt] : [];
    const parents = parentMoves(state);

    return [
      ...(stops ? interrupts : withoutHints(interrupts)),
      {
        key: 'ctrl+y',
        run: () => {
          if (!agent) nextButton(dock, state)?.run();
        },
      },
      ...(agent ? withoutHints(parents) : parents),
      ...(state.pane === 'composer' ? withoutHints(editor?.keys ?? []) : []),
      ...agentMoves(opened, state),
    ];
  });
};
