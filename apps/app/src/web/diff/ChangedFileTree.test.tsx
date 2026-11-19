/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { parsePatchFiles } from '@pierre/diffs';
import { screen, waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { useState } from 'react';

import { ChangedFileTree } from './ChangedFileTree';

const patch = ['src/a.ts', 'src/b.ts', 'docs/c.md']
  .map((name) =>
    [
      `diff --git a/${name} b/${name}`,
      `--- a/${name}`,
      `+++ b/${name}`,
      '@@ -1 +1 @@',
      '-old',
      '+new',
      '',
    ].join('\n'),
  )
  .join('\n');

const files = parsePatchFiles(patch, { throwOnError: true }).flatMap((entry) => entry.files);

// Each press adds a comment on docs/c.md, as a new review comment does.
const Fixture = () => {
  const [counts, setCounts] = useState(new Map<string, number>());

  return (
    <>
      <button
        type="button"
        onClick={() => setCounts(new Map([['docs/c.md', (counts.get('docs/c.md') ?? 0) + 1]]))}
      >
        Comment
      </button>
      <ChangedFileTree
        files={files}
        selected="docs/c.md"
        commentCounts={counts}
        onSelect={() => {}}
      />
    </>
  );
};

// Pierre draws the tree in a shadow root.
const item = (path: string) =>
  document
    .querySelector('file-tree-container')
    ?.shadowRoot?.querySelector<HTMLElement>(`[data-item-path="${path}"]`);

const state = () => ({
  src: item('src/')?.getAttribute('aria-expanded'),
  count: item('docs/c.md')?.querySelector('[data-item-section="decoration"]')?.textContent ?? '',
});

it('a new comment count shows on its file without opening folders the owner closed', async () => {
  const { user } = renderComponent(<Fixture />);

  await waitFor(() => expect(state().src).toBe('true'));

  const folder = item('src/');

  if (!folder) throw new Error('The src folder is missing.');

  await user.click(folder);
  await waitFor(() => expect(state().src).toBe('false'));

  const comment = screen.getByRole('button', { name: 'Comment' });

  await user.click(comment);
  await waitFor(() => expect(state().count).toBe('1'));
  await user.click(comment);
  await waitFor(() => expect(state().count).toBe('2'));
  expect(state().src).toBe('false');
});
