import type { Locator, Page } from '@playwright/test';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

// A split's run and its orchestrator open each other from the sidebar and the Runs panel whatever
// is open now, through the real workspace. Where one is a chat and the other staged work, a press
// crosses from Projects to Development or back; the open page's key read under the next page's
// view once sent it back where it came from.

const FIXTURE = new URL('./OpenRuns.fixture.tsx', import.meta.url);

const CHAT = 'chat-5b0d6f1e-2c3a-4d8e-9f10-1a2b3c4d5e6f';
const STAGED_RUN = '/development/task-6e5d4c3b-2a19-4807-b6f5-e4d3c2b1a090';
const CHAT_RUN = '/projects/chat-6e5d4c3b-2a19-4807-b6f5-e4d3c2b1a090';

// Each split as the fixture's `?split=` names it: its orchestrator's page and its run's.
const SPLITS = {
  chat: { orchestrator: `/projects/${CHAT}`, run: STAGED_RUN },
  staged: { orchestrator: `/development/${CHAT}`, run: CHAT_RUN },
  ticket: { orchestrator: '/development/TEST-512', run: STAGED_RUN },
  'ticket-chat': { orchestrator: '/development/TEST-512', run: CHAT_RUN },
} as const;

type Split = keyof typeof SPLITS;

const keyOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

const phone = (page: Page) => (page.viewportSize()?.width ?? 0) <= 760;

const sidebar = (page: Page) =>
  page.locator(phone(page) ? '.side-sheet-overlay' : '.desktop-ticket-sidebar');

// Opens the navigation sheet on a phone once any earlier one has gone; desktops show the sidebar.
const openNavigation = async (page: Page) => {
  if (!phone(page)) return;

  await expect(page.locator('.side-sheet-overlay[data-exiting]')).toHaveCount(0);

  if (await page.locator('.side-sheet-overlay').count()) return;

  await page.locator('[aria-label="Open navigation"]:visible').first().tap();
  await expect(page.locator('.side-sheet-overlay:not([data-entering])')).toBeVisible();
};

const press = (page: Page, target: Locator) => (phone(page) ? target.tap() : target.click());

const row = async (page: Page, key: string) => {
  await openNavigation(page);

  return sidebar(page).locator(`[role="row"][data-key="${key}"]`).first();
};

// The conversation shown, by its page and its last message, reached in one step.
const expectOpen = async (page: Page, path: string, summary: string) => {
  await expect.poll(() => page.evaluate<string>('window.fixturePath()')).toBe(path);
  await expect(page.getByText(`This is ${summary}.`)).toBeVisible();
  expect(await page.evaluate<string[]>('window.visited.splice(0)')).toEqual([path]);
};

const open = async (page: Page, openFixture: OpenFixture, split: Split) => {
  const at = SPLITS[split].orchestrator;

  await fakeBackend(page, () => Response.json({ error: 'Not in this fixture.' }, { status: 404 }));
  await openFixture(FIXTURE, { search: `?split=${split}&at=${encodeURIComponent(at)}` });
  await expectOpen(page, at, 'Split this into two separate notes');

  return at;
};

for (const split of Object.keys(SPLITS) as Split[])
  for (const width of [1280, 390])
    test.describe(`the ${split} split at ${width}px`, () => {
      test.use({ viewport: { width, height: 844 }, hasTouch: width < 760 });

      test(`its run and its orchestrator open each other from the sidebar and the Runs panel`, async ({
        page,
        openFixture,
      }) => {
        const orchestratorAt = await open(page, openFixture, split);
        const runAt = SPLITS[split].run;

        await openNavigation(page);

        const pill = sidebar(page).getByRole('button', { name: '2 runs' }).first();

        if ((await pill.getAttribute('aria-expanded')) === 'false') await press(page, pill);

        await press(page, await row(page, keyOf(runAt)));
        await expectOpen(page, runAt, 'Goal: test split runs across instances');

        await press(page, await row(page, keyOf(orchestratorAt)));
        await expectOpen(page, orchestratorAt, 'Split this into two separate notes');

        await press(page, page.getByRole('link', { name: /^Note from this Mac/ }));
        await expectOpen(page, runAt, 'Goal: test split runs across instances');
      });
    });

test("Enter on a chat's run row and on its orchestrator's opens each", async ({
  page,
  openFixture,
}) => {
  const orchestratorAt = await open(page, openFixture, 'chat');

  await sidebar(page).getByRole('button', { name: '2 runs' }).first().click();
  await (await row(page, keyOf(STAGED_RUN))).focus();
  await page.keyboard.press('Enter');
  await expectOpen(page, STAGED_RUN, 'Goal: test split runs across instances');

  await (await row(page, CHAT)).focus();
  await page.keyboard.press('Enter');
  await expectOpen(page, orchestratorAt, 'Split this into two separate notes');
});
