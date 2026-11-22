import { expect, test } from 'bun:test';

import { editDiffViews } from './edit-diff';

const patchOf = (path: string) =>
  [`--- a/${path}`, `+++ b/${path}`, '@@ -1,1 +1,1 @@', '-a', '+b', ''].join('\n');

const edit = (patch?: string) => ({
  path: 'src/cart.ts',
  edits: [
    { before: 'const a = 1;', after: 'const a = 2;' },
    { before: 'b', after: 'c\n' },
  ],
  ...(patch === undefined ? {} : { patch }),
  theme: 'one-dark-pro' as const,
  themeType: 'dark' as const,
});

test("an edit with the tool's patch draws that, with the file's own line numbers", () => {
  const [view, ...rest] = editDiffViews(edit(patchOf('src/cart.ts')));

  expect(rest).toEqual([]);
  expect(view).toMatchObject({ kind: 'patch', options: { theme: 'one-dark-pro' } });
});

test('without a patch of one file, each replacement draws as whole lines', () => {
  for (const patch of [undefined, 'not a patch', patchOf('a.ts') + patchOf('b.ts')]) {
    const views = editDiffViews(edit(patch));

    expect(views.map((view) => view.kind === 'files' && view.newFile.contents)).toEqual([
      'const a = 2;\n',
      'c\n',
    ]);
  }
});
