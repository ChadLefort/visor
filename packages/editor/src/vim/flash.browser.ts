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

test('labels skip what could come next, so typing it narrows instead', async ({
  page,
  openEditor,
}) => {
  await openEditor();
  await page.keyboard.type('sc');
  await expect(labels(page)).toHaveCount(4);
  await expect(labels(page)).not.toContainText(['o']);

  await page.keyboard.type('on');
  await expect(labels(page)).toHaveCount(4);
  await expect(labels(page)).not.toContainText(['s']);
  await page.keyboard.type('s');
  await expect(labels(page)).toHaveCount(3);

  await page.keyboard.press('Escape');
  await expect(labels(page)).toHaveCount(0);
  await page.keyboard.type('x');
  await expect(line(page, 0)).toHaveText('onst first = 1;');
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

test('only what is on screen gets labels', async ({ page, openEditor }) => {
  const text = Array.from({ length: 300 }, (_, index) => `item ${index}`).join('\n');

  await openEditor({ search: `?${new URLSearchParams({ text })}` });
  await page.keyboard.type('sitem');
  await expect(labels(page).first()).toBeVisible();

  const shown = await labels(page).count();

  expect(shown).toBeLessThan(100);

  for (const label of await labels(page).all()) await expect(label).toBeInViewport();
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
