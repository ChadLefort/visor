import type { Page } from '@playwright/test';
import { expect, scrollEnd, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';
import { z } from 'zod';

// Sizes, CodeMirror typing, native Tab focus and the Vim pane engine's geometry need a browser;
// SuggestedReplies.test.tsx covers which replies show and what a click sends.

const LATEST = ['Add a test first', 'Open the pull request', 'Stop here'];

const sentSchema = z.array(z.string());

const card = (page: Page) => page.getByRole('toolbar', { name: 'Suggested replies' });

const replies = (page: Page) => card(page).locator('.suggested-reply');

const reply = (page: Page, name: string) => card(page).getByRole('button', { name });

const sent = async (page: Page) =>
  sentSchema.parse(await page.evaluate('window.suggestedReplies.sent'));

const open = async (page: Page, openFixture: OpenFixture, search = '') => {
  await openFixture(new URL('./SuggestedReplies.fixture.tsx', import.meta.url), { search });
  await expect(replies(page)).toHaveText(LATEST);
};

const composer = (page: Page) => page.locator('.cm-content');

test.describe('at 390px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the replies are tall enough to tap on a phone, and a tap sends that one at 390px', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);

    const heights = await page
      .locator('.suggested-replies button')
      .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height));

    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    // Where it shows on the phone, so nothing over the chip can take the tap.
    await page.locator('.suggested-replies button:nth-child(2)').click();
    await expect(replies(page)).toHaveCount(0);
    await expect.poll(() => sent(page)).toEqual(['Open the pull request']);
  });
});

for (const width of [1280, 390]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 844 } });

    test(`the replies sit in a card above the composer, under their question at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await open(page, openFixture);
      await expect(card(page).getByRole('heading')).toHaveText('Tests or a pull request next?');

      const [above, composer] = await Promise.all([
        card(page).boundingBox(),
        page.locator('.composer').boundingBox(),
      ]);

      expect(above && composer && above.y + above.height <= composer.y).toBe(true);
      expect(above && composer && above.x >= composer.x - 1).toBe(true);
      await expect(card(page)).toBeInViewport();
    });

    test(`typing a reply of your own puts them away, and it sends as typed at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await open(page, openFixture);
      await composer(page).focus();
      await page.keyboard.insertText('Both, please');
      await expect(replies(page)).toHaveCount(0);

      if (width < 760) await page.getByRole('button', { name: 'Send message' }).click();
      else await page.keyboard.press('Enter');

      await expect.poll(() => sent(page)).toEqual(['Both, please']);
      await expect(
        page.locator('.timeline').getByText('Both, please', { exact: true }),
      ).toBeVisible();
      await expect(replies(page)).toHaveCount(0);
    });
  });
}

test.describe('at 1280px', () => {
  test.use({ viewport: { width: 1280, height: 844 } });

  test('clearing what you typed brings them back at 1280px', async ({ page, openFixture }) => {
    await open(page, openFixture);
    await composer(page).focus();
    await page.keyboard.insertText('x');
    await expect(replies(page)).toHaveCount(0);
    await page.keyboard.press('Backspace');
    await expect(replies(page)).toHaveCount(LATEST.length);
    expect(await sent(page)).toEqual([]);
  });

  test('Tab reaches them from the composer at 1280px', async ({ page, openFixture }) => {
    await open(page, openFixture);
    await composer(page).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator(':focus')).toHaveText('Stop here');
  });

  test('with Vim on, they sit between the transcript and the composer, and Enter sends one at 1280px', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, '?vim');
    await page.locator('.timeline').focus();
    await page.keyboard.press('Control+j');
    await expect(page.locator(':focus')).toHaveText('Add a test first');
    await page.keyboard.press('l');
    await expect(page.locator(':focus')).toHaveText('Open the pull request');
    await page.keyboard.press('Control+j');
    await expect(page.locator('.composer :focus')).toBeAttached();
    await page.keyboard.press('Control+k');
    await expect(page.locator(':focus')).toHaveText('Open the pull request');
    await page.keyboard.press('Enter');
    await expect.poll(() => sent(page)).toEqual(['Open the pull request']);
  });
});

test('in Vim mode, Ctrl+K from the composer reaches the replies, and h, l and the arrows move', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?vim');
  await composer(page).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await expect(reply(page, 'Add a test first')).toBeFocused();
  await page.keyboard.press('l');
  await expect(reply(page, 'Open the pull request')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(reply(page, 'Stop here')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('h');
  await expect(reply(page, 'Add a test first')).toBeFocused();
  await page.keyboard.press('l');
  await page.keyboard.press('Enter');
  await expect.poll(() => sent(page)).toEqual(['Open the pull request']);
  await expect(card(page)).toHaveCount(0);
});

test("a typed message going out doesn't bring the replies back while it goes", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?hold');
  await composer(page).click();
  await page.keyboard.type('Both, please');
  await expect(card(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect.poll(() => sent(page)).toEqual(['Both, please']);
  await expect(page.getByRole('button', { name: 'Sending message' })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await page.evaluate('window.suggestedReplies.release()');
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toContainText(
    'Both, please',
  );
  await expect(card(page)).toHaveCount(0);
});

const transcript = (page: Page) => page.getByRole('region', { name: 'Conversation messages' });

const fromBottom = (page: Page) =>
  transcript(page).evaluate(
    (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
  );

const jumpToLatest = (page: Page) => page.getByRole('button', { name: 'Jump to latest' });

const ANSWERS = [
  {
    name: 'a typed message',
    search: '?long',
    send: async (page: Page) => {
      await composer(page).click();
      await page.keyboard.insertText('Stop here');
      await page.keyboard.press('Enter');
    },
  },
  {
    name: 'a suggested reply',
    search: '?long',
    send: (page: Page) => reply(page, 'Stop here').click(),
  },
  {
    name: 'an answer to a waiting question',
    search: '?long&waiting',
    send: (page: Page) => page.getByRole('option', { name: /Stop here/ }).click(),
  },
];

test.describe('read back through a long chat at 1280px', () => {
  test.use({ viewport: { width: 1280, height: 700 } });

  for (const { name, search, send } of ANSWERS) {
    test(`${name} brings the chat back to its latest`, async ({ page, openFixture }) => {
      await openFixture(new URL('./SuggestedReplies.fixture.tsx', import.meta.url), { search });

      const box = await transcript(page).boundingBox();

      if (!box) throw new Error('The transcript has no box');

      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

      const scrolled = await scrollEnd(transcript(page));

      await page.mouse.wheel(0, -3000);
      await scrolled();
      await expect(jumpToLatest(page)).toBeVisible();
      await send(page);
      await expect(transcript(page).getByText('Stop here', { exact: true })).toBeAttached();
      await expect.poll(() => fromBottom(page)).toBeLessThan(2);
      await expect(jumpToLatest(page)).toHaveCount(0);
    });
  }
});
