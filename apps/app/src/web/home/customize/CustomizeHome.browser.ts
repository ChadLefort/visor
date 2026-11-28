import type { Locator, Page } from '@playwright/test';
import type { HomeCard } from '@visor/shared/home-cards';
import type { ServersOverview } from '@visor/shared/integrations/beszel';
import { expect, type OpenFixture, sheetSettled, test } from '@visor/testing/browser.fixture';

import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { openSettings } from '~/web/settings/settings-layout.fixture';
import { fakeSettings } from '~/web/settings/settings-server.fixture';

const system = (id: string, name: string) => ({
  id,
  name,
  status: 'up' as const,
  cpu: 12,
  memoryPercent: 41,
  diskPercent: 63,
  updatedAt: '2026-01-01T12:00:00.000Z',
  spark: [],
});

const SERVERS: ServersOverview = {
  connected: true,
  range: '1h',
  systems: [system('atlas1', 'Atlas'), system('pbody1', 'P-body')],
  containers: [],
};

// Needs you and Todos down the left, the weather and a server beside Needs you.
const CARDS: HomeCard[] = [
  { id: 'needs', kind: 'needs', x: 0, y: 0, w: 4, h: 6 },
  { id: 'weather', kind: 'weather', x: 4, y: 0, w: 4, h: 3 },
  { id: 'server', kind: 'server', x: 8, y: 0, w: 4, h: 4 },
  { id: 'todos', kind: 'todos', x: 0, y: 6, w: 4, h: 6 },
];

type Options = { cards?: HomeCard[]; width?: number; at?: string };

// Customize Home from the Settings fixture, with Home's cards as saved and Beszel's two systems.
const openCustomize = async (
  page: Page,
  openFixture: OpenFixture,
  { cards = CARDS, width = 1280, at = '/settings/home' }: Options = {},
) => {
  const settings = fakeSettings({
    ...settingsFixture,
    settings: { ...settingsFixture.settings, homeCards: cards },
  });

  await page.setViewportSize({ width, height: 900 });
  await openSettings(page, openFixture, at, (request) =>
    new URL(request.url).pathname === '/api/servers'
      ? Response.json(SERVERS)
      : settings.handleRequest(request),
  );
  await expect(page.getByRole('heading', { name: 'Customize Home' })).toBeVisible();

  return { settings, grid: page.getByRole('group', { name: 'Cards on Home' }) };
};

type Settings = ReturnType<typeof fakeSettings>;

const lastCards = (settings: Settings) => settings.saves.at(-1)?.settings.homeCards;

// Each saved card's place and size, in the order saved.
const boxes = (settings: Settings) =>
  lastCards(settings)?.map(({ id, x, y, w, h }) => `${id} ${x},${y} ${w}x${h}`);

const card = (grid: Locator, name: string) =>
  grid.getByRole('button', { name: new RegExp(`^${name}`) });

// One cell's pitch on screen: Home's 1200 px grid of 12 columns and 62 px rows, scaled to fit.
const cellOf = async (grid: Locator) => {
  const { width } = (await grid.boundingBox()) ?? { width: 0 };
  const scale = width / 1200;

  return { width: (1216 / 12) * scale, height: 62 * scale };
};

const drag = async (page: Page, from: { x: number; y: number }, by: { x: number; y: number }) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 2 });
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 2 });
  await page.mouse.up();
};

