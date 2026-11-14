import { ApiError } from '@visor/ui/api';

import { draftKey } from '../file-editor/drafts';
import { saveFile, saveKeptFile, showingSession } from '../file-editor/session';
import type { TextFile } from '../file-editor/session';

type Outcome = 'saved' | 'changed' | 'failed';

const saveShowing = async (
  session: NonNullable<ReturnType<typeof showingSession>>,
): Promise<Outcome> => {
  await saveFile(session);

  const { dirty, error, changedOnDisk } = session.status;

  if (changedOnDisk) return 'changed';

  return dirty || error ? 'failed' : 'saved';
};

const saveKept = async (
  folder: string,
  path: string,
  onSaved: (saved: TextFile) => void,
): Promise<Outcome> => {
  try {
    onSaved(await saveKeptFile(folder, path));

    return 'saved';
  } catch (failure) {
    return failure instanceof ApiError && failure.status === 409 ? 'changed' : 'failed';
  }
};

const named = (label: string, outcomes: Map<string, Outcome>, outcome: Outcome) => {
  const paths = [...outcomes.keys()].filter((path) => outcomes.get(path) === outcome);

  return paths.length ? [`${label}: ${paths.join(', ')}.`] : [];
};

const summary = (outcomes: Map<string, Outcome>) => {
  const saved = [...outcomes.values()].filter((outcome) => outcome === 'saved').length;

  return [
    ...(saved ? [`Saved ${saved === 1 ? '1 file' : `${saved} files`}.`] : []),
    ...named('Changed on disk, so not saved', outcomes, 'changed'),
    ...named('Couldn’t save', outcomes, 'failed'),
  ].join(' ');
};

const saving = new Set<string>();

const saveInTurn = async (
  folder: string,
  paths: readonly string[],
  onSaved: (saved: TextFile) => void,
) => {
  const outcomes = new Map<string, Outcome>();

  saving.add(folder);

  try {
    for (const path of paths) {
      const session = showingSession(draftKey(folder, path));

      outcomes.set(
        path,
        // oxlint-disable-next-line react-doctor/async-await-in-loop -- The server changes a folder one thing at a time anyway.
        await (session ? saveShowing(session) : saveKept(folder, path, onSaved)),
      );
    }
  } finally {
    saving.delete(folder);
  }

  return outcomes;
};

type SaveAll = {
  folder: string;
  /** The open files with unsaved edits. */
  paths: readonly string[];
  /** The file showing, whose status line says how it went. */
  file: string | undefined;
  /** A file saved while it wasn't showing, with no editor there to take it. */
  onSaved: (saved: TextFile) => void;
};

/** Saves each file through the normal checks. What went wrong, if anything, comes back as text. */
export const saveAllFiles = async ({ folder, paths, file, onSaved }: SaveAll) => {
  // A second go now would send the same edits from a revision about to go out of date, and that
  // reads as a change on disk.
  if (saving.has(folder)) return undefined;

  const outcomes = await saveInTurn(folder, paths, onSaved);
  const text = summary(outcomes);

  if ([...outcomes.values()].some((outcome) => outcome !== 'saved')) return text;

  const session = file ? showingSession(draftKey(folder, file)) : undefined;

  if (session) session.announce(text || 'Nothing to save');

  return undefined;
};
