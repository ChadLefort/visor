// Pierre's diff renders its files with a worker and a shadow root.
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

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

test('a diff shows sent and agent comments on its lines, with what’s resolved', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, (request) =>
    new URL(request.url).pathname === '/api/tickets/DEMO-1/diff'
      ? Response.json({
          scope: 'working',
          available: true,
          patch: PATCH,
          branch: 'demo',
          base: 'abc',
          capturedAt: '2026-01-01T00:00:00.000Z',
          untracked: [],
        })
      : undefined,
  );
  await openFixture(new URL('./CommentDiff.fixture.tsx', import.meta.url));

  const comments = page.locator('.review-comment');

  await expect(comments).toHaveCount(3);

  // Pierre draws its files in a shadow root, with annotations slotted back into the light DOM.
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
