/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { HELP_LINKS } from '@visor/shared/help/help-links';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import type { DesktopBrowserBridge } from '~/desktop/interactions';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { AppMenu } from './AppMenu';

const desktop = (bridge: Partial<DesktopBrowserBridge> = {}) =>
  fakeDesktopBridge({
    capabilities: {
      notifications: true,
      windowLook: false,
      frame: false,
      windowControls: true,
    },
    quit: () => {},
    ...bridge,
  });

const openMenu = async (bridge: DesktopBrowserBridge, onNavigate?: () => void) => {
  const page = await renderWebComponent(<AppMenu onNavigate={onNavigate} />, { desktop: bridge });

  const pick = async (name: string) => {
    await page.user.click(screen.getByRole('button', { name: 'Menu' }));
    await page.user.click(await screen.findByRole('menuitem', { name }));
  };

  return { ...page, pick };
};

it('opens Settings, restarts and quits', async () => {
  const did: string[] = [];

  const { pick, router } = await openMenu(
    desktop({ restartBackend: () => did.push('restart'), quit: () => did.push('quit') }),
  );

  await pick('Settings');
  expect(router.state.location.pathname).toBe('/settings');
  await pick('Restart Visor');
  await pick('Quit Visor');
  expect(did).toEqual(['restart', 'quit']);
});

it('leaves what covers the page when it goes to a new chat', async () => {
  let left = 0;

  const { pick } = await openMenu(desktop(), () => {
    left += 1;
  });

  await pick('New chat');
  expect(left).toBe(1);
});

it('links to the docs and the other help', async () => {
  const { user } = await openMenu(desktop());

  await user.click(screen.getByRole('button', { name: 'Menu' }));
  await screen.findByRole('menu', { name: 'Menu' });

  for (const { label, url } of HELP_LINKS) {
    expect(screen.getByRole('menuitem', { name: label }).getAttribute('href')).toBe(url);
  }
});

it('offers no restart of a Visor that runs elsewhere', async () => {
  const { user } = await openMenu(desktop());

  await user.click(screen.getByRole('button', { name: 'Menu' }));
  await screen.findByRole('menuitem', { name: 'Quit Visor' });
  expect(screen.queryByRole('menuitem', { name: 'Restart Visor' })).toBeNull();
});

it("isn't there in a browser or on a Mac, which has the menu bar", async () => {
  await renderWebComponent(<AppMenu />);
  expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();

  await renderWebComponent(<AppMenu />, { desktop: fakeDesktopBridge() });
  expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
});
