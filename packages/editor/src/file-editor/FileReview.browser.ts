import { backendCaughtUp, typeSequence } from '@visor/testing/browser/browser.fixture';

import { command, status } from './file-editor-page.fixture';
import {
  actions,
  AGENT,
  bar,
  button,
  doc,
  expect,
  marked,
  olds,
  ONLY_FOURTH,
  ORIGINAL,
  test,
} from './file-review-page.fixture';

test('a change on disk shows at once, marked, with the old text and the cursor kept', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  await typeSequence(page, 'jj');
  await expect(status(page)).toContainText('Ln 3');

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('Changed on disk');

  expect(await doc(page)).toBe(AGENT);
  await expect(status(page)).toContainText('Ln 3');
  await expect(status(page)).not.toContainText('Unsaved');
  await expect(olds(page)).toHaveText(['const second = 2;', 'const fourth = 4;']);
  await expect(marked(page)).toHaveText(['const second = 22;', 'const fourth = 44;']);
  await backendCaughtUp(page);
  expect(disk.saves).toEqual([]);
});

test('Reject writes that one change back with its revision, and undo can’t undo it', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  await expect(actions(page)).toHaveCount(2);

  await button(page, 'Reject').first().click();
  await expect(bar(page)).toContainText('1 change');

  expect(disk.saves).toHaveLength(1);
  expect(disk.saves[0]?.revision).toBe('r2');
  expect(disk.saves[0]?.format).toBe(false);
  expect(disk.text()).toBe(ONLY_FOURTH);
  expect(await doc(page)).toBe(ONLY_FOURTH);
  await expect(status(page)).not.toContainText('Unsaved');

  await page.locator('.cm-content').focus();
  await page.keyboard.press('u');
  expect(await doc(page)).toBe(disk.text());
});

test('a stale reject says so, leaves the newer change alone and shows it', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  await expect(actions(page)).toHaveCount(2);

  const newest = AGENT.replace('sixth', 'SIXTH');

  disk.agentWritesUnheard(newest);
  await button(page, 'Reject').first().click();

  await expect(status(page)).toContainText('changed again');
  expect(disk.text()).toBe(newest);
  await expect.poll(() => doc(page)).toBe(newest);
  await expect(status(page)).not.toContainText('Unsaved');
  await expect(bar(page)).toContainText('3 changes');
});

test('Reject all puts back what you last looked at, and Accept all starts over from now', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  await button(page, 'Reject all').click();
  await expect(bar(page)).toHaveCount(0);
  expect(disk.text()).toBe(ORIGINAL);
  expect(await doc(page)).toBe(ORIGINAL);

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  await button(page, 'Accept all').click();
  await expect(bar(page)).toHaveCount(0);
  expect(disk.text()).toBe(AGENT);
  expect(await doc(page)).toBe(AGENT);

  disk.agentWrites(`${AGENT}// more\n`);
  await expect(bar(page)).toContainText('1 change');
  await expect(actions(page)).toHaveCount(1);
  await expect(olds(page)).toHaveCount(0);
});

test('Accept takes one change in, so a later change doesn’t bring it back', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  await expect(actions(page)).toHaveCount(2);
  await button(page, 'Accept').first().click();
  await expect(bar(page)).toContainText('1 change');

  disk.agentWrites(AGENT.replace('first', 'FIRST'));
  await expect(bar(page)).toContainText('2 changes');
  await expect(olds(page)).toHaveText(['const first = 1;', 'const fourth = 4;']);
  expect(disk.saves).toEqual([]);
});

test('your own save never shows as a change, even when the formatter changes it', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  disk.options.reformat = (text) => `${text}// formatted\n`;

  await page.keyboard.type('Omine');
  await page.keyboard.press('Escape');
  await command(page, ':w');
  await expect(status(page)).toContainText('Saved');
  await expect.poll(() => doc(page)).toBe(disk.text());
  await expect.poll(() => page.evaluate('window.changesHeard()')).toBe(1);
  await backendCaughtUp(page);

  await expect(bar(page)).toHaveCount(0);
  expect(await doc(page)).toBe(disk.text());
  await expect(status(page)).not.toContainText('Unsaved');
  expect(disk.saves).toHaveLength(1);
});

