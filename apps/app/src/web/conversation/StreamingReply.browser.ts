import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

// A reply shows a few words at a time, each fading in, however its text arrives: in small steps,
// in a few big ones, or whole as the stored message. Only text that arrives while the page is open
// reveals; a reply already there shows at once.

const FIRST = 'The Enrichment Center reminds you';
const REST = ` that the Weighted Companion Cube will never threaten to stab you. ${'It cannot speak, and if it does, disregard its advice. '.repeat(6)}`;
const WHOLE = FIRST + REST;

const partial = (page: Page) => page.locator('main .message-partial .markdown-body');
const lastReply = (page: Page) => page.locator('main .message-assistant .markdown-body').last();

const streams = (page: Page, text: string) =>
  page.evaluate(`window.replyStreams(${JSON.stringify(text)})`);

const lands = (page: Page, text: string) =>
  page.evaluate(`window.replyLands(${JSON.stringify(text)})`);

// How much of the new reply shows each time the page changes, read in the page as it happens.
const watchLengths = (page: Page) =>
  page.evaluate(() => {
    const timeline = document.querySelector('main [data-timeline-content]');
    const lengths: number[] = [];

    if (!timeline) throw new Error('No conversation is open.');

    const latest = () => [...timeline.querySelectorAll('.message-assistant .markdown-body')].at(-1);
    const before = latest();

    new MutationObserver(() => {
      const body = latest();

      if (body && body !== before) lengths.push(body.textContent.length);
    }).observe(timeline, { childList: true, characterData: true, subtree: true });
    Object.assign(window, { shownLengths: lengths });
  });

// The lengths from where the latest reply first showed any of `start`, as the page drew them.
const shownLengths = async (page: Page, start: number) => {
  const lengths = await page.evaluate<number[]>('window.shownLengths');

  return lengths.slice(lengths.findIndex((length) => length >= start));
};

const expectRevealed = async (page: Page, from: number) => {
  const lengths = await shownLengths(page, from);

  // Several steps on the way, never backwards, rather than one jump to the end.
  expect(new Set(lengths).size).toBeGreaterThan(3);
  expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
};

const fading = (page: Page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .some(
        (animation) => 'animationName' in animation && animation.animationName === 'stream-word-in',
      ),
  );

const markFirstWord = (page: Page) =>
  partial(page)
    .locator('.stream-word')
    .first()
    .evaluate((word) => word.setAttribute('data-kept', ''));

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./ConversationOpen.fixture.tsx', import.meta.url));
  await expect(page.locator('main').getByText('a message 39', { exact: true })).toBeAttached();
  await watchLengths(page);
});

test('a reply arriving in small steps shows a few words at a time, the words there staying put', async ({
  page,
}) => {
  await streams(page, FIRST);
  await expect(partial(page)).toHaveText(FIRST);
  await markFirstWord(page);

  const words = REST.split(' ');

  for (let count = 1; count <= words.length; count += 4)
    await streams(page, FIRST + words.slice(0, count).join(' '));

  await streams(page, WHOLE);
  await expect.poll(() => fading(page)).toBe(true);
  await expect(partial(page)).toHaveText(WHOLE.trimEnd());
  await expect(partial(page).locator('.stream-word').first()).toHaveAttribute('data-kept', '');
  await expectRevealed(page, 1);
});

test('a reply arriving in two big steps reveals each from where it was', async ({ page }) => {
  await streams(page, WHOLE.slice(0, 180));
  await expect(partial(page)).toHaveText(WHOLE.slice(0, 180).trimEnd());
  await expectRevealed(page, 1);
  await streams(page, WHOLE);
  await expect(partial(page)).toHaveText(WHOLE.trimEnd());
  await expectRevealed(page, 180);
});

test('a reply that lands whole as the stored message, with nothing streamed, still reveals', async ({
  page,
}) => {
  await lands(page, WHOLE);
  await expect(partial(page)).toBeAttached();
  await expect(page.locator('main .message-partial')).toHaveCount(0);
  await expect(lastReply(page)).toHaveText(WHOLE.trimEnd());
  await expectRevealed(page, 1);
});

test('the stored message takes over a reply still revealing without a jump', async ({ page }) => {
  await streams(page, FIRST);
  await expect(partial(page)).toHaveText(FIRST);
  await markFirstWord(page);
  await streams(page, WHOLE);
  // Partway through, the turn ends and the stored message replaces what streamed.
  await expect.poll(async () => (await partial(page).textContent())?.length).toBeGreaterThan(40);
  await lands(page, WHOLE);

  // The same words carry on, without drawing again, until it all shows as the stored message.
  await expect(partial(page).locator('.stream-word').first()).toHaveAttribute('data-kept', '');
  await expect(page.locator('main .message-partial')).toHaveCount(0);
  await expect(lastReply(page)).toHaveText(WHOLE.trimEnd());
  await expectRevealed(page, FIRST.length + 1);
});

test('a reply that finished before the conversation opened shows whole at once', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Long reply chat' }).click();
  await expect(page.locator('main').getByText('long message 19', { exact: true })).toBeAttached();
  await expect(page.locator('main .message-partial')).toHaveCount(0);
  await expect(page.locator('main .stream-word')).toHaveCount(0);
  expect(await fading(page)).toBe(false);
});

test.describe('with motion reduced', () => {
  test.use({ reducedMotion: 'reduce' });

  test('a reply shows whole as it arrives, with nothing fading', async ({ page }) => {
    await streams(page, FIRST);
    await expect(partial(page)).toHaveText(FIRST);
    await streams(page, WHOLE);
    await expect(partial(page)).toHaveText(WHOLE.trimEnd());
    expect(new Set(await shownLengths(page, FIRST.length + 1)).size).toBe(1);
    await lands(page, WHOLE);
    await expect(page.locator('main .message-partial')).toHaveCount(0);
    await expect(lastReply(page)).toHaveText(WHOLE.trimEnd());
    expect(await fading(page)).toBe(false);
  });
});
