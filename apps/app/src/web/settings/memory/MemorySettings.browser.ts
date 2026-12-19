import type { Page } from '@playwright/test';
import type { MemoryOverview, MemoryReviewInput, MemorySwitch } from '@visor/shared/agents/memory';
import { expect, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { expectSectionStill, openHeldSection, openSettings } from '../settings-layout.fixture';
import { fakeSettings } from '../settings-server.fixture';
import { memoryOverview } from './memory.fixture';

type Sent = {
  switches: MemorySwitch[];
  reviews: MemoryReviewInput[];
  runs: number;
  overviews: number;
};

const memoryBackend = () => {
  let overview: MemoryOverview = memoryOverview();
  const sent: Sent = { switches: [], reviews: [], runs: 0, overviews: 0 };

  const handle = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/models/available') return Response.json({ models: [] });

    if (pathname === '/api/memory/overview') {
      const answer = overview;

      sent.overviews += 1;

      const { recheckMs: _recheck, ...review } = overview.review;

      overview = { ...overview, review: { ...review, running: false } };

      return Response.json(answer);
    }

    if (pathname === '/api/memory/switch') {
      const change = (await request.json()) as MemorySwitch;

      sent.switches.push(change);
      overview =
        change.id === undefined
          ? { ...overview, enabled: change.enabled }
          : {
              ...overview,
              memories: overview.memories.map((memory) =>
                memory.id === change.id ? { ...memory, enabled: change.enabled } : memory,
              ),
            };

      return Response.json(overview);
    }

    if (pathname === '/api/memory/review') {
      const { model, ...settings } = (await request.json()) as MemoryReviewInput;

      sent.reviews.push({ ...settings, model });
      overview = { ...overview, review: { ...overview.review, settings } };

      return Response.json(overview);
    }

    if (pathname === '/api/memory/review/run') {
      sent.runs += 1;
      overview = { ...overview, review: { ...overview.review, running: true, recheckMs: 3000 } };

      return Response.json(overview);
    }

    return undefined;
  };

  return { handle, sent };
};

const open = async (page: Page, openFixture: OpenFixture, at = '/settings/memory') => {
  const backend = memoryBackend();
  const settings = fakeSettings();

  await openSettings(
    page,
    openFixture,
    at,
    (request) => settings.handleRequest(request) ?? backend.handle(request),
  );

  return Object.assign(backend.sent, { settings });
};

const row = (page: Page, name: string) =>
  page
    .locator('.memory-row')
    .filter({ has: page.getByRole('link', { name: new RegExp(`^${name}`) }) });

const search = (page: Page) => page.evaluate('router.state.location.searchStr');

test('lists each memory in its group, and its switches save at once', async ({
  page,
  openFixture,
}) => {
  const sent = await open(page, openFixture);

  await expect(page.locator('.memory-group h2')).toHaveText([
    'Bot, read by chats without a project',
    'Projects, read by project chats, tickets and local tasks',
  ]);
  await expect(page.locator('.memory-row-link')).toHaveText([
    /^About you.*USER\.md1 entry/,
    /^Bot notes.*MEMORY\.md5 entries1 flagged/,
    /^All projectsWhat holds in every repository2 entries1 flagged/,
    /^test-chamber.*1 entry/,
    /^turret-redemption.*Off/,
  ]);

  await row(page, 'test-chamber').locator('.switch').click();
  await expect(row(page, 'test-chamber')).toContainText('Off');
  await page.locator('[data-setting-id="memory.enabled"] .switch').click();
  await expect(page.locator('.memory-groups')).toHaveAttribute('data-off', 'true');
  expect(sent.switches).toEqual([{ id: '/work/test-chamber', enabled: false }, { enabled: false }]);
});

test('a budget slider saves at once, reads the memories again, and resets to its default', async ({
  page,
  openFixture,
}) => {
  const sent = await open(page, openFixture);
  const budget = page.locator('[data-setting-id="memory.budgets.user"]');
  const slider = budget.getByRole('slider', { name: 'About you, USER.md' });

  await expect(budget.locator('output')).toHaveText('5,000 characters, about 1,250 tokens');
  await expect(budget.getByRole('button', { name: /^Reset/ })).toBeDisabled();

  const overviews = sent.overviews;

  await slider.focus();
  await slider.press('ArrowRight');
  await expect.poll(() => sent.settings.snapshot().settings.userMemoryBudget).toBe(5100);
  await expect(budget.locator('output')).toHaveText('5,100 characters, about 1,275 tokens');
  await expect.poll(() => sent.overviews).toBeGreaterThan(overviews);

  await budget.getByRole('button', { name: /^Reset/ }).click();
  await expect.poll(() => sent.settings.snapshot().settings.userMemoryBudget).toBeUndefined();
  await expect(budget.locator('output')).toHaveText('5,000 characters, about 1,250 tokens');
});

