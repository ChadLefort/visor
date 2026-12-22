import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';

import type { ConversationActions } from '../backend/actions';
import type { PaneMove } from '../keys/moves';
import { boxFilled } from '../screen/drafts';
import { draftKeyOf } from '../screen/store';
import type { ChatState } from '../screen/store';
import type { ConversationView } from './conversation-view';
import type { Editor } from './editor';

const KEY = 'ctrl+c';

export const stopAction = ({ source, shell }: ConversationView, actions: ConversationActions) => {
  if (source.running) return actions.stop;

  return shell && (() => actions.stopShell(shell.requestId));
};

export const cancelMove = ({ edit }: ChatState, editor?: Editor) => ({
  key: KEY,
  label: editor?.locked ? 'Close' : 'Cancel',
  run: () => edit(),
});

export type InterruptOptions = {
  agent?: StageAgentProgress;
  asking: boolean;
  editor?: Editor;
  stop?: () => void;
};

export const interruptMove = (
  state: ChatState,
  { agent, asking, editor, stop }: InterruptOptions,
): PaneMove | undefined => {
  const { key, diff, pane, clearDraft, openDiff, closeAgent, editing } = state;
  const draftKey = draftKeyOf({ key, agent: agent?.id });
  const typed = pane === 'composer' && !asking && boxFilled(state, draftKey);

  if (editing) return cancelMove(state, editor);

  if (diff) return { key: KEY, run: () => openDiff(undefined) };

  if (typed && (agent || !stop)) return { key: KEY, run: () => clearDraft(draftKey) };

  if (agent) return { key: KEY, label: 'Back to the chat', run: closeAgent };

  return stop && { key: KEY, label: 'Stop', run: stop };
};
