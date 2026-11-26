import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { usageBackend } from './usage-backend.fixture';

// The Usage page's load: the closest limit and the cards hold their places while the usage reads.

type Options = NonNullable<Parameters<typeof usageBackend>[0]>;

const openHeld = async (
  page: Page,
  openFixture: (entry: URL) => Promise<void>,
  options: Omit<Options, 'held'>,
) => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  await fakeBackend(page, usageBackend({ ...options, held }));
  await openFixture(new URL('./Usage.fixture.tsx', import.meta.url));
  await expect(page.getByRole('status', { name: 'Reading usage' })).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  return release;
};

// The heading, the closest limit, the cards and each card, to the pixel.
const boxes = (page: Page) =>
  page.evaluate(() =>
    ['.usage-heading', '.usage-tightest', '.usage-cards:not(:empty)', '.usage-card'].map(
      (selector) =>
        [...document.querySelectorAll(selector)].map((element) => {
          const { left, top, width, height } = element.getBoundingClientRect();

          return [left, top, width, height].map(Math.round);
        }),
    ),
  );

const loaded = async (page: Page) => {
  await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
  await expect(page.locator('.usage-card')).toHaveCount(2);
};

for (const [width, isMobile] of [
  [390, true],
  [1440, false],
] as const)
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, isMobile });

    test('the closest limit and both cards land where their bones were', async ({
      page,
      openFixture,
    }) => {
      const release = await openHeld(page, openFixture, {});

      try {
        const loading = await boxes(page);

        // Its windows, as many as the accounts have.
        await expect(page.locator('.usage-card .limits-window')).toHaveCount(5);
        release();
        await loaded(page);
        await expect(page.locator('.usage-card .limits-window')).toHaveCount(5);
        expect(await boxes(page)).toEqual(loading);
      } finally {
        release();
      }
    });

    test('banked resets, which a bone cannot know of, only lengthen the last card', async ({
      page,
      openFixture,
    }) => {
      const release = await openHeld(page, openFixture, { banked: true });

      try {
        const [heading, tightest, cards, card] = await boxes(page);

        release();
        await loaded(page);
        await expect(page.locator('.limits-banked')).toBeVisible();

        const after = await boxes(page);

        expect(after.slice(0, 2)).toEqual([heading, tightest]);
        expect(after[3]?.[0]).toEqual(card?.[0]);
        expect(after[2]?.[0]?.slice(0, 3)).toEqual(cards?.[0]?.slice(0, 3));
        expect(after[3]?.[1]?.slice(0, 3)).toEqual(card?.[1]?.slice(0, 3));
      } finally {
        release();
      }
    });

    test('coming back, the cards are as they showed last time, banked resets and all', async ({
      page,
      openFixture,
    }) => {
      await fakeBackend(page, usageBackend({ banked: true }));
      await openFixture(new URL('./Usage.fixture.tsx', import.meta.url));
      await loaded(page);
      await expect(page.locator('.limits-banked')).toBeVisible();

      const release = await openHeld(page, openFixture, { banked: true });

      try {
        const loading = await boxes(page);

        release();
        await loaded(page);
        expect(await boxes(page)).toEqual(loading);
      } finally {
        release();
      }
    });

    test('a card whose first read is still going holds its place until it lands', async ({
      page,
      openFixture,
    }) => {
      const codex = Promise.withResolvers<void>();
      const release = await openHeld(page, openFixture, { codexRead: codex.promise });

      try {
        const loading = await boxes(page);

        release();
        await expect(page.getByText('Anthropic', { exact: true })).toBeVisible();
        expect(await boxes(page)).toEqual(loading);
        codex.resolve();
        await loaded(page);
        expect(await boxes(page)).toEqual(loading);
      } finally {
        release();
        codex.resolve();
      }
    });

    test('coming back, a Claude Code card keeps the room its Fable window took', async ({
      page,
      openFixture,
    }) => {
      await fakeBackend(page, usageBackend({ fable: true }));
      await openFixture(new URL('./Usage.fixture.tsx', import.meta.url));
      await loaded(page);
      await expect(page.getByText('Fable Weekly', { exact: true })).toBeVisible();

      const release = await openHeld(page, openFixture, { fable: true });

      try {
        const loading = await boxes(page);

        await expect(page.locator('.usage-card .limits-window')).toHaveCount(6);
        release();
        await loaded(page);
        expect(await boxes(page)).toEqual(loading);
      } finally {
        release();
      }
    });
  });

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 900 }, isMobile: true });

  test('long names, reset times and amounts each keep their own room', async ({
    page,
    openFixture,
  }) => {
    await fakeBackend(page, usageBackend({ crowded: true }));
    await openFixture(new URL('./Usage.fixture.tsx', import.meta.url));
    await expect(page.locator('.usage-card')).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    const clashes = await page.evaluate(() => {
      const found: string[] = [];

      for (const card of document.querySelectorAll('.usage-card')) {
        const edge = card.getBoundingClientRect();
        const provider = card.querySelector('.limits-provider');

        // A provider's name on one line, not broken into pieces of a word.
        if (provider && provider.getClientRects().length !== 1)
          found.push(`${provider.textContent} wraps`);

        for (const window of card.querySelectorAll('.limits-window')) {
          const parts = [
            ...window.querySelectorAll(
              '.limits-window-name, strong, .limits-reset, .limits-amount',
            ),
          ].map((part) => {
            // Where the text shows: text that spills out of its box counts, clipped text doesn't.
            const range = document.createRange();

            range.selectNodeContents(part);

            const text = range.getBoundingClientRect();
            const own = part.getBoundingClientRect();
            const clipped = getComputedStyle(part).overflow !== 'visible';

            return {
              text: part.textContent,
              box: clipped
                ? {
                    left: Math.max(text.left, own.left),
                    right: Math.min(text.right, own.right),
                    top: Math.max(text.top, own.top),
                    bottom: Math.min(text.bottom, own.bottom),
                  }
                : text,
            };
          });

          for (const { text, box } of parts)
            if (box.left < edge.left || box.right > edge.right)
              found.push(`${text} leaves its card`);

          for (const [index, a] of parts.entries())
            for (const b of parts.slice(index + 1))
              if (
                a.box.left < b.box.right &&
                b.box.left < a.box.right &&
                a.box.top < b.box.bottom &&
                b.box.top < a.box.bottom
              )
                found.push(`${a.text} runs into ${b.text}`);
        }
      }

      return found;
    });

    expect(clashes).toEqual([]);
  });

  test('refresh sits inside the headline card without covering its heading or meter', async ({
    page,
    openFixture,
  }) => {
    await fakeBackend(page, usageBackend({}));
    await openFixture(new URL('./Usage.fixture.tsx', import.meta.url));
    await loaded(page);

    const refresh = page.getByRole('button', { name: 'Refresh usage' });

    await expect(refresh).toBeVisible();

    const layout = await page.evaluate(() => {
      const card = document.querySelector('.usage-tightest')?.getBoundingClientRect();
      const heading = document.querySelector('.usage-tightest h2')?.getBoundingClientRect();
      const meter = document.querySelector('.usage-tightest-meter')?.getBoundingClientRect();

      const button = document
        .querySelector<HTMLButtonElement>('button[aria-label="Refresh usage"]')
        ?.getBoundingClientRect();

      if (!card || !heading || !meter || !button) throw new Error('Missing headline layout.');

      return {
        insideCard:
          button.left >= card.left &&
          button.right <= card.right &&
          button.top >= card.top &&
          button.bottom <= card.bottom,
        alignedWithHeading:
          Math.abs(button.top + button.height / 2 - (heading.top + heading.height / 2)) <= 2,
        aboveMeter: button.bottom <= meter.top + 1,
      };
    });

    expect(layout).toEqual({
      insideCard: true,
      alignedWithHeading: true,
      aboveMeter: true,
    });
  });
});

test('with no account signed in, the bones leave and nothing claims a limit', async ({
  page,
  openFixture,
}) => {
  const release = await openHeld(page, openFixture, { none: true });

  release();
  await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
  await expect(page.locator('.usage-tightest, .usage-card')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Usage' })).toBeVisible();
});
