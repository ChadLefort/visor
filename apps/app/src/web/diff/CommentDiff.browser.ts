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

const LONG_PATCH = [
  PATCH,
  ...Array.from({ length: 40 }, (_, index) => PATCH.replaceAll('app.ts', `b${index}.ts`)),
].join('');

const diffBackend = async (
  page: Page,
  patch = PATCH,
  answered: Promise<Response | void> = Promise.resolve(),
) => {
  const asks: string[] = [];

  await fakeBackend(page, async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/tickets/DEMO-1/messages') {
      const { content } = (await request.json()) as { content: string };

      asks.push(content);

      return (await answered) ?? Response.json({ ok: true });
    }

    return pathname === '/api/tickets/DEMO-1/diff'
      ? Response.json({
          scope: 'working',
          available: true,
          patch,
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

// oxlint-disable-next-line visor/comments -- Pierre redraws lines when its worker answers and drops the hover button
const openBox = (page: Page, line: number) =>
  expect(async () => {
    await page.mouse.move(0, 0);
    // oxlint-disable-next-line visor/comments -- CodeView ignores the pointer while it scrolls, and Playwright scrolls again after a click that was ignored
    await expect(page.locator('.diff-preview [style*="pointer-events: none"]')).toHaveCount(0);
    await page.locator(`[data-line="${line}"]`).first().hover();
    await page
      .locator('[data-gutter-utility-slot] button, [data-utility-button]')
      .filter({ visible: true })
      .first()
      .click({ timeout: 500 });
  }).toPass();

const scrollDiff = (page: Page, top: number) =>
  page.locator('.diff-preview').evaluate((element, to) => element.scrollTo(0, to), top);

test('in the Mac app a diff’s comment is written under its line, sent or kept for the review', async ({
  page,
  openFixture,
}) => {
  const asks = await diffBackend(page);

  await openFixture(new URL('./CommentDiff.fixture.tsx', import.meta.url), { search: '?mac' });

  const cards = page.locator('.review-comment');
  const box = page.locator('.review-comment-editor');

  const comment = async (text: string) => {
    await openBox(page, 1);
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

const compare = (page: Page, scope: string) =>
  page.evaluate(
    (next) =>
      (window as unknown as { visorPhone: { scope: (id: string) => void } }).visorPhone.scope(next),
    scope,
  );

test('in the Mac app a diff’s half-written comment survives scrolling away and moves to another line', async ({
  page,
  openFixture,
}) => {
  await diffBackend(page, LONG_PATCH);
  await openFixture(new URL('./CommentDiff.fixture.tsx', import.meta.url), { search: '?mac' });

  const box = page.locator('.review-comment-editor');

  await expect(page.locator('.review-comment')).toHaveCount(3);
  await openBox(page, 1);
  await expect(box.locator('.cm-content')).toBeFocused();
  await page.keyboard.type('Half a thought');

  await scrollDiff(page, 5000);
  await expect(box).toHaveCount(0);
  await scrollDiff(page, 0);
  await expect(box.locator('.cm-content')).toHaveText('Half a thought');
  await expect(box.locator('.cm-content')).toBeFocused();
  await page.keyboard.type(', finished');

  await compare(page, 'branch');
  await expect(page.locator('.review-comment').filter({ hasText: 'old-elsewhere' })).toBeVisible();
  await expect(box).toHaveCount(0);
  await compare(page, 'working');
  await expect(box.locator('.cm-content')).toHaveText('Half a thought, finished');

  await page.locator('[data-column-number="3"]').first().click();
  await expect(box.locator('label').first()).toHaveText('Comment on new line 3');
  await expect(box.locator('.cm-content')).toHaveText('Half a thought, finished');
});

test('in the Mac app a diff’s comment being sent stays locked on its line until it has gone', async ({
  page,
  openFixture,
}) => {
  const answer = Promise.withResolvers<void>();
  const asks = await diffBackend(page, LONG_PATCH, answer.promise);

  await openFixture(new URL('./CommentDiff.fixture.tsx', import.meta.url), { search: '?mac' });

  const box = page.locator('.review-comment-editor');
  const send = box.getByRole('button', { name: 'Send', exact: true });

  await expect(page.locator('.review-comment')).toHaveCount(3);
  await openBox(page, 1);
  await expect(box.locator('.cm-content')).toBeFocused();
  await page.keyboard.type('Just once');
  await send.click();
  await expect.poll(() => asks.length).toBe(1);

  await page.locator('[data-column-number="3"]').first().click();
  await scrollDiff(page, 5000);
  await expect(box).toHaveCount(0);
  await scrollDiff(page, 0);
  await expect(box.locator('label').first()).toHaveText('Comment on new line 1');
  await expect(send).toBeDisabled();

  answer.resolve();
  await expect(box).toHaveCount(0);
  await expect(page.locator('.review-comment')).toHaveCount(4);
  expect(asks).toHaveLength(1);
});

test('in the Mac app a diff’s comment that failed while scrolled away says so on the way back', async ({
  page,
  openFixture,
}) => {
  const answer = Promise.withResolvers<Response>();
  const asks = await diffBackend(page, LONG_PATCH, answer.promise);

  await openFixture(new URL('./CommentDiff.fixture.tsx', import.meta.url), { search: '?mac' });

  const box = page.locator('.review-comment-editor');

  await expect(page.locator('.review-comment')).toHaveCount(3);
  await openBox(page, 1);
  await expect(box.locator('.cm-content')).toBeFocused();
  await page.keyboard.type('Keep me');
  await box.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => asks.length).toBe(1);
  await scrollDiff(page, 5000);
  await expect(box).toHaveCount(0);

  const failed = page.waitForResponse('**/api/tickets/DEMO-1/messages');

  answer.resolve(Response.json({ error: 'The agent is away' }, { status: 500 }));
  await failed;
  await scrollDiff(page, 0);
  await expect(box.getByRole('alert')).toHaveText('The agent is away');
  await expect(box.locator('.cm-content')).toHaveText('Keep me');

  await page.locator('[data-column-number="3"]').first().click();
  await expect(box.locator('label').first()).toHaveText('Comment on new line 3');
  await expect(box.getByRole('alert')).toHaveCount(0);
});
