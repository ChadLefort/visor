import type { Page } from '@playwright/test';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

// A conversation that changes kind under the owner, like a chat taking on stages through an
// @workflow mention, moves to its new address in place: the same page, draft and focus, with no
// list shown on the way. Runs a chat proposed stay a chat's runs whatever the chat becomes.

const FIXTURE = new URL('./FollowItem.fixture.tsx', import.meta.url);

type Where = { path: string; entries: number };

const where = (page: Page) => page.evaluate<Where>('window.fixtureLocation()');

const open = async (page: Page, openFixture: OpenFixture, at: string) => {
  await fakeBackend(page, () => Response.json({ error: 'Not in this fixture.' }, { status: 404 }));
  await openFixture(FIXTURE, { search: `?at=${encodeURIComponent(at)}` });
  await expect(page.getByText('Here is a split into two conversations.')).toBeVisible();
};

// Holds the conversation's page and notes any moment it isn't on screen, before the change lands.
const watchRun = (page: Page) =>
  page.evaluate(() => {
    const run = document.querySelector('.active-run');
    const state = { run, left: false };

    new MutationObserver(() => {
      if (!document.querySelector('.active-run')) state.left = true;
    }).observe(document.body, { childList: true, subtree: true });

    Object.assign(window, { heldRun: state });
  });

const runStayed = (page: Page) =>
  page.evaluate(() => {
    const { run, left } = (window as unknown as { heldRun: { run: Element; left: boolean } })
      .heldRun;

    return run.isConnected && !left && document.querySelector('.active-run') === run;
  });

test('a chat that takes on stages stays open at its staged address, with its runs card', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '/projects/chat-split');

  const card = page.getByRole('region', { name: 'Start runs from this chat' });

  await expect(card).toBeVisible();
  await page.locator('.composer .cm-content').click();
  await page.keyboard.type('Keep this draft');

  const before = await where(page);

  await watchRun(page);
  await page.evaluate('window.changeKind()');

  await expect.poll(async () => (await where(page)).path).toBe('/development/chat-split');
  expect((await where(page)).entries).toBe(before.entries);
  expect(await runStayed(page)).toBe(true);
  await expect(page.getByText('Here is a split into two conversations.')).toBeVisible();
  await expect(card).toBeVisible();
  await expect(page.locator('.composer .cm-content')).toHaveText('Keep this draft');
  await expect(page.locator('.composer .cm-content')).toBeFocused();
});

test('staged work continued as a chat stays open at its project address', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '/development/chat-split');

  const before = await where(page);

  await watchRun(page);
  await page.evaluate('window.changeKind()');

  await expect.poll(async () => (await where(page)).path).toBe('/projects/chat-split');
  expect((await where(page)).entries).toBe(before.entries);
  expect(await runStayed(page)).toBe(true);
  await expect(page.getByText('Here is a split into two conversations.')).toBeVisible();
});
