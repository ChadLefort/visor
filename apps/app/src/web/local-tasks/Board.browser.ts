import type { Page } from '@playwright/test';
import type { Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { dashboard, generalTicket, task } from './test-fixtures';

// The Board's load: its heading, filter and lanes hold their places while the dashboard is read, and
// each lane has as many card bones as it last had cards.

const ticket = (key: string, status: Ticket['status']): Ticket => ({
  ...generalTicket,
  key,
  summary: `Fix ${key}`,
  status,
});

const localTask = (id: number, planning: 'backlog' | 'ready') => ({
  ...task,
  id: `task-12345678-1234-4234-8234-12345678900${id}`,
  title: `Local task ${id}`,
  planning,
});

// Two in Backlog, one Ready, none In progress, two in Review, one Blocked and two Done.
const full: Dashboard = {
  ...dashboard,
  localTasks: [localTask(1, 'backlog'), localTask(2, 'backlog'), localTask(3, 'ready')],
  tickets: [
    ticket('TEST-1', 'approval'),
    ticket('TEST-2', 'waiting'),
    ticket('TEST-3', 'blocked'),
    ticket('TEST-4', 'completed'),
    ticket('TEST-5', 'completed'),
  ],
};

const empty: Dashboard = { ...dashboard, localTasks: [], tickets: [] };

const boardBackend = (board: Dashboard, held?: Promise<void>) => async (request: Request) => {
  const path = new URL(request.url).pathname;

  if (path !== '/api/dashboard') return path.startsWith('/api/') ? Response.json([]) : undefined;

  await held;

  return Response.json(board);
};

const PARTS = [
  '.board-heading',
  '.board-heading > :last-child',
  '#board-title',
  '.filter-bar',
  '.filter-bar > :first-child',
  '.board-columns',
  '.board-column',
];

// Each part's place and size, to the pixel, and the cards in each lane.
const layout = (page: Page) =>
  page.evaluate((parts) => {
    const box = (element: Element) => {
      const { left, top, width, height } = element.getBoundingClientRect();

      return [left, top, width, height].map(Math.round);
    };

    return {
      boxes: parts.map((selector) => [...document.querySelectorAll(selector)].map(box)),
      cards: [...document.querySelectorAll('.board-card-list')].map(
        (list) => list.querySelectorAll('.board-card-row').length,
      ),
      // Every card, each as tall as last time, as the bones keep each card's height.
      rows: [...document.querySelectorAll('.board-card-list')].map((list) =>
        [...list.querySelectorAll('.board-card-row')].map(box),
      ),
    };
  }, PARTS);

// Shows the board once so it remembers its lanes and cards, then again with the dashboard held.
const reopenHeld = async (
  page: Page,
  openFixture: (entry: URL) => Promise<void>,
  board: Dashboard,
  held: Promise<void>,
) => {
  await fakeBackend(page, boardBackend(board));
  await openFixture(new URL('./Board.fixture.tsx', import.meta.url));
  await expect(page.locator('.board-column')).toHaveCount(6);
  await expect(page.locator('[aria-busy]')).toHaveCount(0);
  // The board keeps its cards' heights as they settle, in the web font and the page's styles.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const kept = localStorage.getItem('visor:board:lanes') ?? '';

        return [...document.querySelectorAll('[data-board-card]')].every((card) =>
          kept.includes(
            String(Math.round(Number.parseFloat(getComputedStyle(card).height) * 100) / 100),
          ),
        );
      }),
    )
    .toBe(true);
  await fakeBackend(page, boardBackend(board, held));
  await page.reload();
  await expect(page.getByRole('status', { name: 'Opening the board' })).toBeAttached();
};

for (const [width, isMobile] of [
  [390, true],
  [1440, false],
] as const)
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, isMobile, hasTouch: isMobile });

    for (const [name, board, cards] of [
      ['full', full, [2, 1, 0, 2, 1, 2]],
      ['empty', empty, [0, 0, 0, 0, 0, 0]],
    ] as const)
      test(`an ${name} board lands where its skeleton was, with as many cards as last time`, async ({
        page,
        openFixture,
      }) => {
        const { promise: held, resolve: release } = Promise.withResolvers<void>();

        try {
          await reopenHeld(page, openFixture, board, held);

          const loading = await layout(page);

          expect(loading.cards).toEqual(cards);
          await expect(page.getByText(/No tasks/)).toHaveCount(0);
          release();
          await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);

          const loaded = await layout(page);

          expect(loaded.cards).toEqual(cards);
          expect(loaded.boxes).toEqual(loading.boxes);
          expect(loaded.rows).toEqual(loading.rows);
        } finally {
          release();
        }
      });
  });

test('on a phone the title is for screen readers only, loading or not, as the top bar names it', async ({
  page,
  openFixture,
}) => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  await page.setViewportSize({ width: 390, height: 844 });

  try {
    await fakeBackend(page, boardBackend(full, held));
    await openFixture(new URL('./Board.fixture.tsx', import.meta.url));
    await expect(page.getByRole('status', { name: 'Opening the board' })).toBeAttached();

    const title = page.locator('#board-title');

    expect((await title.boundingBox())?.width).toBeLessThanOrEqual(1);
    release();
    await expect(page.locator('[aria-busy]')).toHaveCount(0);
    expect((await title.boundingBox())?.width).toBeLessThanOrEqual(1);
  } finally {
    release();
  }
});