test.describe('at 1280', () => {
  test('a drag moves a card by cells, pushing the card in its way down, and saves all in reading order', async ({
    page,
    openFixture,
  }) => {
    const { settings, grid } = await openCustomize(page, openFixture);

    await expect(card(grid, 'Todos')).toBeVisible();

    const cell = await cellOf(grid);
    const todos = (await card(grid, 'Todos').boundingBox()) ?? { x: 0, y: 0 };

    // Todos four columns right and five rows up, onto the weather: the weather moves under it.
    await drag(
      page,
      { x: todos.x + 30, y: todos.y + 30 },
      { x: cell.width * 4, y: -cell.height * 5 },
    );

    await expect
      .poll(() => boxes(settings))
      .toEqual(['needs 0,0 4x6', 'server 8,0 4x4', 'todos 4,1 4x6', 'weather 4,7 4x3']);
    await expect(
      grid.getByRole('button', { name: 'Todos, 4 wide and 6 tall at column 5, row 2' }),
    ).toBeVisible();
  });

  test('the corner resizes a card by whole cells, and Shift and the arrows do too', async ({
    page,
    openFixture,
  }) => {
    const { settings, grid } = await openCustomize(page, openFixture);
    const weather = card(grid, 'Weather');

    await weather.hover();

    const corner = (await weather.locator('.hb-resize').boundingBox()) ?? { x: 0, y: 0 };
    const cell = await cellOf(grid);

    await drag(page, { x: corner.x + 4, y: corner.y + 4 }, { x: 0, y: cell.height * 2 });
    await expect
      .poll(() => boxes(settings)?.find((box) => box.startsWith('weather')))
      .toBe('weather 4,0 4x5');

    await weather.focus();
    await page.keyboard.press('Shift+ArrowLeft');
    await expect
      .poll(() => boxes(settings)?.find((box) => box.startsWith('weather')))
      .toBe('weather 4,0 3x5');
    await expect(weather).toBeFocused();
  });

  test('Delete removes the focused card, with Undo', async ({ page, openFixture }) => {
    const { settings, grid } = await openCustomize(page, openFixture);

    await card(grid, 'Weather').focus();
    await page.keyboard.press('Delete');
    await expect
      .poll(() => lastCards(settings)?.map((item) => item.id))
      .toEqual(['needs', 'server', 'todos']);
    await expect(card(grid, 'Server')).toBeFocused();

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => lastCards(settings)).toEqual(CARDS);
  });

  test('a card dragged from the library lands on the cell it was dropped on', async ({
    page,
    openFixture,
  }) => {
    const { settings, grid } = await openCustomize(page, openFixture);
    const cell = await cellOf(grid);

    await page.getByRole('row', { name: /^Clock/ }).dragTo(grid, {
      targetPosition: { x: cell.width * 6.5, y: cell.height * 6.5 },
    });
    await expect.poll(() => boxes(settings)?.at(-1)).toBe('clock 6,6 5x3');
    await expect(card(grid, 'Clock')).toHaveAttribute('aria-pressed', 'true');
  });

  test("the picked card's panel sets its size, what the weather shows and the server's system", async ({
    page,
    openFixture,
  }) => {
    const { settings, grid } = await openCustomize(page, openFixture, {
      at: '/settings/home?card=weather',
    });

    const panel = page.getByRole('complementary', { name: 'Weather, now' });

    await expect(panel.getByRole('radio', { name: 'Medium' })).toBeChecked();
    // The hours' medium size is ten columns wide, so the card moves left to fit.
    await panel.locator('.segment', { hasText: 'Hours' }).click();
    await expect
      .poll(() => lastCards(settings)?.find((item) => item.id === 'weather'))
      .toEqual({
        id: 'weather',
        kind: 'weather',
        shows: 'hourly',
        x: 2,
        y: 0,
        w: 10,
        h: 4,
      });

    await card(grid, 'Server').click();

    const server = page.getByRole('complementary', { name: 'Server, Atlas' });

    // Its own size is none of the presets.
    await expect(server.getByRole('radio', { name: 'Custom' })).toBeChecked();
    await server.locator('.segment', { hasText: 'Small' }).click();
    await server.getByRole('button', { name: /First listed/ }).click();
    await page.getByRole('option', { name: 'P-body' }).click();
    await expect
      .poll(() => lastCards(settings)?.find((item) => item.id === 'server'))
      .toMatchObject({
        system: 'pbody1',
        w: 4,
        h: 3,
      });
    await expect(page.getByRole('complementary', { name: 'Server, P-body' })).toBeVisible();
  });

  test('the keyboard alone adds a card, moves, resizes and removes it', async ({
    page,
    openFixture,
  }) => {
    const { settings, grid } = await openCustomize(page, openFixture, { cards: [] });

    await page.getByRole('row', { name: /^Clock/ }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => boxes(settings)).toEqual(['clock 0,0 5x3']);

    const clock = grid.getByRole('button', {
      name: 'Clock, 5 wide and 3 tall at column 1, row 1, medium',
    });

    await expect(clock).toBeFocused();

    // Keys pressed without a pause each step from the last, and save together once they rest.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(
      grid.getByRole('button', { name: /^Clock, 6 wide and 3 tall at column 2, row 2/ }),
    ).toBeFocused();
    await expect.poll(() => boxes(settings)).toEqual(['clock 1,1 6x3']);
    expect(settings.saves).toHaveLength(2);

    await page.keyboard.press('Delete');
    await expect.poll(() => lastCards(settings)).toEqual([]);
  });

  test('a held arrow moves the card on every repeat and saves once', async ({
    page,
    openFixture,
  }) => {
    const { settings, grid } = await openCustomize(page, openFixture);

    await card(grid, 'Todos').focus();

    // A key held down repeats its keydown.
    for (let repeat = 0; repeat < 6; repeat++) await page.keyboard.down('ArrowRight');

    await page.keyboard.up('ArrowRight');
    await expect(card(grid, 'Todos')).toHaveAccessibleName(/at column 7, row 7/);
    await expect
      .poll(() => boxes(settings)?.find((box) => box.startsWith('todos')))
      .toBe('todos 6,6 4x6');
    expect(settings.saves).toHaveLength(1);
  });

  test('a key move that changes the reading order keeps focus on the card', async ({
    page,
    openFixture,
  }) => {
    const { settings, grid } = await openCustomize(page, openFixture);
    const needs = card(grid, 'Needs you');

    // Needs you moves below the weather and the server, so it comes after them in reading order.
    await needs.focus();
    await page.keyboard.press('ArrowDown');
    await expect(needs).toHaveAccessibleName(/at column 1, row 2/);
    await expect(needs).toBeFocused();

    // Focus didn't fall to the page, so the next key still moves it.
    await page.keyboard.press('ArrowDown');
    await expect(needs).toHaveAccessibleName(/at column 1, row 3/);
    await expect(needs).toBeFocused();

    // Leaving the card saves at once.
    await card(grid, 'Weather').focus();
    await expect
      .poll(() => lastCards(settings)?.map((item) => item.id))
      .toEqual(['weather', 'server', 'needs', 'todos']);
    expect(settings.saves).toHaveLength(1);
  });

  test('a kind whose data is not set up says what it needs, and a hidden card says why', async ({
    page,
    openFixture,
  }) => {
    const { grid } = await openCustomize(page, openFixture);

    // The fixture has no Home Assistant.
    await expect(page.getByRole('row', { name: /^Weather/ })).toHaveCount(0);
    await expect(page.getByRole('listitem').filter({ hasText: 'Weather' })).toContainText(
      'Needs Home Assistant. Connect it under Bot, Connectors.',
    );

    await page.evaluate(() => {
      const { queryClient } = window as unknown as {
        queryClient: { setQueryData: (key: string[], update: (value: object) => object) => void };
      };

      queryClient.setQueryData(['dashboard'], (value) => ({
        ...value,
        sidebar: { off: ['todos'] },
      }));
    });
    await expect(card(grid, 'Todos')).toHaveAccessibleName(/hidden on Home while Todos is off$/);
    await expect(card(grid, 'Todos')).toContainText('Hidden while Todos is off');
  });

  test('Reset goes back to the first cards, and Undo brings these back', async ({
    page,
    openFixture,
  }) => {
    const { settings, grid } = await openCustomize(page, openFixture);

    await page.getByRole('button', { name: 'Reset' }).click();
    await expect.poll(() => settings.saves.length).toBe(1);
    expect(lastCards(settings)).toBeUndefined();
    await expect(page.getByRole('button', { name: 'Reset' })).toBeDisabled();
    await expect(card(grid, 'Weather')).toHaveCount(0);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => lastCards(settings)).toEqual(CARDS);
  });

  test('with Vim on, the panels, Home and the bar are panes, and j and k step through the cards', async ({
    page,
    openFixture,
  }) => {
    const { grid } = await openCustomize(page, openFixture, { at: '/settings/home?card=needs' });

    await page.evaluate('setVimMode(true)');
    await card(grid, 'Needs you').focus();
    await page.keyboard.press('j');
    await expect(card(grid, 'Weather')).toBeFocused();
    await page.keyboard.press('k');
    await expect(card(grid, 'Needs you')).toBeFocused();
    await page.keyboard.press('Control+l');
    await expect(page.locator('.se-picked :focus')).toHaveCount(1);
    await page.keyboard.press('Control+h');
    await expect(grid.locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Control+h');
    await expect(page.locator('.se-add-panel :focus')).toHaveCount(1);
    await page.keyboard.press('Control+k');
    await expect(page.locator('.se-bar :focus')).toHaveCount(1);
  });
});

