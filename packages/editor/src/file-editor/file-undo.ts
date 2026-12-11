import type { Text } from '@codemirror/state';

import type { FileUndo } from './drafts';
import { problemsText, writeFileEdits } from './file-edits';
import { lineChanges } from './line-changes';
import { saveFile } from './session';
import type { FileSession } from './session';

export const offerFileUndo = (session: FileSession, undo: Omit<FileUndo, 'after'>, after: Text) => {
  if (!undo.others.length) return;

  session.fileUndo = { ...undo, after };
  session.publish({ fileUndo: true });
};

export const undoFileEdits = async (session: FileSession) => {
  const { view, fileUndo: undo } = session;

  if (!view || !undo || session.readOnly) return;

  session.fileUndo = undefined;
  session.publish({ fileUndo: false });

  const { problems } = await writeFileEdits(undo.others, session.files);

  if (view.state.doc.eq(undo.after) && !undo.after.eq(undo.before)) {
    view.dispatch({ changes: lineChanges(undo.after, undo.before) });

    // Exactly as it was, so without the formatter this time.
    if (undo.wasSaved) await saveFile(session, false, false);
  }

  session.announce(problems.length ? `Undone. ${problemsText(problems)}` : 'Undone');
};
