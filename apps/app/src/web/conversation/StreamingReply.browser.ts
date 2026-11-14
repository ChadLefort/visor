import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

// A reply arrives in bursts a few times a second. It shows a few words at a time between them,
// and each word fades in as it comes, rather than a burst landing all at once.

const FIRST = 'The Enrichment Center reminds you';
const REST = ` that the Weighted Companion Cube will never threaten to stab you. ${'It cannot speak, and if it does, disregard its advice. '.repeat(6)}`;

const reply = (page: Page) => page.locator('main .message-partial .markdown-body');

const streams = (page: Page, text: string) =>
  page.evaluate(`window.replyStreams(${JSON.stringify(text)})`);

// How much of the reply shows each time the page changes it, read in the page as it happens.
const watchLengths = (page: Page) =>
  page.evaluate(() => {
    const body = document.querySelector('main .message-partial .markdown-body');
    const lengths: number[] = [];

    if (!body) throw new Error('No reply is streaming.');

    new MutationObserver(() => lengths.push(body.textContent.length)).observe(body, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    Object.assign(window, { shownLengths: lengths });
  });

const fading = (page: Page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .some(
        (animation) => 'animationName' in animation && animation.animationName === 'stream-word-in',
      ),
  );

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./ConversationOpen.fixture.tsx', import.meta.url));
  await expect(page.locator('main').getByText('a message 39', { exact: true })).toBeAttached();
  await streams(page, FIRST);
  await expect(reply(page)).toHaveText(FIRST);
});

test('a burst shows a few words at a time, each fading in, and the words already there stay put', async ({
  page,
}) => {
  // The first word's element, marked, to see that the reply growing doesn't draw it again.
  await reply(page)
    .locator('.stream-word')
    .first()
    .evaluate((word) => word.setAttribute('data-kept', ''));
  await watchLengths(page);
  await streams(page, FIRST + REST);

  await expect.poll(() => fading(page)).toBe(true);
  await expect(reply(page)).toHaveText(FIRST + REST.trimEnd());
  await expect(reply(page).locator('.stream-word').first()).toHaveAttribute('data-kept', '');

  const lengths = await page.evaluate<number[]>('window.shownLengths');
  const steps = new Set(lengths);

  // Several steps on the way there, never backwards, rather than one jump to the end.
  expect(steps.size).toBeGreaterThan(3);
  expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
});

test.describe('with motion reduced', () => {
  test.use({ reducedMotion: 'reduce' });

  test('a burst shows whole, with nothing fading', async ({ page }) => {
    await watchLengths(page);
    await streams(page, FIRST + REST);
    await expect(reply(page)).toHaveText(FIRST + REST.trimEnd());
    expect(new Set(await page.evaluate<number[]>('window.shownLengths')).size).toBe(1);
    expect(await fading(page)).toBe(false);
  });
});
