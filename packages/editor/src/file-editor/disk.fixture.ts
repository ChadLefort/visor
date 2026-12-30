import { applyCodeEdits } from '@visor/shared/code/code';
import type { CodeReplaceFile, CodeReplaceResult } from '@visor/shared/code/code';

import type { FileAccess } from './file-edits';

export const disk = (files: Record<string, string>, dirty: string[] = []) => {
  const revisions = new Map(Object.keys(files).map((path) => [path, 1]));
  const saved: string[] = [];

  const access: FileAccess = {
    read: async (path) => {
      const text = files[path];

      if (text === undefined) throw new Error('No such file');

      if (path.endsWith('.bin')) {
        return { path, size: 1, unavailable: 'This looks like a binary file.' };
      }

      return { path, size: text.length, text, revision: `r${revisions.get(path)}` };
    },
    isDirty: (path) => dirty.includes(path),
    write: async (changes: readonly CodeReplaceFile[]) =>
      changes.map(({ path, revision, edits }): CodeReplaceResult => {
        if (revision !== `r${revisions.get(path)}`) {
          return { path, ok: false, reason: 'changed', message: 'Changed.' };
        }

        if (path.endsWith('read-only.ts')) {
          return { path, ok: false, reason: 'failed', message: 'This file is read-only.' };
        }

        files[path] = applyCodeEdits(files[path] ?? '', edits);
        revisions.set(path, (revisions.get(path) ?? 0) + 1);

        return { path, ok: true, revision: `r${revisions.get(path)}`, size: 1 };
      }),
    saved: (file) => saved.push(`${file.path}=${file.text}`),
  };

  return {
    files,
    saved,
    access,
    change: (path: string, text: string) => {
      files[path] = text;
      revisions.set(path, (revisions.get(path) ?? 0) + 1);
    },
  };
};
