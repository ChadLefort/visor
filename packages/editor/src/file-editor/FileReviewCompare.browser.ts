// In a real browser: Compare's differences are CodeMirror decorations, settled while Vim types.
import type { Page } from '@playwright/test';
import { backendCaughtUp, typeSequence } from '@visor/testing/browser.fixture';

import { command, status } from './file-editor-page.fixture';
import {
  actions,
  AGENT,
  bar,
  button,
  doc,
  expect,
  olds,
  ONLY_FOURTH,
  ORIGINAL,
  OTHER,
  PATH,
  test,
} from './file-review-page.fixture';

// Typing while a change lands, which Compare settles, and a file deleted while it's reviewed.

const showFile = async (page: Page, path: string, starts: string) => {
  await page.evaluate(`window.showFile(${JSON.stringify(path)})`);
  await expect.poll(async () => String(await doc(page)).startsWith(starts)).toBe(true);
};

const typeMine = async (page: Page) => {
  await page.keyboard.type('Omine');
  await page.keyboard.press('Escape');
};

test('typing while a change lands keeps both, and Compare ends merged and unsaved', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();
  const mine = ORIGINAL.replace('sixth = 6', 'sixth = 600');

  await typeSequence(page, '5jcc');
  await page.keyboard.type('const sixth = 600;');
  await page.keyboard.press('Escape');
  await expect(status(page)).toContainText('Unsaved');

  disk.agentWrites(AGENT);
  await expect(status(page)).toContainText('Changed on disk');
  expect(await doc(page)).toBe(mine);
  expect(disk.text()).toBe(AGENT);

  await button(page, 'Compare').click();
  await expect(bar(page)).toContainText('Comparing with the disk');
  await expect(bar(page)).toContainText('3 differences');
  await expect(olds(page)).toHaveText([
    'const second = 22;',
    'const fourth = 44;',
    'const sixth = 6;',
  ]);
  // Nothing's been touched by just looking.
  expect(await doc(page)).toBe(mine);
  expect(disk.text()).toBe(AGENT);

  // Mine for the first of them, the disk's for the second, and mine again for the last.
  await button(page, 'Keep mine').first().click();
  await expect(bar(page)).toContainText('2 differences');
  await expect(actions(page)).toHaveCount(2);
  await button(page, 'Take the disk’s').first().click();
  await expect(bar(page)).toContainText('1 difference');
  await expect(actions(page)).toHaveCount(1);
  await button(page, 'Keep mine').click();
  await expect(bar(page)).toHaveCount(0);

  expect(await doc(page)).toBe(ONLY_FOURTH.replace('sixth = 6', 'sixth = 600'));
  expect(disk.text()).toBe(AGENT);
  expect(disk.saves).toEqual([]);
  await expect(status(page)).toContainText('Unsaved');
  await expect(status(page)).not.toContainText('Changed on disk');

  // Saving's left to you, and goes in on top of what you've now seen.
  await page.locator('.cm-content').focus();
  await command(page, ':w');
  await expect(status(page)).toContainText('Saved');
  expect(disk.saves.at(-1)?.revision).toBe('r2');
  expect(disk.text()).toBe(ONLY_FOURTH.replace('sixth = 6', 'sixth = 600'));
});

test('Compare can take all of the disk’s, and undo brings yours back', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  await typeMine(page);
  disk.agentWrites(AGENT);
  await expect(status(page)).toContainText('Changed on disk');

  await button(page, 'Compare').click();
  await expect(bar(page)).toContainText('Comparing');
  await button(page, 'Take the disk’s for all').click();
  await expect(bar(page)).toHaveCount(0);
  expect(await doc(page)).toBe(AGENT);
  await expect(status(page)).not.toContainText('Unsaved');

  await page.locator('.cm-content').focus();
  await page.keyboard.press('u');
  await expect.poll(async () => String(await doc(page)).includes('mine')).toBe(true);
  await expect(status(page)).toContainText('Unsaved');
  expect(disk.text()).toBe(AGENT);
});

