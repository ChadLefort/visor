import { IMAGE_LOGIN, type ModelLoginStatus } from '@visor/shared/setup';
import { expect, test } from '@visor/testing/browser.fixture';

import { frameBackend } from './frame/frame-settings-backend.fixture';
import { expectSectionStill, openHeldSection, openSettings } from './settings-layout.fixture';

// The frame around every section: the list of sections, a section that waits on a read, the
// stages' canvas and the screens editor, each in its place from the first paint.

const logins = (image: boolean): ModelLoginStatus => ({
  providers: image
    ? [
        {
          id: IMAGE_LOGIN,
          name: 'ChatGPT images',
          signIn: 'Image generation',
          apiKey: false,
          configured: false,
        },
      ]
    : [],
  models: [],
});

const answerLogins = (image: boolean) => (request: Request) =>
  new URL(request.url).pathname === '/api/setup/models' ? Response.json(logins(image)) : undefined;

for (const width of [1440, 2576])
  test(`the list of sections is whole from the first paint, image generation and all, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const release = await openHeldSection(page, openFixture, 'account', answerLogins(true), {
      width,
    });

    const rows = page.locator('.settings-nav-groups li');

    await expect(rows.filter({ hasText: 'Image generation' })).toHaveCount(1);

    const count = await rows.count();

    await expectSectionStill(page, release, ['.settings-nav-groups li']);
    await expect(rows).toHaveCount(count);
  });

test('a build without image generation drops it once, and keeps it dropped on the next visit', async ({
  page,
  openFixture,
}) => {
  const release = await openHeldSection(page, openFixture, 'account', answerLogins(false));
  const imageRow = page.locator('.settings-nav-groups li').filter({ hasText: 'Image generation' });

  await expect(imageRow).toHaveCount(1);
  release();
  await expect(imageRow).toHaveCount(0);

  await page.reload();
  await expect(page.locator('.settings-nav-groups')).toBeVisible();
  await expect(imageRow).toHaveCount(0);
});

test("image generation doesn't say it's unavailable while the sign-ins load", async ({
  page,
  openFixture,
}) => {
  const release = await openHeldSection(page, openFixture, 'image-generation', answerLogins(true));

  await expect(page.locator('#settings-page-title')).toHaveText('Image generation');
  await expect(page.getByText('Not available here')).toHaveCount(0);
  release();
  await expect(page.getByRole('group', { name: 'Image generation' })).toBeVisible();
  await expect(page.getByText('Not available here')).toHaveCount(0);
});

test('the stages keep the canvas above their form from the first frame, while its code loads', async ({
  page,
  openFixture,
}) => {
  // Every frame from the first: whether the form sits beside a list or below the canvas's frame.
  await page.addInitScript(() => {
    const seen = new Set<string>();

    const record = () => {
      const form = document.querySelector('.stage-pipeline > .stage-form');

      if (form)
        seen.add(
          document.querySelector('.stage-pipeline > .stage-canvas-frame')
            ? 'below the canvas'
            : 'beside the list',
        );

      Object.assign(window, { stagePlaces: [...seen] });
      requestAnimationFrame(record);
    };

    requestAnimationFrame(record);
  });

  const release = await openHeldSection(page, openFixture, 'stages', () => undefined);

  release();
  await expect(page.locator('.react-flow__node[data-id="research"]')).toBeVisible();
  expect(await page.evaluate(() => 'stagePlaces' in window && window.stagePlaces)).toEqual([
    'below the canvas',
  ]);
});

const SCREENS = ['.se-bar', '.se-strip', '.se-center .frame-stage-frame'];

for (const [width, height, more] of [
  [1440, 900, ['.se-add-panel', '.se-picked']],
  [390, 844, []],
] as const)
  test(`Edit screens keeps its bar, strip, panels and frame in place while it loads, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    const backend = frameBackend([]);

    await page.setViewportSize({ width, height });
    await openSettings(page, openFixture, '/settings/frame/screens', async (request) => {
      await held;

      return backend(request);
    });
    await expect(page.locator('.se-page .se-strip[aria-busy="true"]')).toBeVisible();
    await expectSectionStill(page, release, [...SCREENS, ...more]);
    await expect(page.getByRole('grid', { name: 'Tabs, left to right' })).toBeVisible();
  });