test('your own save keeps showing the agent’s changes as they were, and not yours', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');

  await typeSequence(page, 'ggj');
  await page.keyboard.type('Omine');
  await page.keyboard.press('Escape');
  await command(page, ':w');
  await expect(status(page)).toContainText('Saved');

  await expect.poll(() => page.evaluate('window.changesHeard()')).toBe(2);
  await backendCaughtUp(page);
  expect(disk.text()).toContain('mine');
  await expect(olds(page)).toHaveText(['const second = 2;', 'const fourth = 4;']);
  expect(await marked(page).allTextContents()).not.toContain('mine');

  disk.agentWrites((disk.text() ?? '').replace('first', 'FIRST'));
  await expect(bar(page)).toContainText('3 changes');
  await expect(olds(page)).toHaveCount(3);
  expect(await marked(page).allTextContents()).not.toContain('mine');
});

test('a save that joins two changes shows them as one, so Accept takes what it shows', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');

  await typeSequence(page, 'ggjjdd');
  await command(page, ':w');
  await expect(status(page)).toContainText('Saved');
  await expect.poll(() => page.evaluate('window.changesHeard()')).toBe(2);
  await backendCaughtUp(page);

  await expect(bar(page)).toContainText('1 change');
  await expect(actions(page)).toHaveCount(1);
  await button(page, 'Accept').click();
  await expect(bar(page)).toHaveCount(0);

  disk.agentWrites((disk.text() ?? '').replace('first', 'FIRST'));
  await expect(bar(page)).toContainText('1 change');
  await expect(olds(page)).toHaveText(['const first = 1;']);
});

test('with your own edits, a reject writes what’s saved and leaves your typing unsaved', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  await expect(actions(page)).toHaveCount(2);

  await typeSequence(page, 'gg');
  await page.keyboard.type('Omine');
  await page.keyboard.press('Escape');
  await expect(status(page)).toContainText('Unsaved');

  await button(page, 'Reject').first().click();
  await expect(bar(page)).toContainText('1 change');

  expect(disk.text()).toBe(ONLY_FOURTH);
  expect(await doc(page)).toBe(`mine\n${ONLY_FOURTH}`);
  await expect(status(page)).toContainText('Unsaved');
});

test('a reject never takes typing inside the change with it', async ({ page, openReview }) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  await expect(actions(page)).toHaveCount(2);

  await typeSequence(page, 'ggj');
  await page.keyboard.type('Amine');
  await page.keyboard.press('Escape');
  await button(page, 'Reject').first().click();
  await expect(bar(page)).toContainText('1 change');

  expect(await doc(page)).toContain('const second = 22;mine');
  expect(disk.text()).toContain('const second = 2;\n');
});

test('typing the change’s new line above it while a reject writes leaves the typing alone', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  await expect(actions(page)).toHaveCount(2);

  const held = Promise.withResolvers<void>();

  disk.options.held = held.promise;
  await button(page, 'Reject').first().click();
  await expect.poll(() => disk.saves.length).toBe(1);
  await page.locator('.cm-content').focus();
  await typeSequence(page, 'ggj');
  await page.keyboard.type('Oconst second = 22;');
  await page.keyboard.press('Escape');
  held.resolve();
  await expect(bar(page)).toContainText('1 change');

  expect(disk.text()).toBe(ONLY_FOURTH);
  expect(await doc(page)).toBe(
    ONLY_FOURTH.replace('const second', 'const second = 22;\nconst second'),
  );
});

test('an agent writing over and over shows one review, with its elements staying put', async ({
  page,
  openReview,
}) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  await expect(olds(page)).toHaveCount(2);
  await page.evaluate(() => {
    Object.assign(globalThis, {
      firstOld: document.querySelector('.file-review-old'),
      barWentAway: false,
    });
    new MutationObserver(() => {
      if (!document.querySelector('.file-review-bar')) {
        Object.assign(globalThis, { barWentAway: true });
      }
    }).observe(document.body, { childList: true, subtree: true });
  });

  for (let write = 0; write < 12; write += 1) {
    const text = AGENT.replace('fourth = 44', `fourth = ${write}`);

    disk.agentWrites(text);
    // oxlint-disable-next-line react-doctor/async-await-in-loop -- Each write lands before the next.
    await expect.poll(() => doc(page)).toBe(text);
  }

  expect(await page.evaluate('globalThis.barWentAway')).toBe(false);
  expect(
    await page.evaluate(`globalThis.firstOld === document.querySelector('.file-review-old')`),
  ).toBe(true);
  await expect(olds(page)).toHaveText(['const second = 2;', 'const fourth = 4;']);
  expect(disk.saves).toEqual([]);
});

test('an agent putting it all back leaves nothing to review', async ({ page, openReview }) => {
  const disk = await openReview();

  disk.agentWrites(AGENT);
  await expect(bar(page)).toContainText('2 changes');
  disk.agentWrites(ORIGINAL);
  await expect(bar(page)).toHaveCount(0);
});
