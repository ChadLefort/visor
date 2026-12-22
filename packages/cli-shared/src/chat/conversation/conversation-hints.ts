import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';

import type { ChatState } from '../screen/store';
import type { Hint } from '../window/Hints';
import { stashHint } from '../window/stash-hint';

export type HintOptions = {
  state: ChatState;
  running: boolean;
  asking: boolean;
  agent?: StageAgentProgress;
  stop: () => void;
};

const leaderHint = ({ setLeader }: ChatState): Hint => ({
  key: 'space',
  label: 'Keys',
  run: () => setLeader(true),
});

const writeHint = ({ write }: ChatState): Hint => ({ key: 'i', label: 'Write', run: write });

const transcriptHints = (state: ChatState, agent?: StageAgentProgress): Hint[] => {
  if (state.diff) {
    return [
      { key: 'q', label: 'Back', run: () => state.openDiff(undefined) },
      { key: 'j/k', label: 'Scroll' },
      { key: 'J/K', label: 'Other files' },
      leaderHint(state),
    ];
  }

  return [
    ...(agent
      ? [
          { key: 'q', label: 'Back', run: state.closeAgent },
          { key: 'H/L', label: 'Other subagents' },
        ]
      : []),
    { key: 'j/k', label: 'Move' },
    { key: 'enter', label: 'Open' },
    { key: 'O', label: 'Open all' },
    leaderHint(state),
    writeHint(state),
  ];
};

const agentComposerHints = ({ focus, closeAgent }: ChatState, working: boolean): Hint[] => [
  { key: 'enter', label: working ? 'Steer' : 'Resume' },
  { key: 'ctrl+c', label: 'Back to the chat', run: closeAgent },
  { key: 'ctrl+k', label: 'Conversation', run: () => focus('transcript') },
];

const composerHints = (state: ChatState, asking: boolean): Hint[] => {
  const talk = () => state.focus('transcript');

  if (asking) {
    return [
      { key: '1-9', label: 'Pick' },
      { key: 'enter', label: 'Answer' },
      { key: 'ctrl+k', label: 'Conversation', run: talk },
    ];
  }

  if (state.mode === 'normal') {
    return [writeHint(state), { key: 'k', label: 'Conversation', run: talk }, leaderHint(state)];
  }

  return [
    { key: 'enter', label: 'Send' },
    ...stashHint(state),
    { key: 'ctrl+k', label: 'Conversation', run: talk },
    { key: 'ctrl+d', label: 'Details' },
    { key: 'ctrl+p', label: 'Go to', run: () => state.open('palette') },
    { key: '/', label: 'Commands', run: () => state.draft(state.key ?? '', '/') },
    { key: 'esc', label: 'Vim keys', run: () => state.setMode('normal') },
  ];
};

const paneHints = (state: ChatState, asking: boolean, agent?: StageAgentProgress): Hint[] => {
  const { pane } = state;

  if (pane === 'transcript') return transcriptHints(state, agent);

  if (pane === 'composer') return composerHints(state, asking);

  const move = { key: 'j/k', label: 'Move' };
  const enter = { key: 'enter', label: 'Open' };

  if (pane !== 'details') return [move, enter, leaderHint(state), writeHint(state)];

  return [
    move,
    { key: 'H/L', label: 'Tabs' },
    enter,
    { key: 'space d', label: 'Hide', run: () => state.showDetails(false) },
    writeHint(state),
  ];
};

export const conversationHints = ({ state, running, asking, agent, stop }: HintOptions): Hint[] => {
  if (agent && state.pane === 'composer' && state.mode === 'insert') {
    return agentComposerHints(state, running);
  }

  const hints = paneHints(state, asking, agent);

  return running && !agent ? [{ key: 'ctrl+c', label: 'Stop', run: stop }, ...hints] : hints;
};
