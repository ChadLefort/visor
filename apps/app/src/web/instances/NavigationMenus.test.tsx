/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';

import { renderWebComponent } from '@/web/testing/render.fixture';

import { NavigationMenuExamples } from './NavigationMenuExamples.fixture';

// The folder picker as the desktop popover shows it; the phone sheet is the Chrome test's.
it('folder navigation on desktop retains names and details and chooses the requested folder', async () => {
  const { user, aria } = await renderWebComponent(<NavigationMenuExamples mode="folders" />);
  const trigger = () => screen.getByRole('button', { name: /^Folder: / });
  const output = () => document.querySelector('output');
  const folders = aria.createTester('Menu', { root: trigger(), interactionType: 'mouse' });

  const folder = (path: string) => {
    const item = document.querySelector<HTMLElement>(`[role=menuitemradio][data-key="${path}"]`);

    if (!item) throw new Error(`No folder ${path}.`);

    return item;
  };

  await folders.open();
  expect(document.querySelector('.code-folder-popover')).not.toBeNull();
  expect(trigger().getAttribute('aria-label')).toBe('Folder: Site · Project');
  expect(folder('/repos/site').getAttribute('aria-checked')).toBe('true');
  expect(
    folder('/repos/site/.worktrees/PROJ-1').querySelector('[slot="description"]')?.textContent,
  ).toBe('Worktree');

  await user.click(folder('/repos/site'));
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  expect(output()?.dataset.changes).toBe('0');

  await folders.open();
  act(() => folder('/repos/site/.worktrees/PROJ-1').focus());
  await user.keyboard('{Enter}');
  await waitFor(() => expect(output()?.textContent).toBe('/repos/site/.worktrees/PROJ-1'));
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  expect(trigger().textContent).toBe('PROJ-1 · Worktree');
  expect(trigger().getAttribute('aria-label')).toBe('Folder: PROJ-1 · Worktree');
  expect(output()?.dataset.changes).toBe('1');
  await waitFor(() => expect(document.activeElement).toBe(trigger()));
});
