import { join, normalize } from 'node:path';

import type { Page } from '@playwright/test';
import { LATEST_RELEASE_API, SITE_ORIGIN } from '@visor/shared/site';
import { appBuild } from '@visor/testing/browser/browser-builds.fixture';
import { expect, test as base } from '@visor/testing/browser/browser.fixture';

import { LATEST_RELEASE } from './links';

// oxlint-disable-next-line visor/comments -- the real Astro build, so islands hydrate as they ship; the site setup project in playwright.config.ts builds it first
const test = base.extend<
  { openSite: (released?: readonly string[]) => Promise<string[]> },
  { site: string }
>({
  site: [
    async ({}, use) => {
      const dist = appBuild('site');

      const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: async (request) => {
          const path = normalize(new URL(request.url).pathname);
          const file = Bun.file(join(dist, path.endsWith('/') ? `${path}index.html` : path));

          // An address with no page gets 404.html, as Cloudflare answers it.
          return (await file.exists())
            ? new Response(file)
            : new Response(Bun.file(join(dist, '404.html')), { status: 404 });
        },
      });

      await use(server.url.href);
      await server.stop(true);
    },
    { scope: 'worker' },
  ],
  openSite: async ({ page, site }, use) => {
    await use(async (released = []) => {
      const errors: string[] = [];

      const assets = released.map((name) => ({
        name,
        browser_download_url: `https://example.test/${name}`,
      }));

      await page.route(LATEST_RELEASE_API, (route) => route.fulfill({ json: { assets } }));

      page.on('pageerror', (error) => errors.push(error.message));
      // React reports a hydration mismatch as a console error rather than a thrown one.
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.goto(site);

      return errors;
    });
  },
});

test.use({ viewport: { width: 1440, height: 900 } });

const hydrated = (page: Page, selector: string) =>
  expect
    .poll(() =>
      page.evaluate(
        (target) => !document.querySelector(target)?.closest('astro-island[ssr]'),
        selector,
      ),
    )
    .toBe(true);

const centre = async (page: Page, id: string) => {
  await page.evaluate((scene) => {
    const element = document.getElementById(scene);

    if (element) scrollTo(0, element.offsetTop + element.offsetHeight / 2 - innerHeight / 2);
  }, id);
  await hydrated(page, `#${id}`);
  await page.clock.runFor(1200);
};

const workflowFrame = (page: Page) =>
  page.locator('#workflows .pipeline').evaluate((e) => e.outerHTML);

const needsFrame = (page: Page) => page.locator('#needs').evaluate((e) => e.outerHTML);

test('loads without script errors and hydrates the hero at once', async ({ page, openSite }) => {
  const errors = await openSite();

  await hydrated(page, '.opening');
  await expect(page.locator('.wordmark')).toHaveText('VISOR');
  expect(errors).toEqual([]);
});

test('the one download button follows the tab and the package picked', async ({
  page,
  openSite,
}) => {
  await openSite([
    'visor-desktop_9.9.9_amd64.deb',
    'visor-desktop-9.9.9-1.x86_64.rpm',
    'Visor-Terminal-9.9.9-linux-arm64.tar.gz',
  ]);
  await hydrated(page, '.opening');

  const button = page.locator('.opening-links .button');

  const offers = async (label: string, file: string) => {
    await expect(button).toHaveText(label);
    await expect(button).toHaveAttribute('href', `https://example.test/${file}`);
  };

  await page.getByRole('tab', { name: 'linux' }).click();
  await page.getByText('ubuntu or debian', { exact: true }).click();
  await offers('Download for Ubuntu or Debian', 'visor-desktop_9.9.9_amd64.deb');
  await page.getByText('fedora', { exact: true }).click();
  await offers('Download for Fedora', 'visor-desktop-9.9.9-1.x86_64.rpm');

  await page.getByRole('tab', { name: 'terminal' }).click();
  await page.getByText('linux arm64', { exact: true }).click();
  await offers('Download Terminal for Linux arm64', 'Visor-Terminal-9.9.9-linux-arm64.tar.gz');

  await page.getByRole('tab', { name: 'agent' }).click();
  await expect(button).toHaveCount(0);

  await page.getByRole('tab', { name: 'linux' }).click();
  await offers('Download for Fedora', 'visor-desktop-9.9.9-1.x86_64.rpm');
});

