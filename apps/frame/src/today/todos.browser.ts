import type { Locator, Page } from '@playwright/test';
import { DEFAULT_FRAME_LAYOUT, type FrameToday } from '@visor/shared/frame';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';
import type { FrameServer } from '../testing/server.fixture';

test.use(FRAME_SCREEN);

// A Wednesday at noon in the page's zone, UTC, so each due day has a known label.
const NOW = new Date('2026-11-11T12:00:00Z');

// In Visor's order: overdue, then soonest first, then undated.
const TODOS: FrameToday['todos'] = [
  { id: 'plumber', title: 'Call the plumber', due: '2026-11-09', overdue: true, done: false },
  { id: 'filter', title: 'Replace furnace filter', due: '2026-11-11', overdue: false, done: false },
  { id: 'oil', title: 'Book the oil change', due: '2026-11-12', overdue: false, done: false },
  { id: 'gutters', title: 'Clean the gutters', due: '2026-11-14', overdue: false, done: false },
  { id: 'passport', title: 'Renew passport', due: '2026-11-27', overdue: false, done: false },
  { id: 'ink', title: 'Order printer ink', overdue: false, done: false },
];

// Under each title, on Today and over the photos alike, said in full past this week.
const LINES = ['Overdue', 'Today', 'Tomorrow', 'Saturday', 'Fri, Nov 27 · in 2 weeks'];

const pushTodos = (frame: FrameServer, todos: FrameToday['todos']) =>
  frame.push('today', { ...(frame.section('today') as FrameToday), todos });

/** The theme's warning color, as the browser computes it. */
const warning = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('span');

    probe.style.color = 'var(--warning)';
    document.querySelector('.active, .idle')?.append(probe);

    const color = getComputedStyle(probe).color;

    probe.remove();

    return color;
  });

const color = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).color);

test('labels each to-do by when it is due, overdue in the warning color', async ({
  page,
  frame,
  openFrame,
}) => {
  await page.clock.install({ time: NOW });
  pushTodos(frame, TODOS);
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();

  const card = page.locator('.card.todos');
  const due = card.locator('.todo-due');

  await expect(card.locator('.todo-title')).toHaveText(TODOS.map(({ title }) => title));
  await expect(due).toHaveText(LINES);
  // The undated one has no label.
  await expect(card.locator('.todo').last().locator('.todo-due')).toHaveCount(0);

  const alert = await warning(page);

  expect(await color(due.first())).toBe(alert);
  expect(await color(due.nth(1))).not.toBe(alert);

  pushTodos(frame, []);
  await expect(card.getByText('Nothing to do')).toBeVisible();
});

test('dates the to-dos over the photos as the tab does', async ({ page, frame, openFrame }) => {
  await page.clock.install({ time: NOW });
  pushTodos(frame, [
    ...TODOS,
    { id: 'recycling', title: 'Take out recycling', overdue: false, done: true },
  ]);
  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    idle: [{ id: 'todos', kind: 'todos', x: 0, y: 0, w: 6, h: 4 }],
  });
  await openFrame();
  await photoShown(page);

  const card = page.locator('.widgets .list-widget');
  const due = card.locator('.todo-due');

  // Done ones stay off; each due line reads as on the tab, and the undated one has none.
  await expect(card.locator('.todo-title')).toHaveText(TODOS.map(({ title }) => title));
  await expect(due).toHaveText(LINES);
  await expect(card.locator('.widget-todo').last().locator('.todo-due')).toHaveCount(0);
  expect(await color(due.first())).toBe(await warning(page));
  expect(await color(due.nth(1))).not.toBe(await warning(page));
});
