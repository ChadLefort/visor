import type { Text } from '@codemirror/state';

import { saveCodeFile } from '../queries';
import { draftKey, type FileUndo, isDraftDirty } from './drafts';
import type { OtherFiles } from './file-edits';
import { saveFile } from './session';
import type { FileSession } from './session';
import { lineChanges } from './text-edits';

type Written = { path: string; text: string };

/** Remembers the revision of each file a change writes, so that undoing it can check nothing moved. */
export const trackWrites = (files: OtherFiles) => {
  const revisions = new Map<string, string>();

  return {
    files: {
      ...files,
      saved: (saved) => {
        revisions.set(saved.path, saved.revision);
        files.saved(saved);
      },
    } satisfies OtherFiles,
    undoable: (ready: readonly Written[]): FileUndo['others'] =>
      ready.flatMap(({ path, text }) => {
        const revision = revisions.get(path);

        return revision ? [{ path, text, revision }] : [];
      }),
  };
};

/** Offers Undo for a change that wrote other files, for as long as this file stays as it is now. */
export const offerFileUndo = (session: FileSession, undo: Omit<FileUndo, 'after'>, after: Text) => {
  if (!undo.others.length) return;

  session.fileUndo = { ...undo, after };
  session.publish({ fileUndo: true });
};

/**
 * Puts one file back. Its revision is the one this change wrote, so if anything has touched it since
 * the save stops, and unsaved edits there stay the owner's to deal with.
 */
const restoreFile = async (
  folder: string,
  files: OtherFiles,
  other: FileUndo['others'][number],
) => {
  const { path, text, revision } = other;

  if (isDraftDirty(draftKey(folder, path))) return path;

  try {
    files.saved(await saveCodeFile({ folder, path, text, revision }));

    return undefined;
  } catch {
    return path;
  }
};

/** Writes the other files' old text back and undoes this one's part, as one ordinary edit. */
export const undoFileEdits = async (session: FileSession) => {
  const { view, fileUndo: undo } = session;

  if (!view || !undo || session.readOnly) return;

  session.fileUndo = undefined;
  session.publish({ fileUndo: false });

  const results = await Promise.all(
    undo.others.map((other) => restoreFile(session.folder, session.files, other)),
  );

  const failed = results.filter((path) => path !== undefined);

  if (view.state.doc.eq(undo.after) && !undo.after.eq(undo.before)) {
    view.dispatch({ changes: lineChanges(undo.after, undo.before) });

    // Exactly as it was, so without the formatter this time.
    if (undo.wasSaved) await saveFile(session, false, false);
  }

  session.announce(
    failed.length ? `Undone, except in ${failed.join(', ')}, which changed since` : 'Undone',
  );
};