test('Compare carries on after going to another tab and back', async ({ page, openReview }) => {
  const disk = await openReview();

  await typeMine(page);
  disk.agentWrites(AGENT);
  await expect(status(page)).toContainText('Changed on disk');
  await button(page, 'Compare').click();
  await expect(bar(page)).toContainText('3 differences');

  await showFile(page, OTHER, 'other\n');
  await page.evaluate(`window.showFile(${JSON.stringify(PATH)})`);
  await expect(bar(page)).toContainText('Comparing with the disk');
  await button(page, 'Take the disk’s for all').click();
  await expect(bar(page)).toHaveCount(0);

  expect(await doc(page)).toBe(AGENT);
  expect(disk.saves).toEqual([]);
});

test('a file changing again during Compare compares against the newest, losing neither', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  await typeMine(page);
  disk.agentWrites(AGENT);
  await expect(status(page)).toContainText('Changed on disk');
  await button(page, 'Compare').click();
  await expect(bar(page)).toContainText('3 differences');

  const newest = AGENT.replace('sixth', 'SIXTH');

  disk.agentWrites(newest);
  await expect(bar(page)).toContainText('4 differences');
  expect(await doc(page)).toContain('mine');
  expect(disk.text()).toBe(newest);

  await button(page, 'Stop comparing').click();
  await expect(status(page)).toContainText('Changed on disk');
  expect(await doc(page)).toContain('mine');
});

// The tabs look at the list once a file's deleted, which could close it: this waits for that look.
const tabsLookedAgain = async (page: Page, disk: { counts: { trees: number } }, since: number) => {
  await expect.poll(() => disk.counts.trees).toBeGreaterThan(since);
  await backendCaughtUp(page);
};

test('a file deleted while showing changes stays, says so and can be restored', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');

  const trees = disk.counts.trees;

  disk.agentDeletes();
  await expect(bar(page)).toContainText('Deleted on disk');
  await expect(actions(page)).toHaveCount(0);

  // Not closed by the tabs' look at the list, which the deletion prompts.
  await tabsLookedAgain(page, disk, trees);
  await expect(page.locator('.cm-content')).toBeAttached();
  expect(await doc(page)).toBe(AGENT);
  await expect(olds(page)).toHaveText(['const second = 2;', 'const fourth = 4;']);
  await expect(status(page)).toContainText('Unsaved');

  await button(page, 'Restore').click();
  await expect(bar(page)).toHaveCount(0);
  expect(disk.text()).toBe(ORIGINAL);
  expect(await doc(page)).toBe(ORIGINAL);
  await expect(status(page)).not.toContainText('Unsaved');
});

test('a deleted file is still deleted after going to another tab and back', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  await showFile(page, OTHER, 'other\n');
  await showFile(page, PATH, 'const first');

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  disk.agentDeletes();
  await expect(bar(page)).toContainText('Deleted on disk');

  await showFile(page, OTHER, 'other\n');
  await page.evaluate(`window.showFile(${JSON.stringify(PATH)})`);
  await expect(bar(page)).toContainText('Deleted on disk');
  // Whatever coming back asked of the disk has been answered.
  await backendCaughtUp(page);
  expect(await doc(page)).toBe(AGENT);
  await expect(status(page)).toContainText('Unsaved');
  await expect(bar(page)).toBeAttached();
  expect(disk.text()).toBeUndefined();
});

test('a deleted file with unsaved edits saves back on the next save', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  await typeMine(page);
  disk.agentDeletes();
  await expect(bar(page)).toContainText('Deleted on disk');
  expect(await doc(page)).toContain('mine');

  await command(page, ':w');
  await expect(bar(page)).toHaveCount(0);
  await expect(status(page)).not.toContainText('Unsaved');
  expect(disk.text()).toContain('mine');
});

test('a deleted file coming back goes back to following the disk', async ({ page, openReview }) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  disk.agentDeletes();
  await expect(bar(page)).toContainText('Deleted on disk');

  disk.agentWrites(ORIGINAL);
  await expect(bar(page)).toHaveCount(0);
  expect(await doc(page)).toBe(ORIGINAL);
});

test('Close on a deleted file lets go of it', async ({ page, openReview }) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  disk.agentDeletes();
  await expect(bar(page)).toContainText('Deleted on disk');
  await button(page, 'Close').click();
  await expect(page.locator('.cm-content')).toHaveCount(0);
});

test('a clean file with nothing showing just loses its tab when it’s deleted', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  disk.agentDeletes();
  await expect(page.locator('.cm-content')).toHaveCount(0);
});
