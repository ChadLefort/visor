import { expect, test } from 'bun:test';

import {
  applyCodeEdits,
  type CodeReplaceFile,
  type CodeReplaceResult,
} from '@visor/shared/code/code';

import { applyReplace, outcomeText, type ReplaceAccess, undoReplace } from './replace-apply';
import { type FilePick, pickedFiles, replaceRows } from './replace-plan';

// Files as text on a pretend disk, written through the same revision rule as the server's.
const disk = (files: Record<string, string>, dirty: string[] = []) => {
  const revisions = new Map(Object.keys(files).map((path) => [path, 1]));
  const saved: string[] = [];

  const access: ReplaceAccess = {
    read: async (path) => {
      const text = files[path];

      if (text === undefined) throw new Error('No such file');

      if (path.endsWith('.bin')) return { path, size: 1, unavailable: 'binary' };

      return { path, size: text.length, text, revision: `r${revisions.get(path)}` };
    },
    isDirty: (path) => dirty.includes(path),
    write: async (changes: readonly CodeReplaceFile[]) =>
      changes.map(({ path, revision, edits }): CodeReplaceResult => {
        if (revision !== `r${revisions.get(path)}`)
          return { path, ok: false, reason: 'changed', message: 'Changed.' };

        if (path.endsWith('read-only.ts'))
          return { path, ok: false, reason: 'failed', message: 'This file is read-only.' };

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

// What grep would have shown for this word in these files.
const search = (files: Record<string, string>, query: string, replacement: string) =>
  pickedFiles(
    replaceRows(
      Object.entries(files).flatMap(([path, text]) =>
        text.split('\n').flatMap((raw, index) => {
          const line = raw.replace(/\r$/, '');
          const start = line.indexOf(query);

          return start < 0
            ? []
            : [
                {
                  path,
                  line: index + 1,
                  text: line,
                  ranges: [[start, start + query.length]] as [number, number][],
                },
              ];
        }),
      ),
      { mode: 'plain', query, replacement },
    ),
    new Set(),
  );

test('it replaces what was shown and says so', async () => {
  const { files, saved, access } = disk({ 'a.ts': 'foo\nbar\nfoo x\n', 'b.ts': 'foo\n' });
  const outcome = await applyReplace(search(files, 'foo', 'bazz'), access);

  expect(files).toEqual({ 'a.ts': 'bazz\nbar\nbazz x\n', 'b.ts': 'bazz\n' });
  expect(outcomeText('Replaced', outcome)).toBe('Replaced 3 in 2 files.');
  expect(saved).toEqual(['a.ts=bazz\nbar\nbazz x\n', 'b.ts=bazz\n']);
});

test('CRLF stays as it was, even a mix of endings', async () => {
  const { files, access } = disk({ 'a.ts': 'foo\r\nbar\nfoo\r\n' });

  await applyReplace(search(files, 'foo', 'x'), access);

  expect(files['a.ts']).toBe('x\r\nbar\nx\r\n');
});

test('a file with unsaved edits is left out and named', async () => {
  const { files, access } = disk({ 'a.ts': 'foo\n', 'b.ts': 'foo\n' }, ['a.ts']);
  const outcome = await applyReplace(search(files, 'foo', 'bar'), access);

  expect(files).toEqual({ 'a.ts': 'foo\n', 'b.ts': 'bar\n' });
  expect(outcomeText('Replaced', outcome)).toBe(
    'Replaced 1 in 1 file. Skipped a.ts, which has unsaved edits.',
  );
});

test('a file edited while the others were read drops out at the last moment', async () => {
  const dirty: string[] = [];
  const { files, access } = disk({ 'a.ts': 'foo\n', 'b.ts': 'foo\n' }, dirty);

  const { read } = access;

  access.read = async (path) => {
    const file = await read(path);

    dirty.push('a.ts');

    return file;
  };

  const outcome = await applyReplace(search(files, 'foo', 'bar'), access);

  expect(files['a.ts']).toBe('foo\n');
  expect(outcomeText('Replaced', outcome)).toContain('Skipped a.ts, which has unsaved edits.');
});

test('a line changed since the search is named, and the others still go', async () => {
  const { files, access, change } = disk({ 'a.ts': 'foo\n', 'b.ts': 'foo\n' });
  const picks = search(files, 'foo', 'bar');

  change('a.ts', 'something else\n');

  const outcome = await applyReplace(picks, access);

  expect(files).toEqual({ 'a.ts': 'something else\n', 'b.ts': 'bar\n' });
  expect(outcomeText('Replaced', outcome)).toBe(
    'Replaced 1 in 1 file. Skipped a.ts, which changed on disk.',
  );
});

test('a file that fails its revision check after being read is named too', async () => {
  const { files, access, change } = disk({ 'a.ts': 'foo\n', 'b.ts': 'foo\n' });
  const { write } = access;

  access.write = (changes) => {
    change('a.ts', 'foo changed\n');

    return write(changes);
  };

  const outcome = await applyReplace(search(files, 'foo', 'bar'), access);

  expect(files).toEqual({ 'a.ts': 'foo changed\n', 'b.ts': 'bar\n' });
  expect(outcomeText('Replaced', outcome)).toBe(
    'Replaced 1 in 1 file. Skipped a.ts, which changed on disk.',
  );
});

test('binary files, long lines, gone files and refused saves are each named', async () => {
  const { files, access } = disk({
    'a.bin': 'foo\n',
    'long.ts': `foo ${'x'.repeat(600)}\n`,
    'read-only.ts': 'foo\n',
    'ok.ts': 'foo\n',
  });

  // FFF shows a long line cut short, which isn't the whole line.
  const picks: FilePick[] = search(files, 'foo', 'bar').map((pick) =>
    pick.path === 'long.ts'
      ? {
          ...pick,
          matches: pick.matches.map((match) => ({ ...match, text: `foo ${'x'.repeat(508)}` })),
        }
      : pick,
  );

  const gone = { ...(picks[3] as FilePick), path: 'gone.ts' };
  const outcome = await applyReplace([...picks, gone], access);

  expect(outcomeText('Replaced', outcome)).toBe(
    'Replaced 1 in 1 file. Skipped long.ts, which has a line too long to replace here. ' +
      'Skipped a.bin, which is binary or over 2 MB. ' +
      'Couldn’t change gone.ts: No such file Couldn’t change read-only.ts: This file is read-only.',
  );
  expect(files['a.bin']).toBe('foo\n');
});

test('several files with the same problem are named together', async () => {
  const { files, access } = disk({ 'a.ts': 'foo\n', 'b.ts': 'foo\n' }, ['a.ts', 'b.ts']);
  const outcome = await applyReplace(search(files, 'foo', 'bar'), access);

  expect(outcomeText('Replaced', outcome)).toBe(
    'Nothing changed. Skipped a.ts, b.ts, which have unsaved edits.',
  );
  expect(outcome.undo).toEqual([]);
});

test('undo writes back exactly what was there', async () => {
  const before = { 'a.ts': 'foo foo\r\nbar\nfoo', 'b.ts': 'é foo\n' };
  const { files, saved, access } = disk({ ...before });

  const picks: FilePick[] = pickedFiles(
    replaceRows(
      [
        {
          path: 'a.ts',
          line: 1,
          text: 'foo foo',
          ranges: [
            [0, 3],
            [4, 7],
          ],
        },
        { path: 'a.ts', line: 3, text: 'foo', ranges: [[0, 3]] },
        { path: 'b.ts', line: 1, text: 'é foo', ranges: [[2, 5]] },
      ],
      { mode: 'plain', query: 'foo', replacement: 'longer' },
    ),
    new Set(),
  );

  const { undo } = await applyReplace(picks, access);

  expect(files['a.ts']).toBe('longer longer\r\nbar\nlonger');

  const outcome = await undoReplace(undo, access);

  expect(files).toEqual(before);
  expect(outcomeText('Undid', outcome)).toBe('Undid 4 in 2 files.');
  expect(saved.at(-1)).toBe('b.ts=é foo\n');
});

test('undo fails for a file changed since, or now being edited, and only that file', async () => {
  const dirty: string[] = [];

  const { files, access, change } = disk(
    { 'a.ts': 'foo\n', 'b.ts': 'foo\n', 'c.ts': 'foo\n' },
    dirty,
  );

  const { undo } = await applyReplace(search(files, 'foo', 'bar'), access);

  change('a.ts', 'an agent got here\n');
  dirty.push('b.ts');

  const outcome = await undoReplace(undo, access);

  expect(files).toEqual({ 'a.ts': 'an agent got here\n', 'b.ts': 'bar\n', 'c.ts': 'foo\n' });
  expect(outcomeText('Undid', outcome)).toBe(
    'Undid 1 in 1 file. Skipped b.ts, which has unsaved edits. Skipped a.ts, which changed on disk.',
  );
});
