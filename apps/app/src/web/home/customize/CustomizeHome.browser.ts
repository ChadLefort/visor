import type { Locator, Page } from '@playwright/test';
import type { HomeCard } from '@visor/shared/home-cards';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { settingsFixture } from '@/web/settings/fixtures.test-utils';
import { openSettings } from '@/web/settings/settings-layout.fixture';
import { fakeSettings } from '@/web/settings/settings-server.fixture';

type Options = { cards?: HomeCard[]; width?: number; at?: string };

// Customize Home from the Settings fixture, with Home's cards as saved, or the default three.
const openCustomize = async (
  page: Page,
  openFixture: OpenFixture,
  { cards, width = 1440, at = '/settings/home' }: Options = {},
) => {
  const settings = fakeSettings({
    ...settingsFixture,
    settings: { ...settingsFixture.settings, homeCards: cards },
  });

  await page.setViewportSize({ width, height: 900 });
  await openSettings(page, openFixture, at, settings.handleRequest);
  await expect(page.getByRole('heading', { name: 'Customize Home' })).toBeVisible();

  const grid = page.getByRole('group', { name: 'Cards on Home' });

  await expect(shownCards(grid).first()).toBeVisible();

  return { settings, grid };
};

// The preview's cards, not the controls inside them, which are inert there.
const shownCards = (grid: Locator) => grid.locator('[data-card]');

// Home's cards as the last save left them.
const lastCards = (settings: ReturnType<typeof fakeSettings>) =>
  settings.saves.at(-1)?.settings.homeCards;

const ids = (settings: ReturnType<typeof fakeSettings>) =>
  lastCards(settings)?.map((card) => `${card.id}${card.width ? `:${card.width}` : ''}`);

const kind = (page: Page, name: string) =>
  page
    .getByRole('grid', { name: 'Cards to add' })
    .getByRole('row', { name: new RegExp(`^${name}`) });

