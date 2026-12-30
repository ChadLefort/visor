import type { Page } from '@playwright/test';
import { line } from '@visor/editor/testing/file-editor/file-editor-page.fixture.ts';

import { expect, keys, test } from './code-editor-page.fixture';

const WORDS = `?${new URLSearchParams({ text: 'one two three\nfour five six\n' })}`;

const mapped = (page: Page, ...vimMappings: object[]) =>
  page.evaluate(`window.setKeybindings(${JSON.stringify({ vimMappings })})`);

test('one that starts with Space goes to Vim, and leader keys go on working', async ({
  page,
  openCode,
}) => {
  await openCode({ search: WORDS });
  await mapped(page, { mode: 'normal', from: '<Space>q', to: 'x' });
  await keys(page, ' q');
  await expect(line(page, 0)).toHaveText('ne two three');

  await mapped(page);
  await keys(page, ' q');
  await page.keyboard.press('Escape');
  await expect(line(page, 0)).toHaveText('ne two three');
});
