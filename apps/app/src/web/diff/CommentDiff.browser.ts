import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

const PATCH = [
  'diff --git a/src/app.ts b/src/app.ts',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,3 +1,3 @@',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  ' const c = 4;',
  '',
].join('\n');

type Card = { label: string | null; text?: string; status?: string | null; resolved: boolean };

const diffBackend = async (page: Page) => {
  const asks: string[] = [];

  await fakeBackend(page, async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/tickets/DEMO-1/messages') {
      const { content } = (await request.json()) as { content: string };

      asks.push(content);

      return Response.json({ ok: true });
    }

    return pathname === '/api/tickets/DEMO-1/diff'
      ? Response.json({
          scope: 'working',
          available: true,
          patch: PATCH,
          branch: 'demo',
          base: 'abc',
          capturedAt: '2026-01-01T00:00:00.000Z',
          untracked: [],
        })
      : undefined;
  });

  return asks;
};

test('a diff shows sent and agent comments on its lines, with what’s resolved', async ({
  page,
  openFixture,
}) => {
  await diffBackend(page);
  await openFixture(new URL('./CommentDiff.fixture.tsx', import.meta.url));

  const comments = page.locator('.review-comment');

  await expect(comments).toHaveCount(3);

  const cards: Card[] = await comments.evaluateAll((elements) =>
    elements.map((card) => ({
      label: card.getAttribute('aria-label'),
      text: card.querySelector('.review-comment-text')?.textContent.trim(),
      status: card.querySelector('.review-comment-status')?.textContent,
      resolved: card.classList.contains('review-comment-resolved'),
    })),
  );

  expect(cards.find(({ text }) => text === 'Note on sent')).toMatchObject({
    status: 'Resolved: changed it',
    resolved: true,
  });
  expect(cards.find(({ text }) => text === 'On a line it shows')?.label).toBe(
    'Visor’s comment on src/app.ts:2',
  );
  expect(cards.find(({ text }) => text === 'Note on old-here')).toMatchObject({
    status: 'Sent to Fix the thing',
    resolved: false,
  });
  expect(cards.map(({ text }) => text)).not.toContain('Past the change');
  expect(cards.map(({ text }) => text)).not.toContain('Note on old-elsewhere');
});

test('in the Mac app a diff’s comment is written under its line, sent or kept for the review', async ({
  page,
  openFixture,
}) => {
  const asks = await diffBackend(page);

  await openFixture(new URL('./CommentDiff.fixture.tsx', import.meta.url), { search: '?mac' });

  const cards = page.locator('.review-comment');
  const box = page.locator('.review-comment-editor');

  const comment = async (text: string) => {
    await page.locator('[data-line="1"]').first().hover();
    await page.locator('[data-gutter-utility-slot] button, [data-utility-button]').first().click();
    await expect(box.locator('.cm-content')).toBeFocused();
    await page.keyboard.type(text);
  };

  await expect(cards).toHaveCount(3);
  await comment('Name it better');
  await expect(box.locator('.review-comment-actions button')).toHaveText([
    /Fix the thing/,
    'Cancel',
    'Add to review',
    'Send',
  ]);
  await box.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(cards.filter({ hasText: 'Name it better' })).toContainText('Sent to Fix the thing');
  await expect(box).toHaveCount(0);
  expect(asks).toHaveLength(1);

  await comment('Later');
  await box.getByRole('button', { name: 'Add to review' }).click();
  await expect(cards.filter({ hasText: 'Later' }).getByRole('button')).toHaveText([
    'Edit',
    'Delete',
  ]);
  expect(asks).toHaveLength(1);
});