test('adds, moves, sizes and removes cards, saving each change at once', async ({
  page,
  openFixture,
}) => {
  const { settings, grid } = await openCustomize(page, openFixture);

  await expect(shownCards(grid)).toHaveText([/Needs you/, /Today/, /To-dos/]);
  await expect(kind(page, 'Needs you').getByLabel('On Home')).toBeVisible();

  // Keys that change nothing save nothing, so an untouched Home keeps following the default.
  await grid.getByRole('button', { name: /^Needs you/ }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(page.getByRole('button', { name: 'Reset' })).toBeDisabled();
  expect(settings.saves).toHaveLength(0);

  // A card not on Home goes on at the end, picked.
  await kind(page, 'Clock').click();
  await expect.poll(() => ids(settings)).toEqual(['needs', 'today', 'todos', 'clock']);
  await expect(grid.getByRole('button', { name: /^Clock/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByText('Saved. Home shows it now.')).toBeVisible();

  // Its panel makes it full width.
  const panel = page.getByRole('complementary', { name: 'Clock' });

  await panel.locator('.segment', { hasText: 'Full width' }).click();
  await expect(panel.getByRole('radio', { name: 'Full width' })).toBeChecked();
  await expect.poll(() => ids(settings)).toEqual(['needs', 'today', 'todos', 'clock:3']);

  // Arrows move the focused card through the order, Shift and arrows widen it, Delete removes it.
  const today = grid.getByRole('button', { name: /^Today/ });

  await today.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => ids(settings)).toEqual(['needs', 'todos', 'today', 'clock:3']);
  await expect(today).toBeFocused();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => ids(settings)).toEqual(['needs', 'todos', 'today:2', 'clock:3']);
  await expect(grid.getByRole('button', { name: 'Today, two columns' })).toBeFocused();
  await page.keyboard.press('Delete');
  await expect.poll(() => ids(settings)).toEqual(['needs', 'todos', 'clock:3']);
  await expect(grid.getByRole('button', { name: /^Clock/ })).toBeFocused();

  // A card on Home picks its card from the list rather than adding another.
  await kind(page, 'Needs you').click();
  await expect(grid.getByRole('button', { name: /^Needs you/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(settings.saves).toHaveLength(5);

  // Removing it from its panel passes focus to the card that took its place.
  await page.getByRole('button', { name: 'Remove from Home' }).click();
  await expect.poll(() => ids(settings)).toEqual(['todos', 'clock:3']);
  await expect(grid.getByRole('button', { name: /^To-dos/ })).toBeFocused();

  // Done goes back to Home.
  await page.getByRole('link', { name: 'Done' }).click();
  await expect(page.locator('.fixture-view')).toBeVisible();
});

// From the frame editor's smallest window up, the middle keeps Home's three columns.
for (const width of [1290, 1440])
  test(`lays the cards out as Home does, and a press picks a card rather than opening it, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const { grid } = await openCustomize(page, openFixture, {
      width,
      cards: [
        { id: 'clock', kind: 'clock', width: 3 },
        { id: 'needs', kind: 'needs', width: 2 },
        { id: 'todos', kind: 'todos' },
      ],
    });

    const boxes = await shownCards(grid).evaluateAll((cards) =>
      cards.map((card) => {
        const { width, top } = card.getBoundingClientRect();

        return { width: Math.round(width), top: Math.round(top) };
      }),
    );

    const [clock, needs, todos] = boxes;

    // Three columns: the clock across them, then Needs you two wide beside To-dos.
    expect(needs?.top).toBe(todos?.top);
    expect(Math.abs((clock?.width ?? 0) - 3 * (todos?.width ?? 0) - 32)).toBeLessThan(2);
    expect(Math.abs((needs?.width ?? 0) - 2 * (todos?.width ?? 0) - 16)).toBeLessThan(2);

    await grid.getByRole('button', { name: /^To-dos/ }).click({ position: { x: 60, y: 80 } });
    await expect(grid.getByRole('button', { name: /^To-dos/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page).toHaveURL(/fixture/);
    await expect(page.getByRole('heading', { name: 'Customize Home' })).toBeVisible();
  });

test('a card dragged from Cards lands where it is dropped, and a card dragged on Home moves', async ({
  page,
  openFixture,
}) => {
  const { settings, grid } = await openCustomize(page, openFixture);
  const needs = grid.getByRole('button', { name: /^Needs you/ });

  // Onto the left half of Needs you: before it.
  await kind(page, 'Working').dragTo(needs, { targetPosition: { x: 20, y: 60 } });
  await expect.poll(() => ids(settings)).toEqual(['working', 'needs', 'today', 'todos']);

  // To-dos onto the left half of Needs you.
  await grid
    .getByRole('button', { name: /^To-dos/ })
    .dragTo(needs, { targetPosition: { x: 20, y: 60 } });
  await expect.poll(() => ids(settings)).toEqual(['working', 'todos', 'needs', 'today']);
});

test("Reset goes back to the first three cards, and Undo brings the owner's back", async ({
  page,
  openFixture,
}) => {
  const cards: HomeCard[] = [
    { id: 'clock', kind: 'clock' },
    { id: 'weather', kind: 'weather', width: 2 },
  ];

  const { settings, grid } = await openCustomize(page, openFixture, { cards });

  await page.getByRole('button', { name: 'Reset' }).click();
  await expect.poll(() => settings.saves.length).toBe(1);
  expect(lastCards(settings)).toBeUndefined();
  await expect(shownCards(grid)).toHaveText([/Needs you/, /Today/, /To-dos/]);
  await expect(page.getByRole('button', { name: 'Reset' })).toBeDisabled();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => lastCards(settings)).toEqual(cards);
  await expect(shownCards(grid)).toHaveText([/Clock/, /Weather/]);
});

test('opens with the card the address names picked, and says when a view hides one', async ({
  page,
  openFixture,
}) => {
  const { grid } = await openCustomize(page, openFixture, { at: '/settings/home?card=today' });

  await expect(grid.getByRole('button', { name: /^Today/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('complementary', { name: 'Today' })).toBeVisible();

  // Calendar turned off on another device: Today stays here, dimmed, and says why.
  await page.evaluate(() => {
    const { queryClient } = window as unknown as {
      queryClient: { setQueryData: (key: string[], update: (value: object) => object) => void };
    };

    queryClient.setQueryData(['dashboard'], (value) => ({
      ...value,
      sidebar: { off: ['calendar'] },
    }));
  });
  await expect(grid.getByRole('button', { name: 'Today, one column, hidden' })).toContainText(
    'Hidden while Calendar is off',
  );
  await expect(page.getByRole('complementary', { name: 'Today' })).toContainText(
    'Hidden while Calendar is off.',
  );
});

test('stacks on a phone, where the keyboard still moves cards and nothing scrolls sideways', async ({
  page,
  openFixture,
}) => {
  const { settings, grid } = await openCustomize(page, openFixture, { width: 390 });

  const lefts = await shownCards(grid).evaluateAll((cards) =>
    cards.map((card) => Math.round(card.getBoundingClientRect().left)),
  );

  expect(new Set(lefts).size).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await grid.getByRole('button', { name: /^To-dos/ }).focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => ids(settings)).toEqual(['needs', 'todos', 'today']);

  // Stacked, a card dropped on another's lower half goes under it.
  const needs = grid.getByRole('button', { name: /^Needs you/ });
  const box = await needs.boundingBox();

  await grid
    .getByRole('button', { name: /^Today/ })
    .dragTo(needs, { targetPosition: { x: 300, y: (box?.height ?? 200) - 20 } });
  await expect.poll(() => ids(settings)).toEqual(['needs', 'today', 'todos']);
});

test('with Vim on, the header, the panels and Home are panes, and j and k step through the cards', async ({
  page,
  openFixture,
}) => {
  const { grid } = await openCustomize(page, openFixture, { at: '/settings/home?card=needs' });

  await page.evaluate('setVimMode(true)');
  await grid.getByRole('button', { name: /^Needs you/ }).focus();
  await page.keyboard.press('j');
  await expect(grid.getByRole('button', { name: /^Today/ })).toBeFocused();
  await page.keyboard.press('Control+l');
  await expect(page.locator('.se-picked :focus')).toHaveCount(1);
  await page.keyboard.press('Control+h');
  await expect(grid.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Control+h');
  await expect(page.locator('.se-add-panel :focus')).toHaveCount(1);
  await page.keyboard.press('Control+k');
  await expect(page.locator('.se-bar :focus')).toHaveCount(1);
});
