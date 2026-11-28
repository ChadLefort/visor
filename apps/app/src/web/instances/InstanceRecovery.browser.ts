import type { Page } from '@playwright/test';
import { expect, test as base } from '@visor/testing/browser.fixture';

// The remote instance, which never answers but a 503, and the pages its frame asked it for.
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
    remote.stop();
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
    // A switch to another instance, so no the mascot while it loads.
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

  const before = remote.pages.length;

  await button('Retry this instance').click();
  await expect.poll(() => remote.pages.length).toBeGreaterThan(before);
  expect(remote.pages.at(-1)).toBe('/chat/remote-chat');
  await expect(page.locator('.instance-recovery')).toBeAttached();
  await button('Return to home instance').click();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.locator('body')).toContainText('Home instance');
});
