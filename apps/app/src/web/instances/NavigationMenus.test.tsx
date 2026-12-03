/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { NavigationMenuExamples } from './NavigationMenuExamples.fixture';

// oxlint-disable-next-line visor/comments
// The directory picker as the desktop popover shows it; the phone sheet is the Chrome test's.
it('directory navigation on desktop retains names and details and chooses the requested directory', async () => {
  const { user, aria } = await renderWebComponent(<NavigationMenuExamples mode="folders" />);
  const trigger = () => screen.getByRole('button', { name: /^Directory: / });
  const output = () => document.querySelector('output');
  const directories = aria.createTester('Menu', { root: trigger(), interactionType: 'mouse' });

  const directory = (path: string) => {
    const item = document.querySelector<HTMLElement>(`[role=menuitemradio][data-key="${path}"]`);

    if (!item) throw new Error(`No directory ${path}.`);

    return item;
  };

  await directories.open();
  expect(document.querySelector('.code-folder-popover')).not.toBeNull();
  expect(trigger().getAttribute('aria-label')).toBe('Directory: Site · Project');
  expect(directory('/repos/site').getAttribute('aria-checked')).toBe('true');
  expect(
    directory('/repos/site/.worktrees/PROJ-1').querySelector('[slot="description"]')?.textContent,
  ).toBe('Worktree');

  await user.click(directory('/repos/site'));
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  expect(output()?.dataset.changes).toBe('0');

  await directories.open();
  act(() => directory('/repos/site/.worktrees/PROJ-1').focus());
  await user.keyboard('{Enter}');
  await waitFor(() => expect(output()?.textContent).toBe('/repos/site/.worktrees/PROJ-1'));
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  expect(trigger().textContent).toBe('PROJ-1 · Worktree');
  expect(trigger().getAttribute('aria-label')).toBe('Directory: PROJ-1 · Worktree');
  expect(output()?.dataset.changes).toBe('1');
  await waitFor(() => expect(document.activeElement).toBe(trigger()));
});
