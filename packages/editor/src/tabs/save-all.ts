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
  directory: string,
  path: string,
  onSaved: (saved: TextFile) => void,
): Promise<Outcome> => {
  try {
    onSaved(await saveKeptFile(directory, path));

    return 'saved';
  } catch (error) {
    return error instanceof ApiError && error.status === 409 ? 'changed' : 'failed';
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
  directory: string,
  paths: readonly string[],
  onSaved: (saved: TextFile) => void,
) => {
  const outcomes = new Map<string, Outcome>();

  saving.add(directory);

  try {
    for (const path of paths) {
      const session = showingSession(draftKey(directory, path));

      outcomes.set(
        path,
        // oxlint-disable-next-line react-doctor/async-await-in-loop -- The server changes a directory one thing at a time anyway.
        await (session ? saveShowing(session) : saveKept(directory, path, onSaved)),
      );
    }
  } finally {
    saving.delete(directory);
  }

  return outcomes;
};

type SaveAll = {
  folder: string;
  paths: readonly string[];
  file: string | undefined;
  onSaved: (saved: TextFile) => void;
};

export const saveAllFiles = async ({ folder: directory, paths, file, onSaved }: SaveAll) => {
  // A second go now would send the same edits from a revision about to go out of date, and that
  // reads as a change on disk.
  if (saving.has(directory)) return undefined;

  const outcomes = await saveInTurn(directory, paths, onSaved);
  const text = summary(outcomes);

  if ([...outcomes.values()].some((outcome) => outcome !== 'saved')) return text;

  const session = file ? showingSession(draftKey(directory, file)) : undefined;

  if (session) session.announce(text || 'Nothing to save');

  return undefined;
};
