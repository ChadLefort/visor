// In a real browser: it types into CodeMirror's Vim with trusted keys to see when autosave fires.
import type { Page } from '@playwright/test';
import { backendCaughtUp } from '@visor/testing/browser.fixture';

import { expect, line, status, test } from './file-editor-page.fixture';

const autosaving = (page: Page, mode: string) =>
  page.evaluate(`window.setAutosaveMode(${JSON.stringify(mode)})`);

// The page has no other window to move to, so leaving it is the event the browser would send.
const leaveWindow = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('blur')));

// Runs the page's clock past autosave's second of quiet, then lets any save it started land.
const quietFor = async (page: Page, ms: number) => {
  await page.clock.runFor(ms);
  await backendCaughtUp(page);
};

test.beforeEach(async ({ page }) => {
  await page.clock.install();
});

test('autosave waits for insert mode to end, and leaves the cursor where it was', async ({
  page,
  openEditor,
}) => {
  const { saves } = await openEditor();

  await autosaving(page, 'delay');
  await page.keyboard.type('Atyped');
  // A second's quiet isn't enough while it's still inserting.
  await quietFor(page, 1300);
  expect(saves).toEqual([]);
  await expect(status(page)).toContainText('INSERT');

  await page.keyboard.type(' more');
  await page.keyboard.press('Escape');
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]?.text).toContain('const first = 1;typed more');
  expect(saves[0]?.format).toBe(true);
  await expect(status(page)).toContainText('Saved');
  await expect(status(page)).not.toContainText('Unsaved');

  await page.keyboard.type('x');
  await expect(line(page, 0)).toHaveText('const first = 1;typed mor');
});

test('autosave is off until chosen, and then quiet about edits', async ({ page, openEditor }) => {
  const { saves } = await openEditor();

  await page.keyboard.type('x');
  await expect(status(page)).toContainText('Unsaved');
  await quietFor(page, 1200);
  expect(saves).toEqual([]);

  await autosaving(page, 'delay');
  await page.keyboard.type('x');
  await expect(status(page)).not.toContainText('Unsaved');
  await expect.poll(() => saves.length).toBe(1);
});

test('autosave stops at a conflict, until the owner decides', async ({ page, openEditor }) => {
  const { saves, conflictNext } = await openEditor();

  await autosaving(page, 'delay');
  conflictNext();
  await page.keyboard.type('x');
  await page.keyboard.press('Escape');
  await expect(status(page)).toContainText('Changed on disk');
  expect(saves.length).toBe(1);

  await page.keyboard.type('x');
  await page.keyboard.press('Escape');
  await leaveWindow(page);
  await quietFor(page, 1200);
  expect(saves.length).toBe(1);
  await expect(status(page)).toContainText('Unsaved');
});

test('on leaving a window it saves, but not in the middle of inserting', async ({
  page,
  openEditor,
}) => {
  const { saves } = await openEditor();

  await autosaving(page, 'leave');
  await page.keyboard.type('Atyped');
  await leaveWindow(page);
  await backendCaughtUp(page);
  expect(saves).toEqual([]);

  await page.keyboard.press('Escape');
  // It only saves on leaving, so a second's quiet does nothing.
  await quietFor(page, 1200);
  expect(saves).toEqual([]);

  await leaveWindow(page);
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]?.revision).toBe('r1');
});

test('read-only: nothing autosaves, whatever the choice', async ({ page, openEditor }) => {
  const { saves } = await openEditor({ search: '?read-only' });

  await autosaving(page, 'delay');
  await page.keyboard.type('x');
  await leaveWindow(page);
  await quietFor(page, 1200);
  expect(saves).toEqual([]);
});