test.describe('at 390', () => {
  const rows = (page: Page) => page.getByRole('grid', { name: 'Cards on Home' }).getByRole('row');

  test('the bar keeps Home, Reset and Done on one line, its title there for screen readers only', async ({
    page,
    openFixture,
  }) => {
    await openCustomize(page, openFixture, { width: 390 });

    const bar = page.locator('.se-bar');
    const heading = bar.getByRole('heading', { name: 'Customize Home', level: 1 });

    await expect(heading).toBeAttached();
    expect(await heading.evaluate((element) => element.getBoundingClientRect().width)).toBe(1);

    const tops = await Promise.all(
      [
        bar.getByRole('link', { name: 'Home' }),
        bar.getByRole('button', { name: 'Reset' }),
        bar.getByRole('link', { name: 'Done' }),
      ].map(async (control) => (await control.boundingBox())?.y),
    );

    expect(new Set(tops).size).toBe(1);
  });

  test('lists the cards in reading order, and a drag reorders them with the grid following', async ({
    page,
    openFixture,
  }) => {
    const { settings } = await openCustomize(page, openFixture, { width: 390 });

    await expect(rows(page)).toHaveText(['Needs you', 'Weather, now', 'Server, Atlas', 'Todos']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );

    // A pointer drags the row; its handle is how a keyboard or screen reader starts the drag.
    await rows(page)
      .filter({ hasText: 'Todos' })
      .dragTo(rows(page).first(), { targetPosition: { x: 120, y: 4 } });
    await expect
      .poll(() => lastCards(settings)?.map((item) => item.id))
      .toEqual(['todos', 'needs', 'weather', 'server']);
    await expect(rows(page)).toHaveText(['Todos', 'Needs you', 'Weather, now', 'Server, Atlas']);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => lastCards(settings)).toEqual(CARDS);
  });

  test("a row's switch takes its card off Home and puts it back", async ({ page, openFixture }) => {
    const { settings } = await openCustomize(page, openFixture, { width: 390 });
    const weather = page.getByRole('switch', { name: 'Show Weather, now on Home' });
    // Its input is hidden behind the track, which takes the press.
    const toggle = rows(page).filter({ hasText: 'Weather' }).locator('.switch');

    await toggle.click();
    await expect
      .poll(() => lastCards(settings)?.map((item) => item.id))
      .toEqual(['needs', 'server', 'todos']);
    await expect(weather).not.toBeChecked();

    // A row turned off has no settings to open, so turning it back on opens none.
    await rows(page).filter({ hasText: 'Weather' }).locator('.hb-row-name').click();
    await toggle.click();
    await expect.poll(() => lastCards(settings)).toEqual(CARDS);
    await expect(rows(page)).toHaveText(['Needs you', 'Weather, now', 'Server, Atlas', 'Todos']);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test("a row opens its card's settings", async ({ page, openFixture }) => {
    const { settings } = await openCustomize(page, openFixture, { width: 390 });

    await rows(page).filter({ hasText: 'Needs you' }).locator('.hb-row-name').click();

    const sheet = page.getByRole('dialog', { name: 'Needs you' });

    await sheetSettled(page);
    await sheet.locator('.segment', { hasText: 'Large' }).click();
    await expect
      .poll(() => lastCards(settings)?.find((item) => item.id === 'needs'))
      .toMatchObject({
        w: 6,
        h: 9,
      });
  });
});