test.describe('on Fedora', () => {
  test.use({
    userAgent: 'Mozilla/5.0 (X11; Fedora; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0',
  });

  test('starts on the Linux tab with its own package', async ({ page, openSite }) => {
    await openSite(['visor-desktop-9.9.9-1.x86_64.rpm']);
    await hydrated(page, '.opening');

    await expect(page.getByRole('tab', { name: 'linux' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('radio', { name: 'fedora' })).toBeChecked();
    await expect(page.getByRole('link', { name: 'Download for Fedora' })).toHaveAttribute(
      'href',
      'https://example.test/visor-desktop-9.9.9-1.x86_64.rpm',
    );
  });
});

test.describe('on Windows', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  });

  test('offers the Windows app once a release has it', async ({ page, openSite }) => {
    await openSite(['Visor-9.9.9-windows-x64.zip', 'Visor-9.9.9.dmg']);
    await hydrated(page, '.opening');

    await expect(page.getByRole('link', { name: 'Download for Windows (WSL)' })).toHaveAttribute(
      'href',
      'https://example.test/Visor-9.9.9-windows-x64.zip',
    );

    await page.getByRole('tab', { name: 'mac', exact: true }).click();

    await expect(page.getByRole('link', { name: 'Download for macOS' })).toHaveAttribute(
      'href',
      'https://example.test/Visor-9.9.9.dmg',
    );

    await page.setViewportSize({ width: 320, height: 700 });

    const lastTab = page.getByRole('tab', { name: 'agent' });

    await lastTab.scrollIntoViewIfNeeded();
    await expect(lastTab).toBeInViewport({ ratio: 1 });
  });

  test('offers no Windows app while the release has none', async ({ page, openSite }) => {
    await openSite(['Visor-9.9.9.dmg']);
    await hydrated(page, '.opening');

    await expect(page.getByRole('link', { name: 'Download', exact: true }).first()).toHaveAttribute(
      'href',
      LATEST_RELEASE,
    );
    await expect(page.getByRole('tab', { name: /^windows/ })).toHaveCount(0);
  });
});

test('loads its scripts only once the text is on screen', async ({ page, openSite }) => {
  await openSite();
  await hydrated(page, '.opening');

  const { painted, hero } = await page.evaluate(() => ({
    painted: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? Infinity,
    hero: performance
      .getEntriesByType('resource')
      .find(({ name }) => /\/Hero\.[^/]+\.js$/.test(name))?.startTime,
  }));

  expect(hero).toBeGreaterThanOrEqual(painted);
});

test('keeps the docs one tap away on a phone', async ({ page, openSite }) => {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await openSite();

    const docs = page.locator('.nav').getByRole('link', { name: 'Docs' });

    await expect(docs).toBeVisible();
    await expect(page.locator('.nav').getByRole('link', { name: 'Workflows' })).toBeHidden();
    expect((await docs.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
  }
});

test('animates only the scene in the middle of the screen', async ({ page, openSite }) => {
  await page.clock.install();
  await openSite();
  await centre(page, 'workflows');

  const [workflow, needs] = [await workflowFrame(page), await needsFrame(page)];

  await page.clock.runFor(1500);
  expect(await workflowFrame(page)).not.toBe(workflow);
  expect(await needsFrame(page)).toBe(needs);
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('holds each scene on a finished moment', async ({ page, openSite }) => {
    await page.clock.install();

    const errors = await openSite();

    await hydrated(page, '.opening');

    const eye = () =>
      page
        .locator('.opening .dither-eye')
        .evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());

    const resting = await eye();

    await page.mouse.move(5, 5);
    await page.clock.runFor(400);
    expect(await eye()).toBe(resting);

    await centre(page, 'workflows');

    const frame = await workflowFrame(page);

    await expect(page.locator('#workflows .caption')).toContainText(
      'A pull request with green checks.',
    );
    await page.clock.runFor(1500);
    expect(await workflowFrame(page)).toBe(frame);
    expect(errors).toEqual([]);
  });
});

test('pauses every scene with one button, and stays paused on the next visit', async ({
  page,
  openSite,
}) => {
  await page.clock.install();
  await openSite();
  await hydrated(page, '.pause-motion');
  await page.locator('.nav').getByRole('button', { name: 'Pause animations' }).click();
  await centre(page, 'workflows');

  const frame = await workflowFrame(page);

  await page.clock.runFor(1500);
  expect(await workflowFrame(page)).toBe(frame);

  await page.reload();
  await page.locator('.nav').getByRole('button', { name: 'Play animations' }).click();
  await centre(page, 'workflows');

  const playing = await workflowFrame(page);

  await expect
    .poll(async () => {
      await page.clock.runFor(500);

      return workflowFrame(page);
    })
    .not.toBe(playing);
});

test("goes on from the same second in a picked theme's recording", async ({ page, openSite }) => {
  await openSite();
  await page.locator('.panes-window').scrollIntoViewIfNeeded();

  const recordings = page.locator('#panes video');
  const second = () => recordings.last().evaluate((video: HTMLVideoElement) => video.currentTime);
  const address = () => recordings.last().getAttribute('src');

  await expect.poll(second).toBeGreaterThan(1);

  const [before, playing] = [await address(), await second()];

  await page.locator('.theme-picker .select-trigger').click();
  await page.locator('[data-key="dracula"]').click();
  await expect.poll(address).not.toBe(before);
  await expect.poll(second).toBeGreaterThanOrEqual(playing);
  await expect(recordings).toHaveCount(1);
});

test('repaints the page in a picked theme and keeps it on the next visit', async ({
  page,
  openSite,
}) => {
  const errors = await openSite();
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const trigger = page.locator('.theme-picker .select-trigger');

  await expect(trigger).toBeAttached();

  const before = await background();

  await trigger.click();
  await page.locator('[data-key="github-light"]').click();
  await expect.poll(background).not.toBe(before);

  const light = await background();

  await page.reload();
  expect(await background()).toBe(light);
  await expect(trigger).toContainText('GitHub Light');
  expect(
    await page
      .locator('meta[name=theme-color]')
      .evaluateAll((metas) => new Set(metas.map((meta) => meta.getAttribute('content'))).size),
  ).toBe(1);
  expect(errors).toEqual([]);
});

