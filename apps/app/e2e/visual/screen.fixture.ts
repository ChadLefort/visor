import { join } from 'node:path';

import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { parseAppearance, resolveTheme } from '@visor/shared/appearance/themes';

import { demoOrigin, expect, readDashboard, test as demoTest } from '../demo.fixture';
import { fontsLoaded } from './capture.fixture';

/**
 * The demo's test, whose pages leave the demo as they found it. Opening a finished conversation
 * marks it seen, which takes it out of Needs you on every page after, so a capture's sidebar would
 * depend on which tests ran before it. The page is told the server didn't take it.
 */
export const test = demoTest.extend({
  page: async ({ page }, use) => {
    // Keep random picks like Home's greeting on their first everyday line for stable baselines.
    await page.addInitScript(() => {
      let step = 0;

      Math.random = () => {
        step = (step + 1) % 1_000_000;

        return (step - 1) * 1e-9;
      };
    });
    await page.route('**/api/conversations/seen', (route) =>
      route.fulfill({ json: { viewed: false } }),
    );
    await use(page);
  },
});

export { expect };

/** The wide desktop, for the views whose layout changes past a laptop's width. */
export const WIDE = { width: 1920, height: 1200 };

/**
 * What still moves with the run while the demo's seeds and the page's clock share one instant:
 * times the server stamps as things happen, Needs you's relative labels, the connection status,
 * usage limits and notifications.
 */
const liveAreas = (scope: Page | Locator): Locator[] => [
  scope.locator('time'),
  scope.locator('.home-row-meta'),
  scope.locator('.needs-you-action'),
  scope.getByRole('banner').getByRole('status'),
  scope.getByRole('button', { name: /^Notifications/ }),
  scope.getByRole('button', { name: /^Provider account limits/ }),
  // Dates the server wrote when it ran, like when a ticket started.
  scope.getByText(/^[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} [AP]M$/),
];

/**
 * Waits until the page draws in the saved theme and every skeleton bone in `scope` has given way to
 * what it stood for. A Markdown editor stands in with blank formatting buttons until its own code
 * has loaded, and only the real one is a toolbar.
 */
const settled = async (scope: Page | Locator) => {
  await themeDrawn('page' in scope ? scope.page() : scope);
  await expect(scope.locator('.bone:visible'), 'skeletons have loaded').toHaveCount(0);
  await expect(
    scope.locator('.markdown-toolbar:not([role="toolbar"])'),
    'Markdown editors have loaded',
  ).toHaveCount(0);
};

const STYLE = join(import.meta.dirname, 'screens.css');

/** The whole page, with the live areas masked. */
export const capture = async (page: Page, name: string, mask: Locator[] = []) => {
  await settled(page);
  await fontsLoaded(page);
  await expect(page).toHaveScreenshot(name, {
    mask: [...liveAreas(page), ...mask],
    stylePath: STYLE,
  });
};

/** Only `part` of the page, for a menu, sheet or dialog the page's masks behind it would cover. */
export const capturePart = async (part: Locator, name: string, mask: Locator[] = []) => {
  await expect(part).toBeVisible();
  await settled(part);
  await fontsLoaded(part.page());
  await expect(part).toHaveScreenshot(name, {
    mask: [...liveAreas(part), ...mask],
    stylePath: STYLE,
  });
};

/** Only the open sheet or dialog. */
export const captureDialog = (page: Page, name: string, mask: Locator[] = []) =>
  capturePart(page.getByRole('dialog'), name, mask);

/** Home's cards hold bones until their own sources answer, so wait until each has said its piece. */
export const homeSettled = async (page: Page) => {
  const main = page.getByRole('main');

  await expect(
    main.getByRole('region', { name: 'Needs you' }).getByRole('listitem').first(),
  ).toBeVisible();
  await expect(main.getByRole('region', { name: 'Today' })).toBeAttached();
  await expect(main.locator('.home-card[aria-busy="true"]')).toHaveCount(0);
};

/** A seeded chat's address, by the message that started it. */
export const chatPath = async (request: APIRequestContext, summary: string) => {
  const chat = (await readDashboard(request)).chats?.find((item) => item.summary === summary);

  if (!chat) throw new Error(`The demo has no chat that starts "${summary}".`);

  return `/chat/${chat.key}`;
};

// The chat about TEST-428: it reads the code, edits it, links the ticket and a pull request, draws a
// diagram and answers with a code block and a table.
export const LOGIN_CHAT =
  'People land back on /login after signing in. Can you fix it? It is TEST-428.';

const LINK = 'Link a todo, event, ticket or pull request';

/** The chat's link picker, a popover on a laptop and a sheet on a phone. */
export const linkPicker = (page: Page) => page.getByRole('dialog', { name: LINK });

/**
 * Opens a chat's "+ Link" from its header, or its run details on a phone, which the composer doesn't
 * repeat, once its pull requests show.
 */
export const openLinkPicker = async (page: Page) => {
  await expect(page.locator('.composer-wrap').getByRole('button', { name: LINK })).toHaveCount(0);
  await page.getByRole('button', { name: LINK }).click();
  await expect(linkPicker(page).getByRole('group', { name: 'Pull requests' })).toBeVisible();
};

/** The default, One Dark, and the light theme the stories are also captured in. */
const THEMES = ['one-dark', 'github-light'] as const;

const savedAppearance = async (request: APIRequestContext) => {
  const appearance = parseAppearance((await readDashboard(request)).appearance);

  if (!appearance) throw new Error('The demo has no appearance.');

  return appearance;
};

const saveTheme = async (request: APIRequestContext, theme: string) => {
  const response = await request.post('/api/appearance', {
    // Writes need the app's own origin.
    headers: { origin: demoOrigin() },
    data: { ...(await savedAppearance(request)), theme },
  });

  expect(response.status(), 'POST /api/appearance').toBe(200);
};

/**
 * A new page draws in the theme it cached last, One Dark in a fresh browser, until the dashboard
 * says which is saved, so a capture waits until the page has drawn the saved one.
 */
const themeDrawn = async (page: Page) => {
  const { scheme } = resolveTheme(await savedAppearance(page.request));

  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme))
    .toBe(scheme);
};

/**
 * Adds the tests `define` describes once in each theme, each baseline named for its theme.
 * Every test shares one demo, so the light theme is saved for its own tests and put back after them.
 */
export const inEachTheme = (define: (shot: (name: string) => string) => void) => {
  for (const theme of THEMES)
    test.describe(theme, () => {
      if (theme !== 'one-dark') {
        test.beforeAll(({ request }) => saveTheme(request, theme));
        test.afterAll(({ request }) => saveTheme(request, 'one-dark'));
      }

      define((name) => `${theme}-${name}`);
    });
};
