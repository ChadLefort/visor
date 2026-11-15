import type { Page } from '@playwright/test';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

// How a conversation looks: the owner's messages on the right when they ask for that in
// Appearance, and a quiet "thinking" before the reply that the reply then takes the place of.

const main = (page: Page) => page.locator('main .conversation-panel');

const open = async (page: Page, openFixture: OpenFixture) => {
  await openFixture(new URL('./ConversationOpen.fixture.tsx', import.meta.url));
  await expect(main(page).getByText('a message 39', { exact: true })).toBeAttached();
};

const thinks = (page: Page, provider: string) =>
  page.evaluate(`window.modelThinks(${JSON.stringify(provider)})`);

const box = async (page: Page, selector: string) => {
  const found = await main(page).locator(selector).last().boundingBox();

  if (!found) throw new Error(`${selector} has no box.`);

  return found;
};

test("the owner's messages sit on the left, beside replies, until Appearance says otherwise", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);

  const [mine, reply] = [
    await box(page, '.message-user .message-avatar'),
    await box(page, '.message-assistant .message-avatar'),
  ];

  expect(mine.x).toBe(reply.x);
});

test("with messages on opposite sides, the owner's are on the right and replies stay left", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await page.evaluate('window.messagesTakeSides()');
  await expect(main(page).locator('[data-message-sides]')).toBeAttached();

  const [mine, bubble, reply, row] = [
    await box(page, '.message-user .message-avatar'),
    await box(page, '.message-user .message-body'),
    await box(page, '.message-assistant .message-avatar'),
    await box(page, '.message-user'),
  ];

  // The avatar ends the row, the bubble sits against it and leaves the reply's side clear.
  expect(mine.x + mine.width).toBeCloseTo(row.x + row.width, 0);
  expect(bubble.x + bubble.width).toBeLessThan(mine.x);
  expect(bubble.width).toBeLessThanOrEqual(row.width * 0.78 + 1);
  expect(bubble.x).toBeGreaterThan(reply.x + reply.width);
  expect(reply.x).toBe(row.x);
});

// Where the newest reply's mark and heading sit in the timeline, which keeps to its end as the reply
// grows, so the window's own position would move with it.
const replyPlace = (page: Page) =>
  page.evaluate(() => {
    const reply = [...document.querySelectorAll('main .message-assistant')].at(-1);
    const content = reply?.closest('[data-timeline-content]')?.getBoundingClientRect();

    const place = (selector: string) => {
      const found = reply?.querySelector(selector)?.getBoundingClientRect();

      return found && content && { x: found.x - content.x, y: found.y - content.y };
    };

    return { avatar: place('.agent-avatar'), heading: place('.message-heading') };
  });

// The label and its dot, with no pet even on a model that has one: pets keep to the lists.
test('a thinking model shows a quiet label that the reply takes the place of', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await thinks(page, 'anthropic');

  const working = main(page).getByRole('status').filter({ hasText: 'thinking' });

  await expect(working.locator('.working-label')).toHaveCSS('font-size', '14px');
  await expect(working.locator('.streaming-dot')).toBeVisible();
  await expect(working.locator('.working-pet')).toHaveCount(0);

  const thinking = await replyPlace(page);

  await page.evaluate(`window.replyStreams('The Enrichment Center reminds you')`);
  await expect(main(page).locator('.stream-reply .markdown-body')).not.toBeEmpty();
  await expect(working).toHaveCount(0);
  // Visor's mark and heading stay put as the reply starts, so its words begin under them.
  expect(thinking.avatar).toBeDefined();
  expect(await replyPlace(page)).toEqual(thinking);
});