test('follows the system light or dark with Auto', async ({ page, openSite }) => {
  const errors = await openSite();
  const drawn = () => page.evaluate(() => document.documentElement.dataset.siteTheme);
  const trigger = page.locator('.theme-picker .select-trigger');

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(trigger).toBeAttached();
  await trigger.click();
  await page.locator('[data-key="auto"]').click();
  await expect.poll(drawn).toBe('github-light');

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(drawn).toBe('one-dark');

  await page.reload();
  expect(await drawn()).toBe('one-dark');
  expect(errors).toEqual([]);
});

const headOf = async (page: Page) => {
  const data = (await page.locator('script[type="application/ld+json"]').textContent()) ?? '';

  return {
    canonical: await page.locator('link[rel=canonical]').getAttribute('href'),
    robots: await page.locator('meta[name=robots]').getAttribute('content'),
    image: await page.locator('meta[property="og:image"]').getAttribute('content'),
    card: await page.locator('meta[name="twitter:card"]').getAttribute('content'),
    types: Array.from(
      data.matchAll(/\{"@context":"https:\/\/schema\.org","@type":"(\w+)"/g),
      (match) => match[1],
    ),
  };
};

test('tells search engines and link previews what each page is', async ({ page, site }) => {
  await page.goto(site);
  expect(await headOf(page)).toEqual({
    canonical: `${SITE_ORIGIN}/`,
    robots: 'index, follow, max-image-preview:large',
    image: `${SITE_ORIGIN}/share-card.png`,
    card: 'summary_large_image',
    types: ['SoftwareApplication', 'WebSite'],
  });

  await page.goto(`${site}docs/install/macos/`);
  expect(await headOf(page)).toEqual({
    canonical: `${SITE_ORIGIN}/docs/install/macos/`,
    robots: 'index, follow, max-image-preview:large',
    image: `${SITE_ORIGIN}/share-card.png`,
    card: 'summary_large_image',
    types: ['TechArticle'],
  });

  expect((await page.request.get(`${site}share-card.png`)).headers()['content-type']).toBe(
    'image/png',
  );
  expect(await (await page.request.get(`${site}robots.txt`)).text()).toContain(
    `Sitemap: ${SITE_ORIGIN}/sitemap-index.xml`,
  );
});

test('answers a missing page with the mascot watching the pointer', async ({ page, site }) => {
  const response = await page.goto(`${site}docs/nope/x/`);

  expect(response?.status()).toBe(404);
  await hydrated(page, '.opening');
  await expect(page.locator('.wordmark')).toHaveText('404');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('.nav').getByRole('link', { name: 'Tour' })).toHaveAttribute(
    'href',
    '/#tour',
  );

  const irisAt = async (x: number, y: number) => {
    await page.mouse.move(x + 1, y);
    await page.mouse.move(x, y);

    return page.locator('.dither-eye').evaluate((canvas: HTMLCanvasElement) => {
      const middle = Math.round(canvas.width * 0.3);
      const across = canvas.width - 2 * middle;
      const dots = canvas.getContext('2d')?.getImageData(middle, middle, across, across).data ?? [];
      const lit: number[] = [];

      for (let at = 0; at < dots.length; at += 4) {
        if ((dots[at + 1] ?? 0) > (dots[at] ?? 0) + 60) lit.push((at / 4) % across);
      }

      return lit.reduce((sum, column) => sum + column, 0) / lit.length - across / 2;
    });
  };

  await expect.poll(() => irisAt(20, 400)).toBeLessThan(-2);
  await expect.poll(() => irisAt(1420, 860)).toBeGreaterThan(-1);
});

test.describe('the docs', () => {
  test('highlight code blocks in the theme, framed, with a copy button that copies', async ({
    page,
    context,
    site,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: site });
    await page.goto(new URL('/docs/connect/google/', site).href);

    const block = page.locator('.sl-markdown-content .expressive-code').first();
    const command = block.locator('.ec-line .code span').first();

    await expect(block.locator('figure.frame.is-terminal figcaption.header')).toBeVisible();
    expect(await command.evaluate((token) => getComputedStyle(token).color)).not.toBe(
      await page.evaluate(() => getComputedStyle(document.body).color),
    );

    await block.hover();
    await block.getByRole('button', { name: 'Copy to clipboard' }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe('gws auth login -s gmail,calendar,drive');
  });

  test("use the page's theme picker, sharing its choice", async ({ page, site }) => {
    const errors: string[] = [];

    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(new URL('/docs/', site).href);

    const trigger = page.locator('header .theme-picker .select-trigger');

    await trigger.click();
    await page.locator('[data-key="github-light"]').click();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
      .toBe('light');

    await page.goto(site);
    await expect(page.locator('.nav .theme-picker .select-trigger')).toHaveText('GitHub Light');
    expect(errors).toEqual([]);
  });
});
