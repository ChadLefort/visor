import type { Page } from '@playwright/test';

import { expect, line, opening, test, WORDS } from './file-editor-page.fixture';

const mapped = (page: Page, ...vimMappings: object[]) =>
  page.evaluate(`window.setKeybindings(${JSON.stringify({ vimMappings })})`);

test('a mapping works at once in the open editor, and goes when removed', async ({
  page,
  openEditor,
}) => {
  await openEditor({ search: opening(WORDS) });
  await mapped(
    page,
    { mode: 'normal', from: 'Y', to: 'y$' },
    { mode: 'insert', from: 'kj', to: '<Esc>' },
  );
  await page.keyboard.type('wYP');
  await expect(line(page, 0)).toHaveText('one two threetwo three');
  await page.keyboard.type('u');
  await page.keyboard.type('Ihikj');
  await page.keyboard.type('x');
  await expect(line(page, 0)).toHaveText('hone two three');

  await mapped(page);
  await page.keyboard.type('Ihikj');
  await expect(line(page, 0)).toHaveText('hikjhone two three');
});

test('a mapping can reach surround and ex commands', async ({ page, openEditor }) => {
  await openEditor({ search: opening(WORDS) });
  await mapped(page, { mode: 'normal', from: 'Q', to: 'ysiw)' });
  await page.keyboard.type('Q');
  await expect(line(page, 0)).toHaveText('(one) two three');
});

test('one that can’t parse is left out, and the rest still work', async ({ page, openEditor }) => {
  await openEditor({ search: opening(WORDS) });
  await mapped(
    page,
    { mode: 'normal', from: 'Q', to: '<Nope>' },
    { mode: 'normal', from: 'Z', to: 'x' },
  );
  await page.keyboard.type('Q');
  await page.keyboard.type('Z');
  await expect(line(page, 0)).toHaveText('ne two three');
});
