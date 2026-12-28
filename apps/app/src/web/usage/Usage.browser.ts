import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { usageBackend } from './usage-backend.fixture';

type Options = NonNullable<Parameters<typeof usageBackend>[0]>;

type Open = (entry: URL, options?: { search?: string }) => Promise<void>;

const fixture = new URL('./Usage.fixture.tsx', import.meta.url);

const openUsage = async (
  page: Page,
  openFixture: Open,
  options: Options = {},
  { route = '/usage/', vim = false } = {},
) => {
  await fakeBackend(page, usageBackend(options));
  await openFixture(fixture, {
    search: `?route=${encodeURIComponent(route)}${vim ? '&vim' : ''}`,
  });
};

const openHeld = async (page: Page, openFixture: Open, options: Omit<Options, 'held'>) => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  await openUsage(page, openFixture, { ...options, held });
  await expect(page.getByRole('status', { name: 'Reading usage' })).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  return release;
};

const location = (page: Page) =>
  page.evaluate(() => {
    const router = Reflect.get(window, 'usageRouter') as {
      state: { location: { href: string } };
    };

    return router.state.location.href;
  });

const boxes = (page: Page) =>
  page.evaluate(() =>
    [
      '.page-header',
      '.usage-totals',
      '.usage-chart',
      '.usage-cards:not(:empty)',
      '.usage-card',
    ].map((selector) =>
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
] as const) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, isMobile });

    test('totals, the chart and both cards land where their bones were', async ({
      page,
      openFixture,
    }) => {
      const release = await openHeld(page, openFixture, {});

      try {
        const loading = await boxes(page);

        await expect(page.locator('.usage-card .limits-window')).toHaveCount(5);
        release();
        await loaded(page);
        await expect(page.locator('.usage-card .limits-window')).toHaveCount(5);
        expect(await boxes(page)).toEqual(loading);
      } finally {
        release();
      }
    });

    test('banked resets, which a bone cannot know of, move nothing above the cards', async ({
      page,
      openFixture,
    }) => {
      const release = await openHeld(page, openFixture, { banked: true });

      try {
        const [header, totals, chart, , cards] = await boxes(page);

        release();
        await loaded(page);
        await expect(page.locator('.limits-banked')).toBeVisible();

        const after = await boxes(page);

        expect(after.slice(0, 3)).toEqual([header, totals, chart]);
        expect(after[4]?.map((box) => box.slice(0, 3))).toEqual(
          cards?.map((box) => box.slice(0, 3)),
        );
      } finally {
        release();
      }
    });

    test('coming back, the cards are as they showed last time, banked resets and all', async ({
      page,
      openFixture,
    }) => {
      await openUsage(page, openFixture, { banked: true });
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
        await expect(page.getByRole('heading', { name: 'Anthropic' })).toBeVisible();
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
      await openUsage(page, openFixture, { fable: true });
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
}

test('cards in a row stand as tall as each other, their spend along the bottom', async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openUsage(page, openFixture, { banked: true });
  await loaded(page);

  const cards = await page.locator('.usage-card').evaluateAll((elements) =>
    elements.map((card) => {
      const box = card.getBoundingClientRect();
      const spend = card.querySelector('.usage-card-spend')?.getBoundingClientRect();

      const border = Number.parseFloat(getComputedStyle(card).borderBottomWidth);

      return {
        top: box.top,
        height: box.height,
        gap: spend ? Math.round(box.bottom - border - spend.bottom) : null,
      };
    }),
  );

  expect(cards[0]?.top).toBe(cards[1]?.top);
  expect(cards[0]?.height).toBe(cards[1]?.height);
  expect(cards.map((card) => card.gap)).toEqual([0, 0]);
});

test("a card opens its provider's page for the same range, which the address keeps", async ({
  page,
  openFixture,
}) => {
  await openUsage(page, openFixture);
  await loaded(page);
  await page.getByText('7 days', { exact: true }).click();
  await expect.poll(() => location(page)).toBe('/usage?span=7d');

  await page.getByRole('link', { name: 'Codex details' }).click();
  await expect.poll(() => location(page)).toBe('/usage/openai-codex?span=7d');
  await expect(page.getByRole('heading', { level: 1, name: 'Codex' })).toBeVisible();
  await expect(page.getByRole('radio', { name: '7 days' })).toBeChecked();
  await expect(page.getByRole('row', { name: /Claude Opus 5\.5/ })).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Usage' })
    .click();
  await expect.poll(() => location(page)).toBe('/usage?span=7d');
});

test("a provider's page shows its limits with their pace, totals, charts and where it went", async ({
  page,
  openFixture,
}) => {
  await openUsage(page, openFixture, {}, { route: '/usage/anthropic' });

  const limits = page.getByRole('region', { name: 'Limits' });

  await expect(limits.getByRole('meter', { name: 'Weekly limit usage' })).toBeVisible();
  await expect(limits.getByText(/^Weekly is on pace to hit the limit /)).toBeVisible();
  await expect(page.getByRole('term').filter({ hasText: 'Per day' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Spend by model' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tokens over time' })).toBeVisible();

  const places = page.getByRole('region', { name: 'Where it went' });

  await expect(places.getByText('test-chambers')).toBeVisible();
  await expect(places.getByRole('link', { name: 'Fix the login redirect loop' })).toBeVisible();
});

