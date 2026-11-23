import { join } from 'node:path';

import type { Page } from '@playwright/test';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import { expect, test } from '@visor/testing/browser.fixture';
import { themeCss } from '@visor/ui/themes/css';

// A reply types out a letter at a time behind a solid block cursor, however its text arrives: in
// small steps, in a few big ones, or whole as the stored message. Only text that arrives while the
// page is open types; a reply already there shows at once.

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

// The reply's first paragraph, marked to tell whether it's drawn again.
const markFirstParagraph = (page: Page) =>
  partial(page)
    .locator('p')
    .first()
    .evaluate((paragraph) => paragraph.setAttribute('data-kept', ''));

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./ConversationOpen.fixture.tsx', import.meta.url));
  await expect(page.locator('main').getByText('a message 39', { exact: true })).toBeAttached();
  await watchLengths(page);
});

test('a reply arriving in small steps types on from where it was, what shows staying put', async ({
  page,
}) => {
  await streams(page, FIRST);
  await expect(partial(page)).toHaveText(FIRST);
  await markFirstParagraph(page);

  const words = REST.split(' ');

  for (let count = 1; count <= words.length; count += 4)
    await streams(page, FIRST + words.slice(0, count).join(' '));

  await streams(page, WHOLE);
  await expect(partial(page)).toHaveText(WHOLE.trimEnd());
  await expect(partial(page).locator('p').first()).toHaveAttribute('data-kept', '');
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

/**
 * Streams `text` and, the moment more than `at` characters of it show, lands it as the stored
 * message, both in the page, so the turn ends partway through the reveal however slowly the test
 * runs. Until the reply gives way to the stored message, it watches the paragraph marked as kept:
 * drawn again meanwhile, the reply would jump.
 */
const landsPartway = (page: Page, at: number, text: string) =>
  page.evaluate(
    ([shownBefore, whole]) =>
      new Promise<void>((resolve) => {
        const timeline = document.querySelector('main [data-timeline-content]');
        const body = () => timeline?.querySelector('.message-partial .markdown-body');
        const kept = body()?.querySelector('p[data-kept]');
        const watch = { landed: false, redrawn: false };

        if (!timeline || !kept) throw new Error('No reply is typing a kept paragraph.');

        Object.assign(window, { keptWord: watch });

        const observer = new MutationObserver(() => {
          const reply = body();

          if (!reply) return observer.disconnect();

          if (!kept.isConnected) watch.redrawn = true;

          if (!watch.landed && reply.textContent.length > shownBefore) {
            watch.landed = true;
            window.replyLands(whole);
            resolve();
          }
        });

        observer.observe(timeline, { childList: true, characterData: true, subtree: true });
        window.replyStreams(whole);
      }),
    [at, text] as const,
  );

test('the stored message takes over a reply still revealing without a jump', async ({ page }) => {
  await streams(page, FIRST);
  await expect(partial(page)).toHaveText(FIRST);
  await markFirstParagraph(page);
  await landsPartway(page, 40, WHOLE);

  // The same text carries on, without drawing again, until it all shows as the stored message.
  await expect(page.locator('main .message-partial')).toHaveCount(0);
  expect(await page.evaluate('window.keptWord')).toEqual({ landed: true, redrawn: false });
  await expect(lastReply(page)).toHaveText(WHOLE.trimEnd());
  await expectRevealed(page, FIRST.length + 1);
});

test('a reply that finished before the conversation opened shows whole at once', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Long reply chat' }).click();
  await expect(page.locator('main').getByText('long message 19', { exact: true })).toBeAttached();
  await expect(page.locator('main .message-partial')).toHaveCount(0);
  await expect(page.locator('main .stream-cursor')).toHaveCount(0);
});

test.describe('with motion reduced', () => {
  test.use({ reducedMotion: 'reduce' });

  test('a reply shows whole as it arrives, with no cursor', async ({ page }) => {
    await streams(page, FIRST);
    await expect(partial(page)).toHaveText(FIRST);
    await streams(page, WHOLE);
    await expect(partial(page)).toHaveText(WHOLE.trimEnd());
    expect(new Set(await shownLengths(page, FIRST.length + 1)).size).toBe(1);
    await lands(page, WHOLE);
    await expect(page.locator('main .message-partial')).toHaveCount(0);
    await expect(lastReply(page)).toHaveText(WHOLE.trimEnd());
    await expect(page.locator('main .stream-cursor')).toHaveCount(0);
  });
});

// The cursor and what it follows, read in the page: the end of the text before it, which the typing
// run's span holds while it types, or the element before it, and its block.
const cursorPlace = (page: Page) =>
  page.evaluate(() => {
    const cursors = document.querySelectorAll('main .stream-cursor');
    const cursor = cursors[0];

    if (cursors.length !== 1 || !cursor) return undefined;

    const before = cursor.previousSibling;

    return {
      after:
        before instanceof Element && before.localName !== 'span'
          ? before.localName
          : before?.textContent?.trimEnd().split(/\s+/).at(-1),
      block: cursor.parentElement?.tagName.toLowerCase(),
      hidden: cursor.getAttribute('aria-hidden'),
      last: !cursor.nextSibling?.textContent?.trim(),
    };
  });

// The cursor's running animations and opacity.
const cursorLook = (page: Page) =>
  page.locator('main .stream-cursor').evaluate((cursor) => ({
    animations: cursor
      .getAnimations()
      .map((animation) => ('animationName' in animation ? animation.animationName : 'other')),
    opacity: getComputedStyle(cursor).opacity,
  }));

const LONG = WHOLE.repeat(3);

test('types a letter at a time, stopping partway through words on the way', async ({ page }) => {
  await streams(page, FIRST);
  await expect(partial(page)).toHaveText(FIRST);

  const more = `${FIRST} that the Weighted Companion Cube will never threaten you `;

  await streams(page, more);
  await expect(partial(page)).toHaveText(more.trimEnd());

  // However slowly the page draws, some of what it showed ended inside a word.
  const shown = (await shownLengths(page, FIRST.length + 1)).map((length) => more.slice(0, length));

  expect(shown.some((text) => /\S$/.test(text) && /\S/.test(more[text.length] ?? ''))).toBe(true);
});

test.describe('the cursor', () => {
  test('follows the newest letter while the reply types, inside its paragraph, solid', async ({
    page,
  }) => {
    await streams(page, LONG);
    await expect
      .poll(() => cursorPlace(page))
      .toMatchObject({ block: 'p', hidden: 'true', last: true });

    const first = await cursorPlace(page);

    expect(typeof first?.after === 'string' && LONG.includes(first.after)).toBe(true);
    // Lit and still while the letters land, like a terminal's.
    expect(await cursorLook(page)).toEqual({ animations: [], opacity: '1' });
    // It moves on as more shows.
    await expect.poll(async () => (await cursorPlace(page))?.after).not.toBe(first?.after);
    await expect(partial(page)).toHaveText(LONG.trimEnd());
    // All there but still streaming, it stays after the last word, still lit.
    expect(await cursorPlace(page)).toMatchObject({ after: 'advice.', block: 'p' });
    expect(await cursorLook(page)).toEqual({ animations: [], opacity: '1' });
  });

  test('sits in the newest list item or table cell, and after code rather than in it', async ({
    page,
  }) => {
    await streams(page, 'Steps:\n\n- Open the chamber\n- Find the cube');
    await expect.poll(() => cursorPlace(page)).toMatchObject({ after: 'cube', block: 'li' });
    await streams(
      page,
      'Steps:\n\n- Open the chamber\n- Find the cube\n\n| Cube | Cake |\n| --- | --- |\n| yes | no',
    );
    await expect.poll(() => cursorPlace(page)).toMatchObject({ after: 'no', block: 'td' });

    const code = 'Steps:\n\n```ts\nconst cake = false;\n';

    await streams(page, code);
    await expect.poll(() => cursorPlace(page)).toMatchObject({ after: 'code', block: 'pre' });
    await expect(partial(page).locator('pre code')).toHaveText('const cake = false;');
    expect(await partial(page).textContent()).not.toContain(String.fromCharCode(0xe000));
  });

  test('leaves no trace in copied text', async ({ page }) => {
    await streams(page, LONG);
    await expect(partial(page)).toHaveText(LONG.trimEnd());
    await expect(partial(page).locator('.stream-cursor')).toHaveCount(1);

    const copied = await partial(page).evaluate((body) => {
      getSelection()?.selectAllChildren(body);

      return getSelection()?.toString() ?? '';
    });

    expect(copied.replace(/\s+/g, ' ').trim()).toBe(LONG.replace(/\s+/g, ' ').trim());
  });

  test("blinks and goes as the greeting's caret does once the reply finishes", async ({ page }) => {
    await streams(page, FIRST);
    await expect(partial(page).locator('.stream-cursor')).toHaveCount(1);
    await lands(page, WHOLE);
    await expect(page.locator('main [data-cursor-end] .stream-cursor')).toHaveCount(1);
    expect((await cursorLook(page)).animations).toEqual(['typed-caret']);
    await expect(page.locator('main .message-partial')).toHaveCount(0);
    await expect(page.locator('main .stream-cursor')).toHaveCount(0);
    await expect(lastReply(page)).toHaveText(WHOLE.trimEnd());
  });
});

/** Saves a reply mid-stream to STREAM_SCREENSHOT_DIR in each scheme when that's set, to see it. */
test('looks the part mid-stream in dark and light themes', async ({ page }) => {
  const directory = process.env.STREAM_SCREENSHOT_DIR;

  test.skip(!directory, 'Set STREAM_SCREENSHOT_DIR to save the screenshots.');

  for (const [scheme, id] of [
    ['dark', 'one-dark'],
    ['light', 'github-light'],
  ] as const) {
    const theme = BUILT_IN_THEMES.find((each) => each.id === id);

    if (!theme) throw new Error(`No ${id} theme.`);

    await page.addStyleTag({ content: themeCss(theme) });
    await streams(page, '');
    await streams(page, `${FIRST}${REST.slice(0, 120)}`);
    await expect.poll(async () => (await partial(page).textContent())?.length).toBeGreaterThan(90);
    await partial(page).scrollIntoViewIfNeeded();
    await page.locator('main .message-partial').screenshot({
      path: join(directory ?? '', `stream-cursor-${scheme}.png`),
      animations: 'allow',
    });
  }
});
