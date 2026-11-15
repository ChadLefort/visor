import { type APIRequestContext, expect, type Page, test as base } from '@playwright/test';
import { DashboardSchema } from '@visor/shared/dashboard';
import { SettingsSnapshotSchema } from '@visor/shared/settings';
import { failIfTouched } from '@visor/testing/isolation';

import { freezeClock } from './visual/capture.fixture';

/** The demo Playwright started for this run, at the origin it printed as it started serving. */
export const demoOrigin = () => {
  const origin = process.env.VISOR_E2E_ORIGIN;

  if (!origin) throw new Error('No demo origin: run the tests with playwright.e2e.config.ts.');

  return origin;
};

const readJson = async (request: APIRequestContext, path: string) => {
  const response = await request.get(path);

  expect(response.status(), `GET ${path}`).toBe(200);

  return response.json();
};

export const readDashboard = async (request: APIRequestContext) =>
  DashboardSchema.parse(await readJson(request, '/api/dashboard'));

export const readSettings = async (request: APIRequestContext) =>
  SettingsSnapshotSchema.parse(await readJson(request, '/api/settings'));

/** Changes settings through the API, as the app's own page would. */
export const updateSettings = async (
  request: APIRequestContext,
  patch: Partial<Awaited<ReturnType<typeof readSettings>>['settings']>,
) => {
  const { revision, settings } = await readSettings(request);

  const response = await request.put('/api/settings', {
    // Writes need the app's own origin.
    headers: { origin: demoOrigin() },
    data: { revision, settings: { ...settings, ...patch } },
  });

  expect(response.status(), 'PUT /api/settings').toBe(200);
};

type Demo = {
  /** The demo's Git repository on disk, the project its tickets and chats work in. */
  repository: string;
};

/** Resolves once React has hydrated the page, so a click lands on a live control. */
const hydrated = (page: Page) =>
  expect(page.locator('html'), 'React hydrated the page').toHaveAttribute('data-hydrated', '');

/** Opens `path` in the app and waits for React to hydrate it. */
export const visit = async (page: Page, path: string) => {
  await page.goto(path);
  await hydrated(page);
};

/** Reloads the page and waits for React to hydrate it again. */
export const reload = async (page: Page) => {
  await page.reload();
  await hydrated(page);
};

/**
 * Playwright's test on the demo, which the config waited on until its scripted work was done: `demo`
 * describes it, and `page`'s clock is frozen at the demo's instant. Open pages with `visit`.
 */
export const test = base.extend<{ isolation: void }, { demo: Demo }>({
  // The config's guard refused a real CLI, home or host: the test that did it fails.
  isolation: [
    async ({}, use) => {
      await use();
      failIfTouched();
    },
    { auto: true },
  ],
  baseURL: async ({}, use) => use(demoOrigin()),
  page: async ({ page }, use) => {
    await freezeClock(page);
    await use(page);
  },
  demo: [
    async ({ playwright }, use) => {
      const request = await playwright.request.newContext({ baseURL: demoOrigin() });

      try {
        const project = (await readDashboard(request)).projects?.find(
          ({ name }) => name === 'test-chambers',
        );

        if (!project) throw new Error('The demo has no test-chambers project.');

        await use({ repository: project.path });
      } finally {
        await request.dispose();
      }
    },
    { scope: 'worker' },
  ],
});

export { expect };