test('a provider with no spend in the range says so instead of drawing empty charts', async ({
  page,
  openFixture,
}) => {
  await openUsage(page, openFixture, {}, { route: '/usage/xai' });
  await expect(page.getByText('Nothing spent through xai in these 30 days')).toBeVisible();
  await expect(page.locator('.usage-chart')).toHaveCount(0);
});

test("Copilot's page charts the owner's own credits, even with nothing spent here", async ({
  page,
  openFixture,
}) => {
  await openUsage(page, openFixture, {}, { route: '/usage/github-copilot' });

  const credits = page.getByRole('region', { name: 'Your Copilot credits' });

  await expect(credits.getByText('GPT-6 Luna')).toBeVisible();
  await expect(page.getByText(/^Nothing spent/)).toHaveCount(0);
  await expect(
    page.getByText("52.5 credits, worth $0.53, covered by aperture's plan."),
  ).toBeVisible();
});

test('Vim reaches the header, totals, chart and cards, and j and k move through the cards', async ({
  page,
  openFixture,
}) => {
  await openUsage(page, openFixture, {}, { vim: true });
  await loaded(page);
  await page.locator('#topbar-button').focus();

  await page.keyboard.press('Control+j');
  await expect(page.locator('.page-header :focus')).toHaveCount(1);
  await page.keyboard.press('Control+j');
  await expect(page.locator('.usage-chart :focus, .usage-totals :focus')).toHaveCount(1);

  const cards = page.locator('.usage-cards :focus');

  for (let step = 0; step < 4 && !(await cards.count()); step++) {
    await page.keyboard.press('Control+j');
  }

  await expect(page.getByRole('link', { name: 'Anthropic details' })).toBeFocused();
  await page.keyboard.press('j');
  await expect(page.getByRole('link', { name: 'Codex details' })).toBeFocused();
  await page.keyboard.press('k');
  await expect(page.getByRole('link', { name: 'Anthropic details' })).toBeFocused();

  for (let step = 0; step < 4 && !(await page.locator('.page-header :focus').count()); step++) {
    await page.keyboard.press('Control+k');
  }

  await expect(page.locator('.page-header :focus')).toHaveCount(1);
});

test("Vim reaches a provider page's breadcrumb, range, charts and where its spend went", async ({
  page,
  openFixture,
}) => {
  await openUsage(page, openFixture, {}, { route: '/usage/anthropic', vim: true });
  await expect(page.getByRole('heading', { level: 1, name: 'Anthropic' })).toBeVisible();
  await page.locator('#topbar-button').focus();

  const crumb = page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Usage' });

  const chart = page.locator('.usage-chart :focus');

  await page.keyboard.press('Control+j');
  await expect(crumb).toBeFocused();
  await page.keyboard.press('Control+j');
  await expect(page.getByRole('radio', { name: '30 days' })).toBeFocused();
  await page.keyboard.press('Control+j');
  await expect(chart).toHaveAccessibleName(/^Daily spend by model/);
  await page.keyboard.press('Control+j');
  await expect(chart).toHaveAccessibleName(/^Daily tokens by kind/);
  await page.keyboard.press('Control+j');
  await expect(page.getByRole('link', { name: 'Fix the login redirect loop' })).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(chart).toHaveAccessibleName(/^Daily tokens by kind/);
});

const clashesIn = (page: Page, cards: string) =>
  page.evaluate((selector) => {
    const found: string[] = [];

    for (const card of document.querySelectorAll(selector)) {
      const edge = card.getBoundingClientRect();
      const provider = card.querySelector('.usage-card-title h3');

      if (provider && provider.getClientRects().length !== 1) {
        found.push(`${provider.textContent} wraps`);
      }

      for (const window of card.querySelectorAll('.limits-window')) {
        const parts = [
          ...window.querySelectorAll('.limits-window-name, strong, .limits-reset, .limits-amount'),
        ].map((part) => {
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

        for (const { text, box } of parts) {
          if (box.left < edge.left || box.right > edge.right) {
            found.push(`${text} leaves its card`);
          }
        }

        for (const [index, a] of parts.entries()) {
          for (const b of parts.slice(index + 1)) {
            if (
              a.box.left < b.box.right &&
              b.box.left < a.box.right &&
              a.box.top < b.box.bottom &&
              b.box.top < a.box.bottom
            ) {
              found.push(`${a.text} runs into ${b.text}`);
            }
          }
        }
      }
    }

    return found;
  }, cards);

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 900 }, isMobile: true });

  test('long names, reset times and amounts each keep their own room', async ({
    page,
    openFixture,
  }) => {
    await openUsage(page, openFixture, { crowded: true });
    await expect(page.locator('.usage-card')).toHaveCount(4);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    expect(await clashesIn(page, '.usage-card')).toEqual([]);
  });

  test("a provider's limits stay inside their card", async ({ page, openFixture }) => {
    await openUsage(page, openFixture, { crowded: true }, { route: '/usage/claude-code' });
    await expect(page.locator('.usage-limits .limits-window')).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    expect(await clashesIn(page, '.usage-limits')).toEqual([]);
  });
});

test('with no account signed in and nothing spent, the bones leave and nothing claims a limit', async ({
  page,
  openFixture,
}) => {
  const release = await openHeld(page, openFixture, { none: true });

  release();
  await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
  await expect(page.locator('.usage-card')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Usage' })).toBeVisible();
});
