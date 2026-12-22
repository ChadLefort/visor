import { chatLayout } from './layout';
import { hasDraft } from './outgoing';
import type { ChatPane, ChatState } from './store';

export type Drawn = {
  dock?: boolean;
  recent?: boolean;
  member?: string;
  asking?: boolean;
};

export const readsMember = ({ agent, drawn, editing }: ChatState) =>
  agent !== undefined && agent === drawn.member && !editing;

const isDrawn = (state: ChatState, pane: ChatPane) => {
  const { key, agent, drawn, size } = state;
  const fresh = key === undefined;

  switch (pane) {
    case 'composer':
      return !readsMember(state);
    case 'transcript':
      return !fresh || drawn.recent !== false;
    case 'dock':
      return !fresh && !agent && drawn.dock !== false;
    default:
      return chatLayout(size, { ...state, pane, fresh })[pane] !== 'hidden';
  }
};

const enterActs = (state: ChatState, draftKey: string) =>
  state.editing !== undefined || state.drawn.asking === true || hasDraft(state, draftKey);

export const landing = (state: ChatState, draftKey: string): Partial<ChatState> => {
  if (isDrawn(state, state.pane)) return {};

  const safe = !enterActs(state, draftKey) || !isDrawn(state, 'transcript');

  return safe && isDrawn(state, 'composer')
    ? { pane: 'composer', mode: 'insert' }
    : { pane: 'transcript' };
};
