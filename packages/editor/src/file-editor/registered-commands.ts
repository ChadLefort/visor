import { definition } from '@visor/shared/navigation/keybindings';
import { FilePlus2, Redo2, Save, Undo2 } from 'lucide-react';

import type { EditorPane } from '../browser/editor-pane';
import { gitCommands } from '../git/commands';
import { reviewCommands } from '../review/commands';
import { runCommands } from '../run/commands';
import { JUMP_BACK, JUMP_FORWARD, SAVE_AS, SAVE_FILE, UNDO_FILE_EDITS } from '../tab-commands';
import { commentCommands, languageCommands, mayHaveServer } from './commands';
import { undoFileEdits } from './file-undo';
import { selectionCommands } from './selection';
import { walkJumps } from './session';
import type { FileEditorStatus, FileSession } from './session';
import { viewToggleCommands } from './toggles';

type EditorActions = { save: () => void; saveAs: () => void };

const savingCommands = (
  session: FileSession,
  status: FileEditorStatus,
  { save, saveAs }: EditorActions,
) => [
  ...(session.readOnly
    ? []
    : [
        {
          id: SAVE_FILE,
          leader: 'leader.save' as const,
          label: definition('leader.save').label,
          icon: Save,
          run: save,
        },
        { id: SAVE_AS, label: 'Save as…', icon: FilePlus2, run: saveAs },
      ]),
  ...(status.fileUndo && !session.readOnly
    ? [
        {
          id: UNDO_FILE_EDITS,
          leader: 'leader.undo-files' as const,
          label: definition('leader.undo-files').label,
          icon: Undo2,
          run: () => void undoFileEdits(session),
        },
      ]
    : []),
];

export const editorCommands = (
  session: FileSession,
  status: FileEditorStatus,
  { save, saveAs }: EditorActions,
  { terminal }: EditorPane,
) => [
  ...savingCommands(session, status, { save, saveAs }),
  ...commentCommands(session),
  { id: JUMP_BACK, label: 'Jump back', icon: Undo2, run: () => walkJumps(session, 'back') },
  {
    id: JUMP_FORWARD,
    label: 'Jump forward',
    icon: Redo2,
    run: () => walkJumps(session, 'forward'),
  },
  ...viewToggleCommands(session),
  ...selectionCommands(session),
  ...(mayHaveServer(session) ? languageCommands(session) : []),
  ...gitCommands(session),
  ...(terminal ? runCommands(session, terminal) : []),
  // From the status, since the compiler keeps this list until something it's given changes.
  ...reviewCommands(session, status),
];
