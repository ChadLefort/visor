import { expect, test } from 'bun:test';

import { applyCodeEdits } from '@visor/shared/code/code';
import type { CodeReplaceFile, CodeReplaceResult } from '@visor/shared/code/code';

import { prepareFileEdits, problemsText, writeFileEdits } from './file-edits';
import type { FileAccess } from './file-edits';

const disk = (files: Record<string, string>) => {
  const revisions = new Map(Object.keys(files).map((path) => [path, 1]));

  const access: FileAccess = {
    read: async (path) => {
      const text = files[path];

      if (text === undefined) throw new Error('No such file');

      if (path.endsWith('.bin')) {
        return { path, size: 1, unavailable: 'This looks like a binary file.' };
      }

      return { path, size: text.length, text, revision: `r${revisions.get(path)}` };
    },
    isDirty: () => false,
    write: async (changes: readonly CodeReplaceFile[]) =>
      changes.map(({ path, revision, edits }): CodeReplaceResult => {
        if (revision !== `r${revisions.get(path)}`) {
          return { path, ok: false, reason: 'changed', message: 'Changed.' };
        }

        files[path] = applyCodeEdits(files[path] ?? '', edits);
        revisions.set(path, (revisions.get(path) ?? 0) + 1);

        return { path, ok: true, revision: `r${revisions.get(path)}`, size: 1 };
      }),
    saved: () => {},
  };

  return {
    files,
    access,
    change: (path: string, text: string) => {
      files[path] = text;
      revisions.set(path, (revisions.get(path) ?? 0) + 1);
    },
  };
};

const at = (line: number, character: number) => ({ line, character });

const edit = (from: [number, number], to: [number, number], newText: string) => ({
  range: { start: at(...from), end: at(...to) },
  newText,
});

test('a language server’s edits land in a CRLF file, in the order they came at one place', async () => {
  const { files, access } = disk({ 'a.ts': 'one\r\ntwo\r\n' });

  const { prepared, problems } = await prepareFileEdits(access, [
    {
      path: 'a.ts',
      edits: [edit([1, 0], [1, 3], 'x\ny'), edit([0, 0], [0, 0], 'a'), edit([0, 0], [0, 0], 'b')],
    },
  ]);

  expect(problems).toEqual([]);
  expect(prepared.map(({ after }) => after)).toEqual(['abone\r\nx\r\ny\r\n']);

  await writeFileEdits(prepared, access);

  expect(files['a.ts']).toBe('abone\r\nx\r\ny\r\n');
});

test('a file with nothing to change is left out, so it can’t spoil the others', async () => {
  const { access } = disk({ 'a.ts': 'one\n', 'b.ts': 'two\n' });

  const { prepared } = await prepareFileEdits(access, [
    { path: 'a.ts', edits: [] },
    { path: 'b.ts', edits: [edit([0, 0], [0, 3], 'three')] },
  ]);

  expect(prepared.map(({ change }) => change.path)).toEqual(['b.ts']);
});

test('a file that can’t be read is named with the reason', async () => {
  const { access } = disk({ 'a.bin': 'one\n' });

  const { prepared, problems } = await prepareFileEdits(access, [
    { path: 'a.bin', edits: [edit([0, 0], [0, 3], 'x')] },
    { path: 'gone.ts', edits: [edit([0, 0], [0, 3], 'x')] },
  ]);

  expect(prepared).toEqual([]);
  expect(problemsText(problems)).toBe(
    'Couldn’t change a.bin: This looks like a binary file. Couldn’t change gone.ts: No such file',
  );
});

test('a file changed since it was read is named, and a failed write keeps its message', async () => {
  const { files, access, change } = disk({ 'a.ts': 'one\n', 'b.ts': 'two\n' });

  const { prepared } = await prepareFileEdits(access, [
    { path: 'a.ts', edits: [edit([0, 0], [0, 3], 'x')] },
    { path: 'b.ts', edits: [edit([0, 0], [0, 3], 'y')] },
  ]);

  change('a.ts', 'someone else\n');

  const outcome = await writeFileEdits(prepared, access);

  expect(files).toEqual({ 'a.ts': 'someone else\n', 'b.ts': 'y\n' });
  expect(problemsText(outcome.problems)).toBe('Skipped a.ts, which changed on disk.');

  const refused = await writeFileEdits(outcome.undo, {
    ...access,
    write: async () => {
      throw new Error('The server is gone.');
    },
  });

  expect(problemsText(refused.problems)).toBe('Couldn’t change b.ts: The server is gone.');
  expect(files['b.ts']).toBe('y\n');
});
