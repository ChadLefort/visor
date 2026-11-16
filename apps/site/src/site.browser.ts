import { join, normalize } from 'node:path';

import type { Page } from '@playwright/test';
import { expect, test as base } from '@visor/testing/browser.fixture';

import { SITE_BUILD_ENV } from './browser-setup';

/**
 * The real Astro build, served as a static host would, so the islands hydrate as they ship. The
 * global setup builds it once before the run.
 */
const test = base.extend<{ openSite: () => Promise<string[]> }, { site: string }>({
  site: [
    async ({}, use) => {
      const dist = process.env[SITE_BUILD_ENV];

      if (!dist)
        throw new Error(
          `${SITE_BUILD_ENV} isn't set: run the site's tests through Playwright's config, whose global setup builds it.`,
        );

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
  /** Opens the built site and returns the script errors it throws, as they come. */
  openSite: async ({ page, site }, use) => {
    await use(async () => {
      const errors: string[] = [];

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

/** Scrolls so a scene's middle sits in the middle of the screen, then waits for its island. */
const centre = async (page: Page, id: string) => {
  await page.evaluate((scene) => {
    const element = document.getElementById(scene);

    if (element) scrollTo(0, element.offsetTop + element.offsetHeight / 2 - innerHeight / 2);
  }, id);
  await hydrated(page, `#${id}`);
  await page.clock.runFor(1200);
};

// What each scene shows right now; it changes only while the scene animates.
const factoryFrame = (page: Page) =>
  page.locator('#factory .pipeline').evaluate((e) => e.outerHTML);
const needsFrame = (page: Page) => page.locator('#needs').evaluate((e) => e.outerHTML);

test('loads without script errors and hydrates the hero at once', async ({ page, openSite }) => {
  const errors = await openSite();

  await hydrated(page, '.hero');
  await expect(page.locator('.wordmark')).toHaveText('VISOR');
  expect(errors).toEqual([]);
});

// The section links only scroll this page, so a phone drops them; Docs is the one way off it.
test('keeps the docs one tap away on a phone', async ({ page, openSite }) => {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await openSite();

    const docs = page.locator('.nav').getByRole('link', { name: 'Docs' });

    await expect(docs).toBeVisible();
    await expect(page.locator('.nav').getByRole('link', { name: 'Features' })).toBeHidden();
    expect((await docs.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
  }
});

test('animates only the scene in the middle of the screen', async ({ page, openSite }) => {
  // The scenes' clocks run on animation frames, which the test moves on itself.
  await page.clock.install();
  await openSite();
  await centre(page, 'factory');

  const [factory, needs] = [await factoryFrame(page), await needsFrame(page)];

  await page.clock.runFor(1500);
  expect(await factoryFrame(page)).not.toBe(factory);
  expect(await needsFrame(page)).toBe(needs);
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('holds each scene on a finished moment', async ({ page, openSite }) => {
    await page.clock.install();

    const errors = await openSite();

    // The hero's eye doesn't follow the pointer either.
    await hydrated(page, '.hero');

    const pupil = page.locator('.hero .sentinel-pupil');
    const resting = await pupil.getAttribute('style');

    await page.mouse.move(5, 5);
    await page.clock.runFor(400);
    expect(await pupil.getAttribute('style')).toBe(resting);

    await centre(page, 'factory');

    const frame = await factoryFrame(page);

    await expect(page.locator('.factory-result')).toContainClass('shown');
    await page.clock.runFor(1500);
    expect(await factoryFrame(page)).toBe(frame);
    // The static page renders without reduced motion; hydration has to match it before switching.
    expect(errors).toEqual([]);
  });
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

// What a search engine or a link preview reads, from the built pages themselves. The schema.org
// data is a list, named here by the type of each entry at its top level.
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
    canonical: 'https://visor.chadlefort.com/',
    robots: 'index, follow, max-image-preview:large',
    image: 'https://visor.chadlefort.com/share-card.png',
    card: 'summary_large_image',
    types: ['SoftwareApplication', 'WebSite'],
  });

  await page.goto(`${site}docs/install/macos/`);
  expect(await headOf(page)).toEqual({
    canonical: 'https://visor.chadlefort.com/docs/install/macos/',
    robots: 'index, follow, max-image-preview:large',
    image: 'https://visor.chadlefort.com/share-card.png',
    card: 'summary_large_image',
    types: ['TechArticle'],
  });

  // The share card and the crawler rules ship with the pages.
  expect((await page.request.get(`${site}share-card.png`)).headers()['content-type']).toBe(
    'image/png',
  );
  expect(await (await page.request.get(`${site}robots.txt`)).text()).toContain(
    'Sitemap: https://visor.chadlefort.com/sitemap-index.xml',
  );
});

// However deep the address, the page still finds its styles and scripts, and its eye still watches.
test('answers a missing page with the Sentinel watching the pointer', async ({ page, site }) => {
  const response = await page.goto(`${site}docs/nope/x/`);

  expect(response?.status()).toBe(404);
  await hydrated(page, '.hero');
  await expect(page.locator('.wordmark')).toHaveText('404');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  // The section links go back to the home page first.
  await expect(page.locator('.nav').getByRole('link', { name: 'Tour' })).toHaveAttribute(
    'href',
    '/#tour',
  );

  // The eye starts watching a moment after the page loads, so the pointer keeps moving until it has.
  const lookingAt = async (x: number, y: number) => {
    await page.mouse.move(x + 1, y);
    await page.mouse.move(x, y);

    return page
      .locator('.hero .sentinel-pupil')
      .evaluate((node: SVGGElement) => node.style.transform);
  };

  await expect.poll(() => lookingAt(40, 40)).toBe('translate(-3px, -1px)');
  await expect.poll(() => lookingAt(1400, 860)).toBe('translate(2px, 2px)');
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
    // The token takes its color from the code stylesheet, so it isn't the page's text color.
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
