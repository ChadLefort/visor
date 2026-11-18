import type { Locator, Page } from '@playwright/test';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

// A split's run and its orchestrator open each other from the sidebar and the Runs panel whatever
// is open now, through the real workspace. A chat's runs are staged work, so these presses cross
// from Projects to Development and back, which a ticket's split never does.

const FIXTURE = new URL('./OpenRuns.fixture.tsx', import.meta.url);

const SPLITS = {
  chat: { orchestrator: 'chat-5b0d6f1e-2c3a-4d8e-9f10-1a2b3c4d5e6f', view: 'projects' },
  ticket: { orchestrator: 'TEST-512', view: 'development' },
} as const;

const RUN = 'task-6e5d4c3b-2a19-4807-b6f5-e4d3c2b1a090';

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

// The conversation shown, by its page and its last message.
const expectOpen = async (page: Page, path: string, summary: string) => {
  await expect.poll(() => page.evaluate<string>('window.fixturePath()')).toBe(path);
  await expect(page.getByText(`This is ${summary}.`)).toBeVisible();
};

const open = async (page: Page, openFixture: OpenFixture, kind: keyof typeof SPLITS) => {
  const { orchestrator, view } = SPLITS[kind];
  const at = `/${view}/${orchestrator}`;

  await fakeBackend(page, () => Response.json({ error: 'Not in this fixture.' }, { status: 404 }));
  await openFixture(FIXTURE, { search: `?kind=${kind}&at=${encodeURIComponent(at)}` });
  await expectOpen(page, at, 'Split this into two separate notes');

  return at;
};

for (const kind of ['chat', 'ticket'] as const)
  for (const width of [1280, 390])
    test.describe(`a ${kind}'s split at ${width}px`, () => {
      test.use({ viewport: { width, height: 844 }, hasTouch: width < 760 });

      test(`its run and its orchestrator open each other from the sidebar and the Runs panel`, async ({
        page,
        openFixture,
      }) => {
        const orchestratorAt = await open(page, openFixture, kind);
        const runAt = `/development/${RUN}`;

        await openNavigation(page);

        const pill = sidebar(page).getByRole('button', { name: '2 runs' }).first();

        if ((await pill.getAttribute('aria-expanded')) === 'false') await press(page, pill);

        await press(page, await row(page, RUN));
        await expectOpen(page, runAt, 'Goal: test split runs across instances');

        await press(page, await row(page, SPLITS[kind].orchestrator));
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
  await (await row(page, RUN)).focus();
  await page.keyboard.press('Enter');
  await expectOpen(page, `/development/${RUN}`, 'Goal: test split runs across instances');

  await (await row(page, SPLITS.chat.orchestrator)).focus();
  await page.keyboard.press('Enter');
  await expectOpen(page, orchestratorAt, 'Split this into two separate notes');
});
