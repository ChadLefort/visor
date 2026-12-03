import { mkdir } from 'node:fs/promises';

import type { Page } from '@playwright/test';
import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { SettingsSnapshot } from '@visor/shared/settings/settings';
import type { Capabilities } from '@visor/shared/tools/capabilities';
import { expect, fakeBackend } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { settingsFixture } from './fixtures.test-utils';

type HandleRequest = Parameters<typeof fakeBackend>[1];

/**
 * Keeps the heights the owner's Mac app saved from dragging the Instructions and stage prompt
 * editors before they filled their room, as if dragged before the page opens.
 */
export const keepDraggedHeights = (page: Page) =>
  page.addInitScript(() => {
    localStorage.setItem(
      'visor:markdown-editor:layout',
      JSON.stringify({
        state: { heights: { instructions: 538, 'What the agent is told': 226 } },
        version: 1,
      }),
    );
  });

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
    bundled: false,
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

      if (pathname === '/api/settings') {
        return Response.json({
          ...settingsFixture,
          settings: { ...settingsFixture.settings, ...settings },
          restartRequired: false,
        });
      }

      if (pathname === '/api/capabilities') return Response.json(capabilities);

      return undefined;
    },
    true,
  );
  await expect(page.locator('.settings-section-page')).toBeAttached();
};

export const settingsScreenshot = async (
  page: Page,
  name: string,
  clip?: { x: number; y: number; width: number; height: number },
) => {
  const directory = process.env.SETTINGS_SCREENSHOTS;

  if (!directory) return;

  await mkdir(directory, { recursive: true });
  await page.evaluate(() =>
    document.fonts.ready.then(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        }),
    ),
  );
  await page.screenshot({ path: `${directory}/${name}.png`, clip });
};

export const expectSettingsDocumentStill = async (page: Page) => {
  expect(await page.evaluate(() => document.scrollingElement?.scrollTop)).toBe(0);
  expect(
    await page.evaluate(() => (document.scrollingElement?.scrollHeight ?? Infinity) <= innerHeight),
  ).toBe(true);
};

type Box = [number, number, number, number];

export const rememberCounts = (page: Page, counts: Record<string, number>) =>
  page.addInitScript(
    (stored) => {
      localStorage.setItem('visor:settings:counts', stored);
    },
    JSON.stringify({ state: { counts }, version: 1 }),
  );

const sectionBoxes = (page: Page, more: readonly string[] = []) =>
  page.evaluate(
    (selectors) =>
      Object.fromEntries(
        selectors.map((selector) => [
          selector,
          [...document.querySelectorAll(selector)].map((element) => {
            const { left, top, width, height } = element.getBoundingClientRect();

            return [left, top, width, height].map(Math.round) as Box;
          }),
        ]),
      ),
    ['.settings-nav-groups', '.settings-page-header', '.settings-page-body > *', ...more],
  );

type HeldOptions = {
  width?: number;
  height?: number;
  settings?: Partial<SettingsSnapshot['settings']>;
};

export const openHeldSection = async (
  page: Page,
  openFixture: OpenFixture,
  section: string,
  answer: HandleRequest,
  { width = 1440, height = 900, settings = {} }: HeldOptions = {},
) => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  await page.setViewportSize({ width, height });
  await openSettings(page, openFixture, `/settings/${section}`, async (request) => {
    if (new URL(request.url).pathname === '/api/settings') {
      return Response.json({
        ...settingsFixture,
        settings: { ...settingsFixture.settings, ...settings },
        restartRequired: false,
      });
    }

    await held;

    return answer(request);
  });
  await expect(page.locator('.settings-section-page')).toBeAttached();

  return release;
};

// Once the fonts are in and two frames have drawn, so what's measured is what shows.
const settle = (page: Page) =>
  page.evaluate(() =>
    document.fonts.ready.then(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        }),
    ),
  );

export const expectSectionStill = async (
  page: Page,
  release: () => void,
  more: readonly string[] = [],
) => {
  await settle(page);

  const loading = await sectionBoxes(page, more);

  await page.evaluate((selectors) => {
    const frames: string[] = [];

    const record = () => {
      frames.push(
        JSON.stringify(
          selectors.map((selector) =>
            [...document.querySelectorAll(selector)].map((element) => {
              const { left, top, width, height } = element.getBoundingClientRect();

              return [left, top, width, height].map(Math.round);
            }),
          ),
        ),
      );
      Object.assign(window, { shiftFrames: frames });
      requestAnimationFrame(record);
    };

    requestAnimationFrame(record);
  }, Object.keys(loading));
  release();
  await expect(page.locator('[aria-busy="true"], .bone')).toHaveCount(0);
  await settle(page);

  const loaded = await sectionBoxes(page, more);

  const frames = await page.evaluate(() =>
    'shiftFrames' in window ? (window.shiftFrames as string[]) : [],
  );

  expect(loaded).toEqual(loading);
  expect(new Set(frames)).toEqual(new Set([JSON.stringify(Object.values(loading))]));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  return loaded;
};
