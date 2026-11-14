import {
  applyCodeEdits,
  type CodeFile,
  type CodeReplaceFile,
  type CodeReplaceResult,
} from '@visor/shared/code/code';
import { WorkflowControlError } from '@visor/shared/responses';

import type { CodeFileSave } from '../files/files';

type ReplaceAccess = {
  read: (path: string) => Promise<CodeFile>;
  save: (save: CodeFileSave) => Promise<{ revision: string; size: number }>;
};

const refused = (
  path: string,
  reason: 'changed' | 'failed',
  message: string,
): CodeReplaceResult => ({ path, ok: false, reason, message });

const replaceOne = async (
  { path, revision, edits }: CodeReplaceFile,
  { read, save }: ReplaceAccess,
): Promise<CodeReplaceResult> => {
  const file = await read(path);

  if (!('text' in file)) return refused(path, 'failed', file.unavailable);

  // The offsets are about that revision, so anything else isn't the text they were worked out on.
  if (file.revision !== revision)
    return refused(path, 'changed', 'This file changed on disk since it was read.');

  if ((edits.at(-1)?.to ?? 0) > file.text.length)
    return refused(path, 'failed', 'Those edits go past the end of the file.');

  const saved = await save({ path, revision, text: applyCodeEdits(file.text, edits) });

  return { path, ok: true, revision: saved.revision, size: saved.size };
};

const failure = (path: string, error: unknown) => {
  if (!(error instanceof WorkflowControlError))
    return refused(path, 'failed', 'Visor couldn’t save it.');

  return refused(path, error.code === 'stale' ? 'changed' : 'failed', error.message);
};

/**
 * Makes exactly what was asked in each file, through the checks of any save, and reports each on its
 * own. It never searches: the caller saw the text and worked out the edits, against this revision.
 */
export const replaceCodeFiles = async (
  files: readonly CodeReplaceFile[],
  access: ReplaceAccess,
) => {
  const results: CodeReplaceResult[] = [];

  for (const file of files) {
    results.push(await replaceOne(file, access).catch((error) => failure(file.path, error)));
  }

  return results;
};
