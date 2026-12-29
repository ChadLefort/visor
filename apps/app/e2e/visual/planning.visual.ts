import type { Page } from '@playwright/test';

import { visit } from '../demo.fixture';
import { OUTSIDE_CONTAINER, VISUAL } from './capture.fixture';
import {
  capture,
  captureDialog,
  expect,
  inEachTheme,
  nextRun,
  openCalendar,
  test,
} from './screen.fixture';

test.skip(!VISUAL, OUTSIDE_CONTAINER);

const openTodos = async (page: Page) => {
  await visit(page, '/todos');
  await expect(page.getByRole('grid', { name: 'Today' }).getByRole('row').first()).toBeVisible();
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
