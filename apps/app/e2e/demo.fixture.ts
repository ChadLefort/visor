import { expect, test as base } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { DashboardSchema } from '@visor/shared/home/dashboard';
import { SettingsSnapshotSchema } from '@visor/shared/settings/settings';
import { failIfTouched } from '@visor/testing/isolation/isolation';

import { freezeClock } from './visual/capture.fixture';

const demoOrigin = () => {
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

// Writes need the app's own origin.
export const demoWrite = async (
  request: APIRequestContext,
  method: 'POST' | 'PUT',
  path: string,
  data: unknown,
  status = 200,
) => {
  const response = await request.fetch(path, { method, headers: { origin: demoOrigin() }, data });

  expect(response.status(), `${method} ${path}`).toBe(status);

  return response;
};

export const updateSettings = async (
  request: APIRequestContext,
  patch: Partial<Awaited<ReturnType<typeof readSettings>>['settings']>,
) => {
  const { revision, settings } = await readSettings(request);

  await demoWrite(request, 'PUT', '/api/settings', {
    revision,
    settings: { ...settings, ...patch },
  });
};

type Demo = {
  repository: string;
};

const hydrated = (page: Page) =>
  expect(page.locator('html'), 'React hydrated the page').toHaveAttribute('data-hydrated', '');

export const visit = async (page: Page, path: string) => {
  await page.goto(path);
  await hydrated(page);
};

export const reload = async (page: Page) => {
  await page.reload();
  await hydrated(page);
};

export const test = base.extend<{ isolation: void }, { demo: Demo }>({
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
