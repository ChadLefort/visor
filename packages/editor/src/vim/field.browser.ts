import type { Page } from '@playwright/test';
import { expect, test, typeSequence } from '@visor/testing/browser/browser.fixture';

const fieldVim = (page: Page, call: string, name: string) =>
  page.evaluate(`window.fieldVim.${call}(${JSON.stringify(name)})`);

const openFields = async (
  page: Page,
  openFixture: (entry: URL, options: { styles: boolean }) => Promise<void>,
) => {
  await page.clock.install();
  await openFixture(new URL('./field.fixture.ts', import.meta.url), { styles: false });
  await expect(page.locator('body[data-ready="true"]')).toBeAttached();
  // The page's clock stands still from here. Vim gives up on a half-typed jj after 200 ms of it,
  // which a busy machine can put between two presses; keys still go in, and nothing here waits
  // on a timer.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
};

test('s jumps to a label in a Vim box too', async ({ page, openFixture }) => {
  await openFields(page, openFixture);

  await fieldVim(page, 'focus', 'first');
  await page.keyboard.press('Escape');
  await page.keyboard.type('0stw');
  await expect(page.locator('.cm-flash-label')).toHaveText(['a']);
  await page.keyboard.type('ax');
  expect(await fieldVim(page, 'text', 'first')).toBe('one wo');
});

test('dot repeats what was typed in its own box, not in another', async ({ page, openFixture }) => {
  await openFields(page, openFixture);

  await fieldVim(page, 'focus', 'first');
  await page.keyboard.press('Escape');
  await page.keyboard.type('cwONE');
  await page.keyboard.press('Escape');
  expect(await fieldVim(page, 'text', 'first')).toBe('ONE two');

  await fieldVim(page, 'focus', 'second');
  await page.keyboard.type('xyz');
  await page.keyboard.press('Escape');
  expect(await fieldVim(page, 'text', 'second')).toBe('xyzone two');

  await fieldVim(page, 'focus', 'first');
  await page.keyboard.type('w.');
  expect(await fieldVim(page, 'text', 'first')).toBe('ONE ONE');

  await fieldVim(page, 'focus', 'second');
  await page.keyboard.type('$.');
  expect(await fieldVim(page, 'text', 'second')).toBe('xyzone twxyzo');
});

test('every kind of key out of insert mode that Settings takes leaves it', async ({
  page,
  openFixture,
}) => {
  await openFields(page, openFixture);

  const leaves: [string, () => Promise<void>][] = [
    ['j j', () => typeSequence(page, 'jj')],
    ['F2', () => page.keyboard.press('F2')],
    ['Shift+ArrowUp', () => page.keyboard.press('Shift+ArrowUp')],
    // macOS's Option types “ for [, which Vim alone would name by the key's last letter.
    ['Alt+[', () => typeSequence(page, ['Alt+['])],
    ['Ctrl+Shift+k', () => page.keyboard.press('Control+Shift+K')],
    ['q Ctrl+k', () => typeSequence(page, ['q', 'Ctrl+k'])],
  ];

  await fieldVim(page, 'focus', 'first');

  for (const [sequence, leave] of leaves) {
    await fieldVim(page, 'insert', 'first');
    await expect.poll(() => fieldVim(page, 'inserting', 'first')).toBe(true);
    await leave();
    expect({ sequence, inserting: await fieldVim(page, 'inserting', 'first') }).toEqual({
      sequence,
      inserting: false,
    });
    expect(await fieldVim(page, 'text', 'first')).toBe('one two');
  }
});
