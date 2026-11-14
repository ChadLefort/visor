// In a real browser: the Code view's editor keeps its agent keys and the leader alongside Vim's.
import type { Page } from '@playwright/test';
import { line } from '@visor/editor/testing/file-editor/file-editor-page.fixture.ts';

import { expect, keys, test } from './code-editor-page.fixture';

const WORDS = `?${new URLSearchParams({ text: 'one two three\nfour five six\n' })}`;

const mapped = (page: Page, ...vimMappings: object[]) =>
  page.evaluate(`window.setKeybindings(${JSON.stringify({ vimMappings })})`);

test('gC and gs still go to the agent, not to the file', async ({ page, openCode }) => {
  await openCode();
  // A language loads after the file opens, and with it what its comments look like.
  await expect(page.locator('.cm-content').first()).toHaveAttribute('data-language', /./);
  await keys(page, 'gCC');
  await expect(page.locator('.file-editor-comment .cm-content')).toBeAttached();
  await expect(line(page, 0)).toHaveText('const first = 1;');
});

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
