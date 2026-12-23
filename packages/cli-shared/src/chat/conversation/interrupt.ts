import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';

import type { ConversationActions } from '../backend/actions';
import { boxFilled } from '../drafts/drafts';
import { draftKeyOf } from '../screen/store';
import type { ChatState } from '../screen/store';
import type { Editor } from '../window/editor';
import type { ConversationView } from './conversation-view';

const KEY = 'ctrl+c';

export const stopAction = ({ source, shell }: ConversationView, actions: ConversationActions) => {
  if (source.running) return actions.stop;

  return shell && (() => actions.stopShell(shell.requestId));
};

export const holdsEditor = ({ editing, pane }: ChatState) =>
  editing !== undefined && pane === 'composer';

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
  clear: () => void;
};

export const interruptMove = (
  state: ChatState,
  { agent, asking, editor, stop, clear }: InterruptOptions,
): PaneMove | undefined => {
  const { key, diff, pane, openDiff, closeAgent } = state;

  const typed =
    pane === 'composer' && !asking && boxFilled(state, draftKeyOf({ key, agent: agent?.id }));

  if (holdsEditor(state)) return cancelMove(state, editor);

  if (diff) return { key: KEY, run: () => openDiff(undefined) };

  if (typed && (agent || !stop)) return { key: KEY, run: clear };

  if (agent) return { key: KEY, label: 'Back to the chat', run: closeAgent };

  return stop && { key: KEY, label: 'Stop', run: stop };
};
