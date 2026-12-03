import { status } from './file-editor-page.fixture';
import {
  AGENT,
  bar,
  button,
  doc,
  expect,
  olds,
  OTHER,
  PATH,
  storedBaselines,
  test,
} from './file-review-page.fixture';

test('with nothing to review, ]r says so', async ({ page, openReview }) => {
  await openReview();
  await page.keyboard.type(']r');
  await expect(status(page)).toContainText('No changes to review');
});

test('a change while the file’s tab is in the background shows on coming back', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  await page.evaluate(`window.showFile(${JSON.stringify(OTHER)})`);
  await expect.poll(() => doc(page)).toBe('other\n');

  disk.agentWrites(AGENT);
  await expect.poll(() => page.evaluate('window.changesHeard()')).toBe(1);
  await page.evaluate(`window.showFile(${JSON.stringify(PATH)})`);
  await expect(bar(page)).toContainText('2 changes');
  await expect(olds(page)).toHaveText(['const second = 2;', 'const fourth = 4;']);
});

test('what you last looked at outlasts a reload, until you accept it', async ({
  page,
  openReview,
}) => {
  await page.clock.install();

  const disk = await openReview();
  const url = page.url();

  await page.goto('about:blank');
  disk.agentWritesUnheard(AGENT);
  await page.goto(url);
  await expect(bar(page)).toContainText('2 changes');
  await expect(olds(page)).toHaveCount(2);
  expect(await doc(page)).toBe(AGENT);
  await expect(olds(page)).toHaveText(['const second = 2;', 'const fourth = 4;']);

  await button(page, 'Accept all').click();
  await expect(bar(page)).toHaveCount(0);
  await expect
    .poll(async () => (await storedBaselines(page)).every((text) => text === AGENT))
    .toBe(true);

  await page.goto(url);
  await expect.poll(() => page.evaluate('window.documentText?.()')).toBe(AGENT);
  await page.clock.runFor(600);
  expect(await storedBaselines(page)).toEqual([AGENT]);
  await expect(bar(page)).toHaveCount(0);
});

test('with editing off, changes show and there’s no Reject', async ({ page, openReview }) => {
  const disk = await openReview('?read-only');

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  await expect(olds(page)).toHaveCount(2);
  expect(await doc(page)).toBe(AGENT);

  const labels = await page
    .locator('.file-review-bar button, .file-review-actions button')
    .allTextContents();

  expect(labels).toContain('Accept all');
  expect(labels).toContain('Accept');
  expect(labels).not.toContain('Reject');
  expect(labels).not.toContain('Reject all');

  await button(page, 'Accept all').click();
  await expect(bar(page)).toHaveCount(0);
  expect(disk.saves).toEqual([]);
});
