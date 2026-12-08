import type { Page } from '@playwright/test';

import { expect, line, test } from '../file-editor/file-editor-page.fixture';

const labels = (page: Page) => page.locator('.cm-flash-label');

test('s labels the matches on screen, and typing a label jumps there', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  await page.keyboard.type('sst');
  await expect(labels(page)).toHaveText(['a', 's', 'd', 'f']);

  await page.keyboard.type('f');
  await expect(labels(page)).toHaveCount(0);
  await page.keyboard.type('x');
  await expect(line(page, 2)).toHaveText('cont third = 3;');
});

test('a key that matches nothing ends it where the cursor was', async ({ page, openEditor }) => {
  await openEditor();
  await page.keyboard.type('j');
  await page.keyboard.type('sth');
  await expect(labels(page)).toHaveText(['a']);

  await page.keyboard.type('q');
  await expect(labels(page)).toHaveCount(0);
  await page.keyboard.type('x');
  await expect(line(page, 1)).toHaveText('onst second = 2;');
});

test('in visual mode the selection reaches the label, and Esc keeps it', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  await page.keyboard.type('vsfi');
  await expect(labels(page)).toHaveText(['a']);
  await page.keyboard.press('Escape');
  await expect(labels(page)).toHaveCount(0);

  await page.keyboard.type('sth');
  await page.keyboard.type('a');
  await page.keyboard.type('d');
  await expect(line(page, 0)).toHaveText('hird = 3;');
});
