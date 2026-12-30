/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';

import { renderSettings } from './settings-page.fixture';
import { fakeSettings } from './settings-server.fixture';

it('saves the search engine at once, and the standard one as absent', async () => {
  const settings = fakeSettings();
  const page = await renderSettings('/settings/browser', settings.handleRequest);

  await screen.findByRole('textbox', { name: /Chrome debugging address/ });

  const choose = async (shown: string, name: string) => {
    await page.user.click(
      await screen.findByRole('button', { name: new RegExp(`^${shown} Search engine`) }),
    );
    await page.user.click(await screen.findByRole('option', { name }));
  };

  await choose('DuckDuckGo', 'Brave');
  await waitFor(() => expect(settings.snapshot().settings.searchEngine).toBe('brave'));

  await choose('Brave', 'DuckDuckGo');
  await waitFor(() => expect(settings.saves).toHaveLength(2));
  expect('searchEngine' in (settings.saves[1]?.settings ?? {})).toBe(false);
});
