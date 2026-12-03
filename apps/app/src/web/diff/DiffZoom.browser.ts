// It measures computed sizes on a phone viewport and pinch-zooms with touch.
import type { Page } from '@playwright/test';
import { moveTouches } from '@visor/testing/browser/browser-touch.fixture';
import { expect, test } from '@visor/testing/browser/browser.fixture';

type Measurements = {
  textSizeAdjust?: string;
  fontSize?: string;
  rowHeight?: number;
  lineHeight: number;
  lastText?: string;
  highlighted: boolean;
  lastBottom?: number;
  previewBottom: number;
  scale: number;
};

const measure = (page: Page): Promise<Measurements> =>
  page.evaluate(`(() => {
  const preview = document.querySelector('.diff-preview');
  const lines = [...preview.querySelectorAll('diffs-container')].flatMap(
    host => [...host.shadowRoot.querySelectorAll('[data-line]')],
  );
  const last = lines.at(-1);
  const token = last?.querySelector('span');
  return {
    textSizeAdjust: token && getComputedStyle(token).webkitTextSizeAdjust,
    fontSize: token && getComputedStyle(token).fontSize,
    rowHeight: last?.getBoundingClientRect().height,
    lineHeight: parseFloat(getComputedStyle(preview).getPropertyValue('--diffs-line-height')),
    lastText: last?.textContent,
    highlighted: Boolean(token?.style.color),
    lastBottom: last?.getBoundingClientRect().bottom,
    previewBottom: preview.getBoundingClientRect().bottom,
    scale: visualViewport.scale,
  };
})()`);

// The measurement that satisfied `done`, rather than a later one Pierre may have redrawn since.
const measuredWhen = async (page: Page, done: (measured: Measurements) => boolean) => {
  const last: { measured?: Measurements } = {};

  await expect
    .poll(async () => {
      last.measured = await measure(page);

      return done(last.measured);
    })
    .toBe(true);

  if (!last.measured) throw new Error('Nothing was measured');

  return last.measured;
};

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test('mobile diff rows keep their measured size at the bottom without blocking pinch zoom', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./DiffZoom.fixture.tsx', import.meta.url));
  await expect(page.locator('.diff-preview')).toBeAttached();

  const initial = await measuredWhen(page, ({ fontSize }) => Boolean(fontSize));

  await page.locator('.diff-preview').evaluate((preview) => {
    preview.scrollTop = preview.scrollHeight;
  });

  // Pierre draws the line plain first and swaps in the highlighted tokens from its worker.
  const bottom = await measuredWhen(page, ({ lastText, highlighted }) =>
    Boolean(lastText?.includes('currentValue299') && highlighted),
  );

  // iOS 27 inflated tokens to 21px and rows to 34px here at 1x page scale.
  expect(bottom.textSizeAdjust).toBe('100%');
  expect(bottom.fontSize).toBe(initial.fontSize);
  expect(bottom.rowHeight).toBe(bottom.lineHeight);
  expect(bottom.lastBottom).toBeLessThanOrEqual(bottom.previewBottom);
  expect(bottom.scale).toBe(1);

  await moveTouches(page, [
    { from: { x: 100, y: 250 }, to: { x: 50, y: 250 } },
    { from: { x: 200, y: 250 }, to: { x: 250, y: 250 } },
  ]);
  await expect.poll(async () => (await measure(page)).scale).toBeGreaterThan(1.4);
  await moveTouches(page, [
    { from: { x: 50, y: 250 }, to: { x: 110, y: 250 } },
    { from: { x: 250, y: 250 }, to: { x: 190, y: 250 } },
  ]);

  const restored = await measuredWhen(page, ({ scale }) => scale === 1);

  expect(restored.fontSize).toBe(initial.fontSize);
  expect(restored.rowHeight).toBe(restored.lineHeight);
  expect(restored.lastBottom).toBeLessThanOrEqual(restored.previewBottom);
});