test('a memory opens in place, at its own address, with a filter for its flagged entries', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);

  await row(page, 'Bot notes').getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Bot notes', level: 2 })).toBeVisible();
  await expect.poll(() => search(page)).toBe('?memory=memory');
  await expect(page.getByText('Read by chats without a project.')).toBeVisible();
  await expect(page.locator('.memory-entry')).toHaveCount(5);

  await page.getByRole('radio', { name: /^Flagged/ }).click();
  await expect.poll(() => search(page)).toBe('?memory=memory&entries=flagged');
  await expect(page.locator('.memory-entry')).toHaveCount(1);

  await page.locator('.memory-back').click();
  await expect.poll(() => search(page)).toBe('');
  await expect(page.locator('.memory-row')).toHaveCount(5);
});

test('the review saves with Save, says how it went and runs on demand', async ({
  page,
  openFixture,
}) => {
  const sent = await open(page, openFixture);
  const review = page.locator('[data-setting-id="memory.review"]');

  await expect(review.locator('footer p')).toHaveText(
    'Last review today at 03:00. 9 entries checked, 2 flagged. Next review tomorrow at 03:00.',
  );
  await expect(review.getByRole('link', { name: 'Bot notes' })).toHaveAttribute(
    'href',
    '/chat/memory-review-bot',
  );

  const save = review.getByRole('button', { name: 'Save' });

  await expect(save).toBeDisabled();
  await review.locator('.day-picker-day').filter({ hasText: 'Sun' }).click();
  await save.click();
  await expect(save).toBeDisabled();
  expect(sent.reviews).toEqual([
    {
      enabled: true,
      time: '03:00',
      days: [1, 2, 3, 4, 5, 6],
      timeZone: await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone),
      model: null,
    },
  ]);

  await review.getByRole('button', { name: 'Review now' }).click();
  await expect(review.getByRole('button', { name: 'Reviewing...' })).toBeDisabled();
  await expect(review.getByRole('button', { name: 'Review now' })).toBeEnabled();
  expect(sent.runs).toBe(1);
});

test('an unsaved review holds the page, opening a memory or leaving for another section', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);

  const review = page.locator('[data-setting-id="memory.review"]');
  const leave = page.locator('.settings-leave-modal');

  await review.locator('.day-picker-day').filter({ hasText: 'Sun' }).click();
  await expect(review.getByRole('button', { name: 'Save' })).toBeEnabled();

  await row(page, 'Bot notes').getByRole('link').click();
  await expect(leave.locator('h2')).toHaveText('Leave this page?');
  await leave.getByRole('button', { name: /Keep editing/ }).click();
  await expect(leave).toHaveCount(0);
  await expect.poll(() => search(page)).toBe('');

  await page
    .locator('.settings-nav a')
    .filter({ hasText: /^\s*Models/ })
    .click();
  await expect(leave.locator('h2')).toHaveText('Leave this page?');
});

test('with Vim, j and k move through the memories', async ({ page, openFixture }) => {
  await open(page, openFixture);
  await expect(page.locator('.memory-row')).toHaveCount(5);
  await page.evaluate('setVimMode(true)');

  await row(page, 'About you').getByRole('link').focus();

  for (const name of ['Bot notes', 'All projects', 'test-chamber']) {
    await page.keyboard
      .press('j')
      .then(() => expect(row(page, name).getByRole('link')).toBeFocused());
  }

  await page.keyboard.press('k');
  await expect(row(page, 'All projects').getByRole('link')).toBeFocused();
});

test('with Vim, j and k move through an open memory’s entries', async ({ page, openFixture }) => {
  await open(page, openFixture, '/settings/memory?memory=memory');
  await expect(page.locator('.memory-entry')).toHaveCount(5);
  await page.evaluate('setVimMode(true)');

  const first = (text: string) =>
    page
      .locator('.memory-entry')
      .filter({ hasText: text })
      .locator('.memory-entry-actions button')
      .first();

  await first('staging deploy').focus();

  for (const text of ['Atlas hosts', 'Cake orders', 'turret choir']) {
    await page.keyboard.press('j').then(() => expect(first(text)).toBeFocused());
  }

  await page.keyboard.press('k');
  await expect(first('Cake orders')).toBeFocused();
});

const answerMemory = (request: Request) => memoryBackend().handle(request);

for (const width of [1440, 390]) {
  for (const [view, at] of [
    ['the list', 'memory'],
    ['an open memory', 'memory?memory=memory'],
  ] as const) {
    test(`${view} loads into bones as tall as it was, without a shift, at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      // A first visit, which leaves each part's height for the bones of the next.
      await page.setViewportSize({ width, height: 900 });
      await open(page, openFixture, `/settings/${at}`);
      await expect(page.locator('.memory-settings:not([data-skeleton])')).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const release = await openHeldSection(page, openFixture, at, answerMemory, { width });

      await expect(page.locator('.memory-settings[data-skeleton]')).toBeAttached();

      await expectSectionStill(page, release, ['.memory-settings > *']);
    });
  }
}
