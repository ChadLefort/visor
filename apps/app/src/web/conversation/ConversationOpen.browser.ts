import type { Locator, Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

// Opening an idle chat, or switching to one, shows its latest message however its content arrives,
// on the chat's page and in the side chat drawer, with the router putting back what scrolled.

const main = (page: Page) => page.locator('main .conversation-panel');

const side = (page: Page) => page.locator('.side-chat .conversation-panel');

const fromBottom = (panel: Locator) =>
  panel
    .locator('.timeline')
    .evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);

const atLatest = async (panel: Locator, last: string) => {
  await expect(panel.getByText(last, { exact: true })).toBeAttached();
  await expect.poll(() => fromBottom(panel)).toBeLessThan(2);
  await expect(panel.getByRole('button', { name: 'Jump to latest' })).toHaveCount(0);
};

const open = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

const call = (page: Page, hook: string, argument = '') =>
  page.evaluate(`window.${hook}(${JSON.stringify(argument)})`);

// The route stays loading until the test lets it go, after the chat has grown under it.
const navigateWhileMessagesArrive = async (page: Page) => {
  await call(page, 'holdNavigation');
  await call(page, 'changeSearch');
  await expect(page.locator('output')).toHaveText(/^pending/);
  await call(page, 'messagesArrive');
  await call(page, 'releaseNavigation');
  await expect(page.locator('output')).toHaveText(/^idle \?zen=true/);
};

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./ConversationOpen.fixture.tsx', import.meta.url));
  await atLatest(main(page), 'a message 39');
});

test('switching to a longer idle chat opens it at the latest, and back again', async ({ page }) => {
  await open(page, 'Chat B');
  await atLatest(main(page), 'b message 169');
  await open(page, 'Chat A');
  await atLatest(main(page), 'a message 39');
});

test('switching away after reading earlier opens the next chat at the latest', async ({ page }) => {
  await main(page).locator('.timeline').hover();
  await page.mouse.wheel(0, -600);
  await expect(main(page).getByRole('button', { name: 'Jump to latest' })).toBeVisible();
  await open(page, 'Chat B');
  await atLatest(main(page), 'b message 169');
  await open(page, 'Chat A');
  await atLatest(main(page), 'a message 39');
});

test('a chat whose messages arrive after it opens follows them to the latest', async ({ page }) => {
  await open(page, 'Late chat');
  await atLatest(main(page), 'late message 39');
  await call(page, 'messagesArrive');
  await atLatest(main(page), 'late message 169');
});

test("the router putting back the chat's earlier place doesn't stop it following", async ({
  page,
}) => {
  await open(page, 'Late chat');
  await atLatest(main(page), 'late message 39');
  await navigateWhileMessagesArrive(page);
  await atLatest(main(page), 'late message 169');
});

test('the side chat opens at the latest, switches chats and follows what arrives', async ({
  page,
}) => {
  await call(page, 'openSideChat', 'b');
  await atLatest(side(page), 'b message 169');
  await call(page, 'openSideChat', 'late');
  await atLatest(side(page), 'late message 39');
  await navigateWhileMessagesArrive(page);
  await atLatest(side(page), 'late message 169');
  await atLatest(main(page), 'a message 39');
});

test("the outline's first mark goes to the top and brings in the older messages", async ({
  page,
}) => {
  await fakeBackend(page, (request) =>
    new URL(request.url).pathname.endsWith('/earlier')
      ? Response.json({
          messages: [
            { id: 'older-0', role: 'user', text: 'older message 0' },
            { id: 'older-1', role: 'assistant', text: 'older message 1' },
          ],
        })
      : undefined,
  );
  await open(page, 'Paged chat');
  await atLatest(main(page), 'paged message 39');
  await main(page).getByRole('button', { name: 'Show earlier messages' }).click();
  await expect(main(page).getByText('older message 0', { exact: true })).toBeVisible();
  // Nothing older is left, so its mark goes, and the first turn listed is the oldest.
  await expect(main(page).getByRole('button', { name: 'Show earlier messages' })).toHaveCount(0);
  await expect(main(page).locator('.outline-mark').first()).toHaveAttribute(
    'aria-label',
    'User: older message 0',
  );
  // The reader stays up there rather than being pulled back to the latest.
  await expect(main(page).getByRole('button', { name: 'Jump to latest' })).toBeVisible();
});

