import type { ContextBurden } from '@visor/shared/context-burden';
import { animationsDone, expect, fakeBackend, test } from '@visor/testing/browser.fixture';

const FIXTURE = new URL('./ContextBurden.fixture.tsx', import.meta.url);

// A Mac's overlay scrollbar takes no room and draws over what's under it, up to about this wide.
const OVERLAY_SCROLLBAR = 15;

// Enough instruction parts that every one of them scrolls, each with a three-digit count.
const items = Array.from({ length: 30 }, (_, index) => ({
  label: `Section ${index + 1}`,
  tokens: 999 - index * 20,
}));

const burden: ContextBurden = {
  tokens: 36_000,
  parts: [
    { label: 'Instructions', tokens: 9300, items },
    { label: 'Tools', tokens: 7800, items: [{ label: 'read', tokens: 7800 }] },
    { label: 'Conversation', tokens: 18_900, items: [{ label: 'Messages', tokens: 18_900 }] },
  ],
};

test('every count stays clear of the list’s scrollbar, and the last part shows at the end', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, (request) =>
    new URL(request.url).pathname === '/api/tickets/chat-1/context-burden'
      ? Response.json(burden)
      : undefined,
  );
  await openFixture(FIXTURE);
  await page.getByRole('button', { name: 'Context: 8% used' }).click();
  await page.getByRole('button', { name: /Instructions/u }).click();
  await page.getByRole('button', { name: /22 more/u }).click();

  const list = page.locator('.burden-items[data-all]');
  const showFewer = page.getByRole('button', { name: 'Show fewer' });

  await expect(showFewer).toBeVisible();
  await animationsDone(page.locator('.status-popover'));
  await page.evaluate(() => document.fonts.ready);

  const layout = await list.evaluate((scroller, overlay) => {
    const box = scroller.getBoundingClientRect();

    // A classic scrollbar's own width, or an overlay one's where it takes no room.
    const scrollbar = Math.max(overlay, box.width - 2 * scroller.clientLeft - scroller.clientWidth);

    const counts = [...scroller.querySelectorAll('.burden-tokens')].map(
      (count) => count.getBoundingClientRect().right,
    );

    const sections = [...document.querySelectorAll('.burden-toggle .burden-tokens')].map(
      (count) => count.getBoundingClientRect().right,
    );

    return {
      scrolls: scroller.scrollHeight > scroller.clientHeight,
      clear: box.right - scrollbar,
      content: box.left + scroller.clientLeft + scroller.clientWidth,
      counts,
      sections,
    };
  }, OVERLAY_SCROLLBAR);

  expect(layout.scrolls).toBe(true);
  expect(layout.counts).toHaveLength(items.length);

  for (const right of layout.counts) {
    expect(right).toBeLessThanOrEqual(layout.clear);
    expect(right).toBeLessThanOrEqual(layout.content);
    // Right-aligned with each other, and with the sections' sizes above and below.
    expect(right).toBeCloseTo(layout.counts[0] ?? 0, 0);
  }

  for (const right of layout.sections) expect(right).toBeCloseTo(layout.counts[0] ?? 0, 0);

  // At the end of the list, and of the popover, the last part sits whole above Show fewer.
  await list.evaluate((scroller) => {
    scroller.scrollTop = scroller.scrollHeight;
  });
  await page.locator('.status-popover').evaluate((popover) => {
    popover.scrollTop = popover.scrollHeight;
  });

  const end = await list.evaluate((scroller) => {
    const box = scroller.getBoundingClientRect();
    const popover = scroller.closest('.status-popover')?.getBoundingClientRect();
    const last = scroller.querySelector('li:last-child')?.getBoundingClientRect();
    const more = scroller.parentElement?.querySelector('.burden-more')?.getBoundingClientRect();

    return {
      top: Math.max(box.top + scroller.clientTop, popover?.top ?? 0),
      bottom: Math.min(box.top + scroller.clientTop + scroller.clientHeight, popover?.bottom ?? 0),
      last: { top: last?.top ?? Number.NaN, bottom: last?.bottom ?? Number.NaN },
      more: { top: more?.top ?? Number.NaN, bottom: more?.bottom ?? Number.NaN },
      popoverBottom: popover?.bottom ?? Number.NaN,
    };
  });

  expect(end.last.top).toBeGreaterThanOrEqual(end.top);
  expect(end.last.bottom).toBeLessThanOrEqual(end.bottom);
  expect(end.last.bottom).toBeLessThanOrEqual(end.more.top);
  expect(end.more.bottom).toBeLessThanOrEqual(end.popoverBottom);
  await expect(page.getByText(`Section ${items.length}`, { exact: true })).toBeInViewport();
});
