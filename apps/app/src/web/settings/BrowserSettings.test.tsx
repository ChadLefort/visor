/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import type { DesktopBrowserBridge } from '~/desktop/interactions';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { BrowserSettings } from './BrowserSettings';
import { settingsFixture } from './fixtures.test-utils';
import { renderSettings } from './settings-page.fixture';
import { fakeSettings } from './settings-server.fixture';

const LINKED_PANE = /^Let linked instances use this (Mac|computer)'s browser pane/;

const OWN_PAGE = { restartBackend: () => {} };

it('saves the linked pane switch at once, and off saves it as absent', async () => {
  const settings = fakeSettings();

  const page = await renderSettings(
    '/settings/browser',
    settings.handleRequest,
    undefined,
    OWN_PAGE,
  );

  const linked = await screen.findByRole<HTMLInputElement>('switch', { name: LINKED_PANE });

  expect(linked.checked).toBe(false);
  await page.user.click(linked);

  await waitFor(() => expect(settings.snapshot().settings.linkedBrowserPane).toBe(true));
  expect(settings.saves).toHaveLength(1);
  expect(linked.checked).toBe(true);
  expect(document.querySelector('.settings-save')).toBeNull();

  await page.user.click(linked);

  await waitFor(() => expect(settings.saves).toHaveLength(2));
  expect('linkedBrowserPane' in (settings.saves[1]?.settings ?? {})).toBe(false);
});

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

it("opens at the linked pane switch for the lend-pane toast's link", async () => {
  await renderSettings(
    '/settings/browser?setting=linkedBrowserPane',
    fakeSettings().handleRequest,
    undefined,
    OWN_PAGE,
  );

  const linked = await screen.findByRole('switch', { name: LINKED_PANE });

  await waitFor(() => expect(document.activeElement).toBe(linked));
});

const PLACES: [string, DesktopBrowserBridge | undefined][] = [
  ['in a browser', undefined],
  ["on another instance's page in the window", fakeDesktopBridge()],
  [
    'in an app without a pane',
    fakeDesktopBridge({
      ...OWN_PAGE,
      capabilities: { notifications: true, windowLook: false, frame: false, pane: false },
    }),
  ],
];

for (const [place, desktop] of PLACES) {
  it(`doesn't offer the linked pane ${place}`, async () => {
    await renderWebComponent(
      <BrowserSettings value={settingsFixture.settings} onChange={() => {}} disabled={false} />,
      { desktop, handleRequest: fakeSettings().handleRequest },
    );

    expect(await screen.findByRole('textbox', { name: /Chrome debugging address/ })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: LINKED_PANE })).toBeNull();
  });
}
