import { chatLayout } from '../window/layout';
import type { ChatPane, ChatState } from './store';

export type Drawn = { dock?: boolean; recent?: boolean; member?: string };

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

export const landing = (state: ChatState): Partial<ChatState> => {
  if (isDrawn(state, state.pane)) return {};

  return isDrawn(state, 'composer') ? { pane: 'composer', mode: 'insert' } : { pane: 'transcript' };
};
