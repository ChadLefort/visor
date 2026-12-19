import type { Page } from '@playwright/test';
import { expect, test as base } from '@visor/testing/browser/browser.fixture';

const remoteInstance = () => {
  const pages: string[] = [];

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      pages.push(new URL(request.url).pathname);

      return new Response('Unavailable', {
        status: 503,
        headers: { 'Content-Type': 'text/html' },
      });
    },
  });

  return { pages, origin: server.url.origin, stop: () => server.stop(true) };
};

type Remote = ReturnType<typeof remoteInstance>;

const test = base.extend<{ remote: Remote }>({
  remote: async ({}, use) => {
    const remote = remoteInstance();

    await use(remote);
    await remote.stop();
  },
});

const open = (
  page: Page,
  openFixture: (entry: URL, options: { search: string }) => Promise<void>,
  remote: Remote,
  extra = '',
) =>
  openFixture(new URL('./InstanceRecovery.fixture.tsx', import.meta.url), {
    search: `?remote=${encodeURIComponent(remote.origin)}${extra}`,
  });

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true });

  test('mobile instance loading shows just the theme, no splash, and reveals recovery when the frame times out', async ({
    page,
    openFixture,
    remote,
  }) => {
    await page.clock.install();
    await open(page, openFixture, remote, '&loading=1');
    await expect(page.locator('.full-loading')).toBeAttached();
    await expect(page.locator('.startup-mark')).toHaveCount(0);
    await expect(page.locator('.full-loading')).toHaveAttribute(
      'aria-label',
      'Connecting to Remote Mac',
    );
    await expect(page.locator('h1')).toHaveCount(0);
    await expect(page.locator('.instance-recovery')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.clock.runFor(12_000);
    await expect(page.locator('.instance-recovery')).toBeAttached();
    await expect(page.locator('.startup-mark')).toHaveCount(0);
    await expect(page.locator('body')).toContainText('Return to home instance');
  });

  test('stacks full-width actions and aligns copy, other instances and retry cleanly', async ({
    page,
    openFixture,
    remote,
  }) => {
    await open(page, openFixture, remote, '&others=1');
    await expect(page.locator('.instance-recovery')).toBeVisible();
    await expect(page.getByText('Not reachable')).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    const heading = page.locator('.instance-recovery h1');
    const card = page.locator('.instance-recovery-card');
    const retry = page.getByRole('button', { name: 'Retry this instance', exact: true });
    const home = page.getByRole('button', { name: 'Return to home instance', exact: true });
    const peerName = page.locator('.instance-recovery-name');
    const check = page.getByRole('button', { name: 'Check instances again', exact: true });
    const paragraphs = page.locator('.instance-recovery-body p');

    const [
      headingBox,
      cardBox,
      retryBox,
      homeBox,
      peerBox,
      checkBox,
      firstParagraph,
      lastParagraph,
      lineRatio,
    ] = await Promise.all([
      heading.boundingBox(),
      card.boundingBox(),
      retry.boundingBox(),
      home.boundingBox(),
      peerName.boundingBox(),
      check.boundingBox(),
      paragraphs.first().boundingBox(),
      paragraphs.last().boundingBox(),
      heading.evaluate((element) => {
        const style = getComputedStyle(element);

        return Number.parseFloat(style.lineHeight) / Number.parseFloat(style.fontSize);
      }),
    ]);

    expect(lineRatio).toBeLessThanOrEqual(1.3);
    expect(
      (firstParagraph?.y ?? 0) - ((headingBox?.y ?? 0) + (headingBox?.height ?? 0)),
    ).toBeGreaterThanOrEqual(10);
    expect(
      (retryBox?.y ?? 0) - ((lastParagraph?.y ?? 0) + (lastParagraph?.height ?? 0)),
    ).toBeGreaterThanOrEqual(16);
    expect(Math.abs((retryBox?.width ?? 0) - (cardBox?.width ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs((homeBox?.width ?? 0) - (cardBox?.width ?? 0))).toBeLessThanOrEqual(1);
    expect(retryBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(homeBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(
      (homeBox?.y ?? 0) - ((retryBox?.y ?? 0) + (retryBox?.height ?? 0)),
    ).toBeGreaterThanOrEqual(8);
    expect(Math.abs((peerBox?.x ?? 0) - (headingBox?.x ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs((checkBox?.x ?? 0) - (headingBox?.x ?? 0))).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
});

test('an offline resumed frame offers retry of the same chat and an escape home', async ({
  page,
  openFixture,
  remote,
}) => {
  const button = (label: string) => page.getByRole('button', { name: label, exact: true });

  await open(page, openFixture, remote);
  await expect(page.locator('body')).toContainText('Remote Mac is not responding');
  await expect(page.locator('iframe')).toHaveJSProperty('src', `${remote.origin}/chat/remote-chat`);
  await expect.poll(() => remote.pages.includes('/chat/remote-chat')).toBe(true);

  const [retryBox, homeBox] = await Promise.all([
    button('Retry this instance').boundingBox(),
    button('Return to home instance').boundingBox(),
  ]);

  expect(Math.abs((retryBox?.y ?? 0) - (homeBox?.y ?? 0))).toBeLessThanOrEqual(1);
  expect(homeBox?.x ?? 0).toBeGreaterThan((retryBox?.x ?? 0) + (retryBox?.width ?? 0));

  const before = remote.pages.length;

  await button('Retry this instance').click();
  await expect.poll(() => remote.pages.length).toBeGreaterThan(before);
  expect(remote.pages.at(-1)).toBe('/chat/remote-chat');
  await expect(page.locator('.instance-recovery')).toBeAttached();
  await button('Return to home instance').click();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.locator('body')).toContainText('Home instance');
});
