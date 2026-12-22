import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';

import { imageHint } from '../images/image-hint';
import type { ChatState, OpenDiff } from '../screen/store';
import { parentChat } from '../side-chat/parent-chat';
import { rowMenuHint } from '../sidebar/row-menu-hint';
import type { Hint } from '../window/Hints';
import { stashHint } from '../window/stash-hint';
import type { Editor } from './editor';

export type HintOptions = {
  state: ChatState;
  running: boolean;
  asking: boolean;
  agent?: StageAgentProgress;
  editor?: Editor;
  tips: readonly Hint[];
  stop?: () => void;
};

const leaderHint = ({ setLeader }: ChatState): Hint => ({
  key: 'space',
  label: 'Keys',
  run: () => setLeader(true),
});

const writeHint = ({ write }: ChatState): Hint => ({ key: 'i', label: 'Write', run: write });

const leaveToWrite = ({ closeAgent, write }: ChatState): Hint => ({
  key: 'i',
  label: 'Write',
  run: () => {
    closeAgent();
    write();
  },
});

const diffHints = (state: ChatState, { scope, side }: OpenDiff): Hint[] => [
  { key: 'q', label: 'Back', run: () => state.openDiff(undefined) },
  { key: 'j/k', label: 'Move' },
  ...(side
    ? []
    : [
        { key: 'v', label: 'Pick lines' },
        { key: 'r', label: 'Comment' },
      ]),
  { key: 'J/K', label: 'Other files' },
  ...(scope === DEFAULT_SCOPE && !side ? [{ key: 'S', label: 'Hunks' }] : []),
  leaderHint(state),
];

type TranscriptHintsOptions = Pick<HintOptions, 'state' | 'agent' | 'tips'>;

const transcriptHints = ({ state, agent, tips }: TranscriptHintsOptions): Hint[] => {
  if (state.diff) return diffHints(state, state.diff);

  return [
    ...(agent
      ? [
          { key: 'q', label: 'Back', run: state.closeAgent },
          { key: 'H/L', label: agent.council ? 'Other members' : 'Other subagents' },
        ]
      : []),
    { key: 'j/k', label: 'Move' },
    ...(agent ? [] : tips),
    leaderHint(state),
    agent?.council ? leaveToWrite(state) : writeHint(state),
  ];
};

const agentComposerHints = ({ focus, closeAgent }: ChatState, working: boolean): Hint[] => [
  { key: 'enter', label: working ? 'Steer' : 'Resume' },
  { key: 'ctrl+c', label: 'Back to the chat', run: closeAgent },
  { key: 'ctrl+k', label: 'Conversation', run: () => focus('transcript') },
];

export const editHints = ({ edit }: ChatState, editor?: Editor): Hint[] => {
  const keys = editor?.keys ?? [];

  if (editor?.locked) return [...keys, { key: 'ctrl+c', label: 'Close', run: () => edit() }];

  return [
    { key: 'enter', label: editor?.verb ?? 'Save' },
    ...keys,
    { key: 'shift+enter', label: 'New line' },
    { key: 'ctrl+c', label: 'Cancel', run: () => edit() },
  ];
};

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
    ...imageHint(state),
    ...stashHint(state),
    { key: state.vim ? 'ctrl+k' : 'esc', label: 'Conversation', run: talk },
    { key: 'ctrl+d', label: 'Details' },
    { key: 'ctrl+p', label: 'Go to', run: () => state.open('palette') },
    ...(state.drafts[state.key ?? '']
      ? []
      : [{ key: '/', label: 'Commands', run: () => state.draft(state.key ?? '', '/') }]),
    ...(state.vim ? [{ key: 'esc', label: 'Vim keys', run: () => state.setMode('normal') }] : []),
  ];
};

const sideChatHint = (state: ChatState): Hint[] => {
  const parent = parentChat(state);

  return parent ? [{ key: 'ctrl+b', label: 'Back to the chat', run: parent.open }] : [];
};

type PaneHintsOptions = Pick<HintOptions, 'state' | 'asking' | 'agent' | 'editor' | 'tips'>;

const paneHints = ({ state, asking, agent, editor, tips }: PaneHintsOptions): Hint[] => {
  const { pane } = state;

  if (pane === 'transcript') return transcriptHints({ state, agent, tips });

  if (pane === 'composer') {
    return state.editing ? editHints(state, editor) : composerHints(state, asking);
  }

  const move = { key: 'j/k', label: 'Move' };
  const enter = { key: 'enter', label: 'Open' };

  if (pane === 'dock') return [move, ...tips, writeHint(state), leaderHint(state)];

  if (pane !== 'details') {
    return [move, enter, ...rowMenuHint(state), leaderHint(state), writeHint(state)];
  }

  return [
    move,
    enter,
    ...tips,
    { key: 'H/L', label: 'Tabs' },
    { key: 'ctrl+d', label: 'Hide', run: () => state.showDetails(false) },
    writeHint(state),
  ];
};

export const conversationHints = (options: HintOptions): Hint[] => {
  const { state, running, agent, stop } = options;

  if (agent && state.pane === 'composer' && state.mode === 'insert') {
    return agentComposerHints(state, running);
  }

  const hints = paneHints(options);

  return [
    ...(stop && !agent ? [{ key: 'ctrl+c', label: 'Stop', run: stop }] : []),
    ...(agent ? [] : sideChatHint(state)),
    ...hints,
  ];
};
