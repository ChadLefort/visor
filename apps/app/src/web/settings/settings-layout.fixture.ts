import { mkdir } from 'node:fs/promises';

import type { Page } from '@playwright/test';
import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { Capabilities } from '@visor/shared/capabilities';
import type { SettingsSnapshot } from '@visor/shared/settings';
import { expect, fakeBackend, type OpenFixture } from '@visor/testing/browser.fixture';

import { settingsFixture } from './fixtures.test-utils';

type HandleRequest = Parameters<typeof fakeBackend>[1];

/** Opens Settings.fixture.tsx at `at`, like `/settings/tools`, with `handleRequest` as its backend. */
export const openSettings = async (
  page: Page,
  openFixture: OpenFixture,
  at: string,
  handleRequest: HandleRequest,
  layout = false,
) => {
  await fakeBackend(page, handleRequest);

  // The layout checks read the saved appearance from outside `/api/`.
  if (layout) await fakeBackend(page, handleRequest, '**/fixture-appearance');

  await openFixture(new URL('./Settings.fixture.tsx', import.meta.url), {
    search: `?at=${encodeURIComponent(at)}${layout ? '&layout' : ''}`,
  });
};

const capabilities: Capabilities = {
  webKeys: { brave: false, firecrawl: false },
  tools: Array.from({ length: 40 }, (_, index) => ({
    name: `tool_${index + 1}`,
    description: `Run fixture task ${index + 1}.`,
    required: false,
    deferred: false,
    tokens: 100,
  })),
  skills: Array.from({ length: 40 }, (_, index) => ({
    name: `skill-${index + 1}`,
    description: `Handle fixture workflow ${index + 1}.`,
    path: `/fixture/skills/skill-${index + 1}`,
    manualOnly: false,
    tokens: 50,
  })),
  mcpServers: Array.from({ length: 40 }, (_, index) => ({
    name: `server-${index + 1}`,
    description: `Fixture service ${index + 1}`,
    transport: 'stdio',
    status: 'connected',
    tools: 5,
  })),
};

/**
 * Opens a Settings section in the Mac app's frameless window, with long lists (forty projects
 * among them, from the fixture's dashboard) and an appearance the backend keeps, at `width` ×
 * `height`, with any `settings` changed from the fixture's.
 */
export const openSettingsLayout = async (
  page: Page,
  openFixture: OpenFixture,
  section = 'keyboard',
  width = 1920,
  height = 1200,
  settings: Partial<SettingsSnapshot['settings']> = {},
) => {
  let appearance = DEFAULT_APPEARANCE;

  await page.setViewportSize({ width, height });
  await openSettings(
    page,
    openFixture,
    `/settings/${section}`,
    async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/appearance') {
        appearance = await request.json();

        return Response.json(appearance);
      }

      if (pathname === '/fixture-appearance') return Response.json(appearance);

      if (pathname === '/api/settings')
        return Response.json({
          ...settingsFixture,
          settings: { ...settingsFixture.settings, ...settings },
          restartRequired: false,
        });

      if (pathname === '/api/capabilities') return Response.json(capabilities);

      return undefined;
    },
    true,
  );
  await expect(page.locator('.settings-section-page')).toBeAttached();
};

/** Saves a screenshot to `SETTINGS_SCREENSHOTS`, when it's set, for comparing layouts by eye. */
export const settingsScreenshot = async (page: Page, name: string) => {
  const directory = process.env.SETTINGS_SCREENSHOTS;

  if (!directory) return;

  await mkdir(directory, { recursive: true });
  await page.evaluate(() =>
    document.fonts.ready.then(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    ),
  );
  await page.screenshot({ path: `${directory}/${name}.png` });
};

export const expectSettingsDocumentStill = async (page: Page) => {
  expect(await page.evaluate(() => document.scrollingElement?.scrollTop)).toBe(0);
  expect(
    await page.evaluate(() => (document.scrollingElement?.scrollHeight ?? Infinity) <= innerHeight),
  ).toBe(true);
};
