import { join } from 'node:path';

import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { parseAppearance, resolveTheme } from '@visor/shared/appearance/themes';
import { persistedSeed } from '@visor/ui/state/persisted.fixture';

import { demoWrite, expect, readDashboard, test as demoTest, visit } from '../demo.fixture';
import { firstPicks, fontsLoaded, THEMES } from './capture.fixture';

/**
 * The demo's test, whose pages leave the demo as they found it. Opening a finished conversation
 * marks it seen, which takes it out of Needs you on every page after, so a capture's sidebar would
 * depend on which tests ran before it. The page is told the server didn't take it.
 */
export const test = demoTest.extend({
  page: async ({ page }, use) => {
    await firstPicks(page);
    await page.route('**/api/conversations/seen', (route) =>
      route.fulfill({ json: { viewed: false } }),
    );
    await use(page);
  },
});

export { expect };

export const WIDE = { width: 1920, height: 1200 };

const liveAreas = (scope: Page | Locator): Locator[] => [
  scope.locator('time'),
  scope.locator('.home-row-meta'),
  scope.locator('.needs-you-action'),
  scope.getByRole('banner').getByRole('status'),
  scope.getByRole('button', { name: /^Notifications/ }),
  scope.getByRole('button', { name: /^Provider account limits/ }),
  scope.getByText(/^[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} [AP]M$/),
  scope.getByText(/visor-demo-/),
  scope.getByText(/^Boards and columns read/),
];

// A Markdown editor stands in with blank formatting buttons until its own code has loaded; only the real one is a toolbar.
const settled = async (scope: Page | Locator) => {
  await themeDrawn('page' in scope ? scope.page() : scope);
  await expect(scope.locator('.bone:visible'), 'skeletons have loaded').toHaveCount(0);
  await expect(
    scope.locator('.markdown-toolbar:not([role="toolbar"])'),
    'Markdown editors have loaded',
  ).toHaveCount(0);
};

const STYLE = join(import.meta.dirname, 'screens.css');

export const capture = async (page: Page, name: string, mask: Locator[] = []) => {
  await settled(page);
  await fontsLoaded(page);
  await expect(page).toHaveScreenshot(name, {
    mask: [...liveAreas(page), ...mask],
    stylePath: STYLE,
  });
};

export const capturePart = async (part: Locator, name: string, mask: Locator[] = []) => {
  await expect(part).toBeVisible();
  await settled(part);
  await fontsLoaded(part.page());
  await expect(part).toHaveScreenshot(name, {
    mask: [...liveAreas(part), ...mask],
    stylePath: STYLE,
  });
};

export const captureDialog = (page: Page, name: string, mask: Locator[] = []) =>
  capturePart(page.getByRole('dialog'), name, mask);

export const homeSettled = async (page: Page) => {
  const main = page.getByRole('main');

  await expect(
    main.getByRole('region', { name: 'Needs you' }).getByRole('listitem').first(),
  ).toBeVisible();
  await expect(main.getByRole('region', { name: 'Today' })).toBeAttached();
  await expect(main.locator('.home-card[aria-busy="true"]')).toHaveCount(0);
};

export const chatPath = async (request: APIRequestContext, summary: string) => {
  const chat = (await readDashboard(request)).chats?.find((item) => item.summary === summary);

  if (!chat) throw new Error(`The demo has no chat that starts "${summary}".`);

  return `/chat/${chat.key}`;
};

export const nextRun = (page: Page) => page.getByText(/^Next [A-Z][a-z]{2} \d/);

export const openCalendar = async (page: Page, view: 'month' | 'week' | 'agenda') => {
  // The demo's hourly cron runs at the minute the demo started, so its runs stay off the calendar,
  // as the filter on this device would leave them.
  await page.addInitScript(
    (value) => localStorage.setItem('visor:calendar:filter', value),
    persistedSeed({ kinds: ['run'], calendars: [], crons: [] }),
  );
  await visit(page, `/calendar?view=${view}`);

  await expect(page.getByRole('radio', { name: view, exact: false })).toBeChecked();
  await expect(
    page.getByRole('button', { name: /^Mandatory fun go\/no-go/ }).first(),
  ).toBeVisible();
};

export const LOGIN_CHAT =
  'People land back on /login after signing in. Can you fix it? It is TEST-428.';

const LINK = 'Link a todo, event, ticket or pull request';

export const linkPicker = (page: Page) => page.getByRole('dialog', { name: LINK });

export const openLinkPicker = async (page: Page) => {
  await expect(page.locator('.composer-wrap').getByRole('button', { name: LINK })).toHaveCount(0);
  await page.getByRole('button', { name: 'Everything linked' }).click();
  await page.getByRole('button', { name: 'Link something…' }).click();
  await expect(linkPicker(page).getByRole('group', { name: 'Pull requests' })).toBeVisible();
};

const savedAppearance = async (request: APIRequestContext) => {
  const appearance = parseAppearance((await readDashboard(request)).appearance);

  if (!appearance) throw new Error('The demo has no appearance.');

  return appearance;
};

const saveTheme = async (request: APIRequestContext, theme: string) => {
  await demoWrite(request, 'POST', '/api/appearance', {
    ...(await savedAppearance(request)),
    theme,
  });
};

const themeDrawn = async (page: Page) => {
  const { scheme } = resolveTheme(await savedAppearance(page.request));

  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme))
    .toBe(scheme);
};

export const inEachTheme = (define: (shot: (name: string) => string) => void) => {
  for (const theme of THEMES) {
    test.describe(theme, () => {
      if (theme !== 'one-dark') {
        test.beforeAll(({ request }) => saveTheme(request, theme));
        test.afterAll(({ request }) => saveTheme(request, 'one-dark'));
      }

      define((name) => `${theme}-${name}`);
    });
  }
};