const earlierPage = (count: number) =>
  Response.json({
    messages: Array.from({ length: count }, (_, index) => ({
      id: `older-${index}`,
      role: index % 2 ? 'assistant' : 'user',
      text: `older message ${index}`,
    })),
  });

const placeholder = (page: Page) => main(page).locator('[data-earlier-placeholder]');

test('opening a chat with older messages asks for none of them until the reader goes up', async ({
  page,
}) => {
  let asked = 0;

  await fakeBackend(page, (request) => {
    if (!new URL(request.url).pathname.endsWith('/earlier')) return undefined;

    asked += 1;

    return earlierPage(30);
  });
  await open(page, 'Paged chat');
  await atLatest(main(page), 'paged message 39');
  // The shapes of what's above are there, waiting, and nothing has been read for them.
  await expect(placeholder(page)).toBeAttached();
  await expect(placeholder(page)).toHaveAttribute('aria-hidden', 'true');
  expect(asked).toBe(0);

  const timeline = main(page).locator('.timeline');

  await timeline.hover();
  await page.mouse.wheel(0, -200);
  await expect(main(page).getByRole('button', { name: 'Jump to latest' })).toBeVisible();
  // Reading back a little is still a long way from the top.
  expect(asked).toBe(0);

  // Within a couple of screens of the top they're asked for, before the shapes come into view.
  await page.mouse.wheel(0, 1200 - (await timeline.evaluate((element) => element.scrollTop)));
  await expect(main(page).getByText('older message 0', { exact: true })).toBeAttached();
  expect(asked).toBe(1);
  await expect(main(page).getByText('older message 0', { exact: true })).not.toBeInViewport();
  // Nothing older is left, so the shapes go.
  await expect(placeholder(page)).toHaveCount(0);
});

test('older messages land above without moving what the reader is looking at', async ({ page }) => {
  let release = () => {};

  const held = new Promise<void>((resolve) => {
    release = resolve;
  });

  await fakeBackend(page, async (request) => {
    if (!new URL(request.url).pathname.endsWith('/earlier')) return undefined;

    await held;

    return earlierPage(30);
  });
  await open(page, 'Paged chat');
  await atLatest(main(page), 'paged message 39');
  await expect(placeholder(page)).toHaveAttribute('aria-hidden', 'true');
  // Reading back first, so the router has put the transcript where it goes before the fling.
  await main(page).locator('.timeline').hover();
  await page.mouse.wheel(0, -200);
  await expect(main(page).getByRole('button', { name: 'Jump to latest' })).toBeVisible();
  await page.mouse.wheel(0, -100_000);

  // Faster than the read: the shapes show at the top, announced as loading.
  await expect(placeholder(page)).toBeInViewport();
  await expect(placeholder(page)).toHaveAttribute('aria-busy', 'true');

  const top = main(page).getByText('paged message 0', { exact: true });
  const before = await top.boundingBox();

  release();
  await expect(main(page).getByText('older message 29', { exact: true })).toBeAttached();
  // Within a pixel: the browser rounds where it scrolls to.
  await expect
    .poll(async () => Math.abs(((await top.boundingBox())?.y ?? 0) - (before?.y ?? 0)))
    .toBeLessThan(1);
});

// The outline marks the turn being read: at the latest, the last one, however long its reply. A
// phone hides the outline, and 900px is the transcript narrowed by a pane beside it.
const markedTurn = (page: Page) => main(page).locator('.outline-mark[aria-current="location"]');

for (const width of [390, 900, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 740 } });

    test('at the latest, the outline marks the last turn, under a short or a long reply', async ({
      page,
    }) => {
      await open(page, 'Short reply chat');
      await atLatest(main(page), 'short message 19');
      await expect(markedTurn(page)).toHaveAttribute('aria-label', 'User: short message 18');
      await open(page, 'Long reply chat');
      await atLatest(main(page), 'long message 19');
      await expect(markedTurn(page)).toHaveAttribute('aria-label', 'User: long message 18');
    });
  });
}
