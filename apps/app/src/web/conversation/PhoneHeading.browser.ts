import type { Page } from '@playwright/test';
import { expect, type OpenFixture, scrollEnd, test } from '@visor/testing/browser.fixture';

// Stays in a browser: a phone's conversation heading moves with real scrolling and layout.
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  colorScheme: 'dark',
});

const FIXTURE = new URL('./composer/PhoneComposer.fixture.tsx', import.meta.url);

const panel = (page: Page) => page.locator('.conversation-panel');
const heading = (page: Page) => page.locator('.conversation-panel > .panel-heading');
const timeline = (page: Page) => page.getByRole('region', { name: 'Conversation messages' });
const title = (page: Page) => page.getByRole('button', { name: 'Plan the release' });

const open = async (page: Page, openFixture: OpenFixture) => {
  await openFixture(FIXTURE, { search: '?long' });
  await expect(timeline(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
};

// Scrolls the transcript as a finger or a wheel does, and waits for it to stop.
const wheel = async (page: Page, by: number) => {
  const ended = scrollEnd(timeline(page));

  await timeline(page).hover();
  await page.mouse.wheel(0, by);
  await ended;
};

// The bar's bottom edge, against the top of the panel it sits in.
const shownBy = async (page: Page) => {
  const [bar, box] = await Promise.all([heading(page).boundingBox(), panel(page).boundingBox()]);

  return Math.round((bar?.y ?? 0) + (bar?.height ?? 0) - (box?.y ?? 0));
};

test('a slim bar names the chat, with what else has news, and opens the navigation sheet', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  expect(Math.round((await heading(page).boundingBox())?.height ?? 0)).toBe(52);
  await expect(title(page)).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(heading(page).locator('.run-title-meta')).toContainText('2 unseen');

  // The whole title takes the tap, its second line too.
  const block = heading(page).locator('.run-title[data-switch]');

  for (const target of [block, page.getByRole('button', { name: 'Open navigation' })])
    expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44);

  const box = await block.boundingBox();

  await block.tap({ position: { x: 40, y: (box?.height ?? 0) - 6 } });

  const sheet = page.getByRole('dialog', { name: 'Navigation' });

  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('Draft the release notes')).toBeVisible();
});

test('the bar slides away as the transcript scrolls down, and back on the way up and at the top', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await expect.poll(() => shownBy(page)).toBe(52);

  // What the app scrolls itself, like following a reply, leaves it be.
  await timeline(page).evaluate((view) => {
    view.scrollTop -= 400;
  });
  await timeline(page).evaluate((view) => {
    view.scrollTop += 200;
  });
  await expect(panel(page)).not.toHaveAttribute('data-heading-hidden');

  await wheel(page, -800);
  await expect(panel(page)).not.toHaveAttribute('data-heading-hidden');

  const before = await timeline(page).boundingBox();

  await wheel(page, 300);
  await expect(panel(page)).toHaveAttribute('data-heading-hidden');
  await expect.poll(() => shownBy(page)).toBeLessThanOrEqual(0);
  // The transcript keeps its size, so hiding the bar moves nothing in it.
  expect(await timeline(page).boundingBox()).toEqual(before);

  // Focus in it, from the keyboard or Vim, brings it back while it's there.
  await title(page).focus();
  await expect.poll(() => shownBy(page)).toBe(52);
  await timeline(page).focus();
  await expect.poll(() => shownBy(page)).toBeLessThanOrEqual(0);

  await wheel(page, -200);
  await expect(panel(page)).not.toHaveAttribute('data-heading-hidden');
  await expect.poll(() => shownBy(page)).toBe(52);

  await wheel(page, 300);
  await expect(panel(page)).toHaveAttribute('data-heading-hidden');
  await wheel(page, -100_000);
  await expect(panel(page)).not.toHaveAttribute('data-heading-hidden');

  // At the top the first message sits under the bar, not behind it.
  const [first, bar] = await Promise.all([
    page.getByText('Question 1?', { exact: true }).boundingBox(),
    heading(page).boundingBox(),
  ]);

  expect(first?.y).toBeGreaterThanOrEqual((bar?.y ?? 0) + (bar?.height ?? 0));
});

// Another instance's app frames this one and hands it its insets, as it does after a switch: the
// status bar's inset and the strip iOS blurs under it. The bar sits right under them, and the strip
// is the bar's colour, as the framing app colours the status bar.
test('framed by another instance, the bar sits right under the inset it hands over', async ({
  page,
  openFixture,
}) => {
  await openFixture(FIXTURE, { search: '?long&framed' });

  const src = page.url();

  await page.setContent(
    `<style>body{margin:0}iframe{border:0;width:390px;height:844px;display:block}</style>
<iframe src="${src}"></iframe>
<script>
addEventListener('message', (event) => {
  if (event.data?.type === 'visor:ask-frame-insets')
    event.source.postMessage(
      { type: 'visor:frame-insets', insets: { top: 83, right: 0, bottom: 34, left: 0 } },
      '*',
    );
});
</script>`,
  );

  const framed = page.frameLocator('iframe');
  const bar = framed.locator('.conversation-panel > .panel-heading');

  await expect(framed.getByRole('region', { name: 'Conversation messages' })).toBeVisible();
  await expect.poll(async () => Math.round((await bar.boundingBox())?.y ?? 0)).toBe(83);

  const [strip, top] = await Promise.all([
    framed.locator('html').evaluate((root) => getComputedStyle(root).backgroundColor),
    bar.evaluate((heading) => getComputedStyle(heading).backgroundColor),
  ]);

  expect(strip).toBe(top);
});
