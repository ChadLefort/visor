import type { Hint } from '@visor/cli-shared/components/Hints';
import { hintsOf } from '@visor/cli-shared/navigation/moves';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';

import { leaderMove, writeMove } from '../keys/moves';
import { draftKeyOf } from '../screen/store';
import type { ChatState } from '../screen/store';
import type { Editor } from '../window/editor';
import { stashHint } from '../window/stash-hint';
import { interruptMove } from './interrupt';
import type { InterruptOptions } from './interrupt';

const agentHints = (state: ChatState, { status }: StageAgentProgress, leave: Hint[]): Hint[] => [
  { key: 'enter', label: status === 'running' ? 'Steer' : 'Resume' },
  ...leave,
  { key: 'ctrl+k', label: 'Conversation', run: () => state.focus('transcript') },
];

export const editHints = (leave: readonly Hint[], editor?: Editor): Hint[] => {
  const keys = editor?.keys ?? [];

  if (editor?.locked) return [...keys, ...leave];

  return [
    { key: 'enter', label: editor?.verb ?? 'Save' },
    ...keys,
    { key: 'shift+enter', label: 'New line' },
    ...leave,
  ];
};

const messageHints = (state: ChatState, asking: boolean, box: readonly Hint[]): Hint[] => {
  const talk = () => state.focus('transcript');
  const draftKey = draftKeyOf(state);

  if (asking) {
    return [
      { key: '1-9', label: 'Pick' },
      { key: 'enter', label: 'Answer' },
      { key: 'ctrl+k', label: 'Conversation', run: talk },
    ];
  }

  if (state.mode === 'normal') {
    return [
      writeMove(state),
      ...box,
      { key: 'k', label: 'Conversation', run: talk },
      leaderMove(state),
    ];
  }

  return [
    { key: 'enter', label: 'Send' },
    ...box,
    ...stashHint(state),
    { key: state.vim ? 'ctrl+k' : 'esc', label: 'Conversation', run: talk },
    { key: 'ctrl+d', label: 'Details' },
    { key: 'ctrl+p', label: 'Go to', run: () => state.open('palette') },
    ...(state.drafts[draftKey]
      ? []
      : [{ key: '/', label: 'Commands', run: () => state.draft(draftKey, '/') }]),
    ...(state.vim ? [{ key: 'esc', label: 'Vim keys', run: () => state.setMode('normal') }] : []),
  ];
};

export const composerHints = (
  state: ChatState,
  options: InterruptOptions,
  box: readonly Hint[],
): Hint[] => {
  const { agent, asking, editor } = options;
  const interrupt = interruptMove(state, options);
  const leave = hintsOf(interrupt ? [interrupt] : []);

  if (state.editing) return editHints(leave, editor);

  return agent && state.mode === 'insert'
    ? agentHints(state, agent, leave)
    : messageHints(state, asking, box);
};
