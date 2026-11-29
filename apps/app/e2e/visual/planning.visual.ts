import type { Page } from '@playwright/test';

import { visit } from '../demo.fixture';
import { OUTSIDE_CONTAINER, VISUAL } from './capture.fixture';
import { capture, captureDialog, expect, inEachTheme, test } from './screen.fixture';

test.skip(!VISUAL, OUTSIDE_CONTAINER);

// When a cron runs next is on the server's real clock.
const nextRun = (page: Page) => page.getByText(/^Next [A-Z][a-z]{2} \d/);

const openTodos = async (page: Page) => {
  await visit(page, '/todos');
  await expect(page.getByRole('grid', { name: 'Today' }).getByRole('row').first()).toBeVisible();
};

const openCalendar = async (page: Page, view: 'month' | 'week' | 'agenda') => {
  // The demo's hourly cron runs at the minute the demo started, so its runs stay off the calendar,
  // as the filter on this device would leave them.
  await page.addInitScript(() =>
    localStorage.setItem(
      'visor:calendar:filter',
      JSON.stringify({ state: { kinds: ['run'], calendars: [], crons: [] }, version: 1 }),
    ),
  );
  await visit(page, `/calendar?view=${view}`);

  await expect(page.getByRole('radio', { name: view, exact: false })).toBeChecked();
  await expect(
    page.getByRole('button', { name: /^Mandatory fun go\/no-go/ }).first(),
  ).toBeVisible();
};

inEachTheme((shot) => {
  test('Todos', async ({ page }) => {
    await openTodos(page);
    await capture(page, shot('todos.png'), [nextRun(page)]);
  });

  test("the Calendar's month", async ({ page }) => {
    await openCalendar(page, 'month');
    await capture(page, shot('calendar-month.png'));
  });
});

for (const view of ['week', 'agenda'] as const) {
  test(`the Calendar's ${view}`, async ({ page }) => {
    await openCalendar(page, view);
    await capture(page, `one-dark-calendar-${view}.png`);
  });
}

test('the event editor', async ({ page }) => {
  await openCalendar(page, 'week');
  await page
    .getByRole('button', { name: /^Mandatory fun go\/no-go/ })
    .first()
    .click();

  await expect(page.getByRole('dialog')).toBeVisible();
  await captureDialog(page, 'one-dark-event-editor.png');
});

test('the todo editor', async ({ page }) => {
  await openTodos(page);
  await page
    .getByRole('row', { name: 'Review the release notes' })
    .getByText('Review the release notes')
    .first()
    .click();

  await expect(page.getByRole('dialog')).toBeVisible();
  await captureDialog(page, 'one-dark-todo-editor.png');
});
