// In a real browser: the Code view names who changed a file, and reviews it over one stream.
import type { Page } from '@playwright/test';
import { status } from '@visor/editor/testing/file-editor/file-editor-page.fixture.ts';
import {
  AGENT,
  bar,
  button,
  doc,
  expect,
  ONLY_SECOND,
  ORIGINAL,
  OTHER,
  PATH,
  test,
} from '@visor/editor/testing/file-editor/file-review-page.fixture.ts';
import type { ReviewDisk } from '@visor/editor/testing/file-editor/file-review-page.fixture.ts';
import { backendCaughtUp, typeSequence } from '@visor/testing/browser/browser.fixture';

const reviewTest = test.extend<{ disk: ReviewDisk }>({
  disk: async ({ openReview }, use) =>
    use(await openReview('', new URL('./FileReview.fixture.tsx', import.meta.url))),
});

const press = (page: Page, label: string) => button(page, label).click();

reviewTest(
  'names the one conversation running in the directory, and doesn’t guess among several',
  async ({ page, disk }) => {
    await page.evaluate(`window.setRunning(['Fix the login redirect loop'])`);
    disk.agentWrites(AGENT);
    await expect(bar(page)).toContainText('Changed by Fix the login redirect loop');
    await press(page, 'Accept all');
    await expect(bar(page)).toHaveCount(0);

    await page.evaluate(`window.setRunning(['One', 'Another'])`);
    disk.agentWrites(ORIGINAL);
    await expect(bar(page)).toContainText('Changed on disk');
    await press(page, 'Accept all');
    await expect(bar(page)).toHaveCount(0);

    await page.evaluate(`window.setRunning([])`);
    disk.agentWrites(AGENT);
    await expect(bar(page)).toContainText('Changed on disk');
  },
);

reviewTest(
  'a name stops being claimed once someone else could have made the change',
  async ({ page, disk }) => {
    await page.evaluate(`window.setRunning(['One'])`);
    disk.agentWrites(AGENT);
    await expect(bar(page)).toContainText('Changed by One');

    await page.evaluate(`window.setRunning(['Another'])`);
    disk.agentWrites(`${AGENT}// more\n`);
    await expect(bar(page)).toContainText('Changed on disk');
  },
);

reviewTest(
  'keys walk the changes, are in which-key, and act on the one under the cursor',
  async ({ page, disk }) => {
    disk.agentWrites(AGENT);
    await expect(bar(page)).toContainText('2 changes');

    await page.keyboard.type('gg]r');
    await expect(status(page)).toContainText('Change 1 of 2');
    await page.keyboard.type(']r');
    await expect(status(page)).toContainText('Change 2 of 2');
    await page.keyboard.type('[r');
    await expect(status(page)).toContainText('Change 1 of 2');

    await page.keyboard.press(']');
    await expect(page.locator('.which-key')).toContainText('Next change to review');
    await page.keyboard.press('Escape');

    await typeSequence(page, ' aa');
    await expect(bar(page)).toContainText('1 change');
    await expect(page.locator('.file-review-old')).toHaveCount(1);

    await page.keyboard.type(']r');
    await typeSequence(page, ' ar');
    await expect(bar(page)).toHaveCount(0);
    expect(disk.text()).toBe(ONLY_SECOND);
  },
);

reviewTest(
  'there’s one stream for a directory, however many files are looked at',
  async ({ page, disk }) => {
    await page.evaluate(`window.showFile('${OTHER}')`);
    await expect.poll(() => doc(page)).toBe('other\n');
    await page.evaluate(`window.showFile('${PATH}')`);
    await expect.poll(() => doc(page)).toMatch(/^const first/);
    await page.evaluate(`window.showFile('${OTHER}')`);
    await expect.poll(() => doc(page)).toBe('other\n');
    await backendCaughtUp(page);
    expect(disk.counts.streams).toBe(1);
  },
);
