import type { Page } from '@playwright/test';
import type { CopilotUsageSources } from '@visor/shared/models/provider-usage';
import type { SettingsSnapshot } from '@visor/shared/settings';
import {
  expect,
  fakeBackend,
  type OpenFixture,
  sheetAtRest,
  sheetSettled,
  test,
} from '@visor/testing/browser.fixture';

import { settingsFixture } from '~/web/settings/fixtures.test-utils';

const snapshot: SettingsSnapshot = {
  ...settingsFixture,
  settings: { ...settingsFixture.settings, setupRerun: true },
  restartRequired: false,
};

const copilot = {
  id: 'github-copilot',
  name: 'GitHub Copilot',
  signIn: 'GitHub Copilot',
  apiKey: false,
  configured: true,
  signOut: true,
};

// Copilot signed in, with an organization that gives the seat and one this login can't read.
const openCopilotMenu = async (
  page: Page,
  openFixture: OpenFixture,
  viewport = { width: 1280, height: 900 },
) => {
  const chosen: unknown[] = [];

  let sources: CopilotUsageSources = {
    organization: null,
    github: 'ready',
    organizations: [
      { login: 'acme', readable: true },
      { login: 'other-org', readable: false },
    ],
  };

  await fakeBackend(page, async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings') return Response.json(snapshot);

    if (pathname === '/api/setup/models')
      return Response.json({ providers: [copilot], models: [] });

    if (pathname === '/api/usage') return Response.json([]);

    if (pathname === '/api/usage/copilot' && request.method === 'PUT') {
      const choice = (await request.json()) as { organization: string | null };

      chosen.push(choice);
      sources = { ...sources, organization: choice.organization };

      return Response.json({ ok: true });
    }

    if (pathname === '/api/usage/copilot') return Response.json(sources);

    return undefined;
  });
  // Setup's steps show beside the page only on a wide screen, so Models opens there first.
  await page.setViewportSize({ width: 1280, height: 900 });
  await openFixture(new URL('../../setup/SetupPage.fixture.tsx', import.meta.url));
  await page.locator('.setup-steps button').filter({ hasText: 'Models' }).click();
  await page.setViewportSize(viewport);
  await page.getByRole('button', { name: 'More for GitHub Copilot' }).click();

  return chosen;
};

const inViewport = async (page: Page, name: RegExp) => {
  const box = await page.getByRole('menuitemradio', { name }).boundingBox();
  const viewport = page.viewportSize();

  expect(box).not.toBeNull();
  expect((box?.x ?? -1) >= 0 && (box?.y ?? -1) >= 0).toBe(true);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(viewport?.width ?? 0);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(viewport?.height ?? 0);
};

test('Copilot’s menu picks an organization’s pool, and shows it chosen when opened again', async ({
  page,
  openFixture,
}) => {
  const chosen = await openCopilotMenu(page, openFixture);

  await expect(page.getByText('Usage from')).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: /Personal/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByRole('menuitemradio', { name: /other-org/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await inViewport(page, /other-org/);

  await page.getByRole('menuitemradio', { name: /acme/ }).click();
  await expect.poll(() => chosen).toEqual([{ organization: 'acme' }]);
  await expect(page.getByRole('menu')).toBeHidden();

  await page.getByRole('button', { name: 'More for GitHub Copilot' }).click();
  await expect(page.getByRole('menuitemradio', { name: /acme/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the choices fit on screen, each one tall enough to tap', async ({ page, openFixture }) => {
    await openCopilotMenu(page, openFixture, { width: 390, height: 844 });
    await sheetSettled(page);
    await sheetAtRest(page);

    for (const name of [/Personal/, /acme/, /other-org/]) {
      await inViewport(page, name);

      const box = await page.getByRole('menuitemradio', { name }).boundingBox();

      expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(44);
    }
  });
});
