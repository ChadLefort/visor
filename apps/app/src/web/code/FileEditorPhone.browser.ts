// In a real browser: inside the iPhone app, the web's comments are off and the app's sheets do it.
import type { Page } from '@playwright/test';

import { cards, commentBox, expect, keys, lineNumber, test } from './code-editor-page.fixture';

const AGENT_COMMENT = {
  id: 'c-1',
  path: 'src/app.ts',
  line: 1,
  endLine: 2,
  text: 'This looks off.',
  at: '2026-01-01T00:00:00.000Z',
};

const toPhone = (page: Page) =>
  page.evaluate(() => (window as unknown as { toPhone: unknown[] }).toPhone);

test('hosted, a thread is a marker the app opens, and commenting asks the app', async ({
  page,
  openCode,
}) => {
  await openCode({ search: '?phone' });
  await page.evaluate(`window.withComments(${JSON.stringify({ agentComments: [AGENT_COMMENT] })})`);

  const marker = page.locator('.cm-thread-marker');

  await expect(marker).toHaveCount(1);
  await expect(cards(page)).toHaveCount(0);
  await expect(page.locator('.file-editor-comment')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Comment on this file' })).toHaveCount(0);
  await expect
    .poll(() => toPhone(page))
    .toContainEqual(expect.objectContaining({ type: 'comments', path: 'src/app.ts' }));

  await marker.click();
  await expect.poll(() => toPhone(page)).toContainEqual({ type: 'open', ids: ['c-1'] });

  // Vim's gC, a line number and the right-click menu open nothing of the web's own.
  await page.locator('.cm-line').first().click();
  await keys(page, 'gCj');
  await lineNumber(page, '3').click();
  await expect(commentBox(page)).toHaveCount(0);
  await expect(page.locator('.cm-comment-drag')).toHaveCount(0);
  await expect
    .poll(() => toPhone(page))
    .toContainEqual(
      expect.objectContaining({
        type: 'compose',
        draft: expect.objectContaining({ first: 1, last: 2 }),
      }),
    );

  await page.locator('.cm-content').click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: /Explain/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /Comment on/ })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Add to next message' })).toHaveCount(0);
});
