import { isolateHistory } from '@codemirror/commands';
import type { EditorView } from '@codemirror/view';
import { definition } from '@visor/shared/keybindings';
import { errorText } from '@visor/ui/api';
import type { Command } from '@visor/ui/commands/registry';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { keyLabel } from '@visor/ui/keys/keymap';
import { ArrowDown, ArrowUp, Eye, FileDiff, History, Undo2 } from 'lucide-react';

import { recordJump } from '../file-editor/jumps';
import { cursorJump, goToLine } from '../file-editor/session';
import type { FileSession } from '../file-editor/session';
import { readCodeBlame } from '../queries';
import {
  BLAME_LINE,
  NEXT_CHANGE,
  OPEN_FILE_DIFF,
  PREVIOUS_CHANGE,
  REVERT_CHANGE,
  SHOW_CHANGE,
} from '../tab-commands';
import {
  changeAt,
  changeFrom,
  type GitChange,
  headLineOf,
  markLine,
  revertChange,
} from './changes';
import { changesIn, hasHead, settledChanges } from './markers';
import { showBlame, showOldLines } from './popup';

export const cursorLine = ({ state }: EditorView) =>
  state.doc.lineAt(state.selection.main.head).number;

/** Moves to the next or previous of `changes`, going round the file; false when there are none. */
export const walkChanges = (
  session: FileSession,
  view: EditorView,
  changes: readonly GitChange[],
  direction: 'next' | 'previous',
) => {
  const target = changeFrom(changes, cursorLine(view), direction);

  if (!target) return false;

  recordJump(session.folder, cursorJump(session, view));
  goToLine(view, markLine(target));
  session.announce(`Change ${changes.indexOf(target) + 1} of ${changes.length}`);

  return true;
};

const goToChange = async (session: FileSession, direction: 'next' | 'previous') => {
  const { view } = session;

  if (view && !walkChanges(session, view, await settledChanges(view), direction))
    session.announce('No changes from HEAD');
};

// What the cursor's on, once HEAD's known, or undefined having said there's nothing there.
const changeHere = async (session: FileSession, view: EditorView) => {
  const change = changeAt(await settledChanges(view), cursorLine(view));

  if (!change) session.announce('No change on this line');

  return change;
};

const showChange = async (session: FileSession) => {
  const { view } = session;
  const change = view && (await changeHere(session, view));

  if (!view || !change) return;

  if (change.kind === 'added') session.announce('New lines, so HEAD has nothing here');
  else await showOldLines(view, change.old);
};

const revertHere = (session: FileSession, view: EditorView, change: GitChange) => {
  // Its own step, however the editing before it went, so one `u` brings it all back.
  view.dispatch({
    changes: revertChange(view.state.doc, change),
    annotations: isolateHistory.of('full'),
    userEvent: 'revert',
  });
  session.announce('Back as HEAD has it. Save to keep that');
};

const revertChangeAtCursor = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  if (view.state.readOnly) {
    session.announce('This file is read-only here');

    return;
  }

  const change = await changeHere(session, view);

  if (change && !view.state.readOnly) revertHere(session, view, change);
};

const blameAtCursor = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  const changes = await settledChanges(view);
  const line = headLineOf(changes, cursorLine(view));

  if (!hasHead(view.state) || line === undefined) {
    session.announce('Not committed yet');

    return;
  }

  const { doc, selection } = view.state;

  try {
    const blame = await readCodeBlame(session.folder, session.path, line);

    if (view.dom.isConnected && view.state.doc === doc && view.state.selection.eq(selection))
      showBlame(view, blame);
  } catch (failure) {
    session.announce(errorText(failure));
  }
};

// Only a conversation's checkout has a diff view, so a plain folder is told that.
const openFileDiff = (session: FileSession) => {
  const ticketKey = session.agent.diffKey();

  if (!ticketKey) {
    session.announce('Only a ticket or chat in this folder has a diff');

    return;
  }

  if (!session.navigation.showEditorDialog({ kind: 'diff', ticketKey, file: session.path }))
    session.announce(`The diff for this file is on ${ticketKey}`);
};

/** What Git knows about this file, from `]h`, Space or the palette. */
export const gitCommands = (session: FileSession): Command[] => [
  {
    id: NEXT_CHANGE,
    label: 'Next change from HEAD',
    icon: ArrowDown,
    run: () => void goToChange(session, 'next'),
  },
  {
    id: PREVIOUS_CHANGE,
    label: 'Previous change from HEAD',
    icon: ArrowUp,
    run: () => void goToChange(session, 'previous'),
  },
  ...lineCommands(session),
];

const lineCommands = (session: FileSession): Command[] => [
  {
    id: SHOW_CHANGE,
    leader: 'leader.show-change' as const,
    label: 'Show what HEAD has here',
    icon: Eye,
    run: () => void showChange(session),
  },
  {
    id: REVERT_CHANGE,
    leader: 'leader.revert-change' as const,
    label: 'Revert this change',
    icon: Undo2,
    run: () => void revertChangeAtCursor(session),
  },
  {
    id: BLAME_LINE,
    leader: 'leader.blame' as const,
    label: definition('leader.blame').label,
    icon: History,
    run: () => void blameAtCursor(session),
  },
  {
    id: OPEN_FILE_DIFF,
    leader: 'leader.file-diff' as const,
    label: 'Open this file’s changes in the diff',
    icon: FileDiff,
    run: () => openFileDiff(session),
  },
];

/** What a right click offers about the line, leaving out what can't do anything there. */
export const gitItems = (
  session: FileSession,
  view: EditorView,
  vim: boolean,
): ContextMenuItem[] => {
  const changes = changesIn(view.state);
  const change = changeAt(changes, cursorLine(view));

  const offers: Record<string, boolean | undefined> = {
    [SHOW_CHANGE]: change && change.kind !== 'added',
    [REVERT_CHANGE]: change && !view.state.readOnly,
    [BLAME_LINE]: hasHead(view.state),
    [OPEN_FILE_DIFF]: changes.length > 0 && Boolean(session.agent.diffKey()),
  };

  return lineCommands(session)
    .filter(({ id }) => offers[id])
    .map(({ id, label, icon, run, leader }) => ({
      id,
      label,
      icon,
      shortcut: vim && leader ? keyLabel(leader) : undefined,
      onAction: run,
    }));
};
