/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';

import { Markdown } from '~/web/shared/markdown/Markdown';
import { MarkdownMore } from '~/web/shared/markdown/markdown-more';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { commitMarkdown } from './commit-markdown';
import { gitBackend } from './git-backend.fixture';

it("a reply's commit ids that name a commit open it in the Git window, asked about in one request", async () => {
  const backend = gitBackend();

  const { user } = await renderWebComponent(
    <MarkdownMore value={commitMarkdown('TEST-431')}>
      <Markdown text="The greeting came in 81458c8, see `81458c8`, not in abcdef0123." />
    </MarkdownMore>,
    { handleRequest: backend.handle },
  );

  const chips = await screen.findAllByRole('button', { name: /^Commit 81458c8, TEST-431: Greet/ });

  expect(chips).toHaveLength(2);
  expect(document.body.textContent).toContain('abcdef0123');
  expect(screen.queryByRole('button', { name: /abcdef0123/ })).toBeNull();
  expect(
    backend.requests.filter(({ path }) => path === '/api/git/resolve').map(({ body }) => body),
  ).toEqual([{ hashes: ['81458c8', 'abcdef0123'] }]);

  await user.click(chips[0]);
  await waitFor(() =>
    expect(
      within(screen.getByRole('dialog')).getByRole('region', { name: /^Commit 81458c8/ }),
    ).toBeTruthy(),
  );
});
