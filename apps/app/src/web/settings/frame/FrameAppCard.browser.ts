import type { Page } from '@playwright/test';
import type { FrameSettingsView } from '@visor/shared/frame';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { openHeldSection, openSettingsLayout, rememberCounts } from '../settings-layout.fixture';
import {
  frameApp,
  frameBackend,
  frameUpdatable,
  frameView,
} from './frame-settings-backend.fixture';

const device = frameUpdatable.devices[0];
const name = device?.name ?? '';

const openCard = async (
  page: Page,
  openFixture: OpenFixture,
  saved: unknown[],
  view: FrameSettingsView,
) => {
  await fakeBackend(page, frameBackend(saved, view));
  await openSettingsLayout(page, openFixture, 'frame', 1440, 900);

  const card = page.locator('[data-setting-id="frame.app"]');

  await expect(card.getByRole('heading', { name: 'Frame app' })).toBeVisible();

  return card;
};

// The status line under the frame's name, which its Update button names as its description.
const statusOf = (card: ReturnType<Page['locator']>) =>
  card.getByRole('listitem').getByRole('status');

test('Settings, Frame takes the frame app’s APK and says what Visor holds', async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];
  const card = await openCard(page, openFixture, saved, frameView);

  await expect(card.getByText('No APK yet')).toBeVisible();
  await expect(statusOf(card)).toHaveText('Add the frame app’s APK first.');
  await expect(card.getByRole('button', { name: `Update ${name}` })).toBeDisabled();

  const chooser = page.waitForEvent('filechooser');

  await card.getByRole('button', { name: 'Add the APK' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'not-an-app.apk',
    mimeType: 'application/vnd.android.package-archive',
    buffer: Buffer.from('words, not an APK'),
  });
  await expect(card.getByText('That file isn’t an APK: it isn’t a ZIP archive.')).toBeVisible();

  const again = page.waitForEvent('filechooser');

  await card.getByRole('button', { name: 'Add the APK' }).click();

  const apk = Buffer.from('PK\u0003\u0004 the rest of an APK');

  await (
    await again
  ).setFiles({
    name: 'Visor-Frame-2.1.0.apk',
    mimeType: 'application/vnd.android.package-archive',
    buffer: apk,
  });
  await expect(
    card.getByText(/^2\.1\.0 · build 20100 · signed 430F70E2…050B · added /),
  ).toBeVisible();
  await expect(card.getByRole('button', { name: 'Replace the APK' })).toBeVisible();
  expect(saved.at(-1)).toEqual({ uploaded: apk.length });

  // The frame in this view doesn't say its build, so Android can't be promised anything.
  await expect(statusOf(card)).toContainText('hasn’t said which build');
  await expect(card.getByRole('button', { name: `Update ${name}` })).toBeDisabled();
});

test('Settings, Frame sends one frame the update and shows where it stands', async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];
  const card = await openCard(page, openFixture, saved, frameUpdatable);

  await expect(card.getByText('Runs 2.0.2 · build 20002 · signed 430F70E2…050B')).toBeVisible();
  // Until it runs an app that trusts Visor's authority, it trusts only its pinned certificate.
  await expect(
    page.locator('[data-setting-id="frame.devices"]').getByText(/ · trusts one certificate · /),
  ).toBeVisible();
  await expect(statusOf(card)).toHaveText('Ready to update to 2.1.0.');
  await card.getByRole('button', { name: `Update ${name}` }).click();
  await expect.poll(() => saved.at(-1)).toEqual({ update: device?.id });
  await expect(statusOf(card)).toHaveText('Sent 2.1.0. Waiting for the frame to fetch it.');
});

test('Settings, Frame says why Android would refuse an APK instead of sending it', async ({
  page,
  openFixture,
}) => {
  const other = 'b'.repeat(64);

  const signedElsewhere = {
    ...frameUpdatable,
    devices: frameUpdatable.devices.map((item) => ({ ...item, signer: other })),
  };

  const card = await openCard(page, openFixture, [], signedElsewhere);

  await expect(statusOf(card)).toContainText('signed with the same key');
  await expect(card.getByRole('button', { name: `Update ${name}` })).toBeDisabled();

  const newer = {
    ...frameUpdatable,
    devices: frameUpdatable.devices.map((item) => ({ ...item, build: 30_000 })),
  };

  await page.unrouteAll({ behavior: 'ignoreErrors' });

  const older = await openCard(page, openFixture, [], newer);

  await expect(statusOf(older)).toContainText('older than the app on the frame');
  await expect(older.getByRole('button', { name: `Update ${name}` })).toBeDisabled();
  await expect(older.getByRole('checkbox')).toHaveCount(0);
});

test('Settings, Frame reinstalls the version a frame runs only when asked', async ({
  page,
  openFixture,
}) => {
  const saved: unknown[] = [];

  const same = {
    ...frameUpdatable,
    devices: frameUpdatable.devices.map((item) => ({ ...item, build: frameApp.versionCode })),
  };

  const card = await openCard(page, openFixture, saved, same);
  const update = card.getByRole('button', { name: `Update ${name}` });

  await expect(statusOf(card)).toHaveText('The frame already runs this version.');
  await expect(update).toBeDisabled();
  await card.getByText('Reinstall this version').click();
  await expect(update).toBeEnabled();
  await update.click();
  await expect.poll(() => saved.at(-1)).toEqual({ update: device?.id, reinstall: true });
});

// The card's size and each frame row's, to the pixel. The cards above it have their own tests.
const appBoxes = (page: Page) =>
  page.evaluate(() =>
    ['.sp-app', '.sp-app-frames .sp-where', '.sp-app .button, .sp-app .bone-box'].map((selector) =>
      [...document.querySelectorAll(selector)].map((element) => {
        const { width, height } = element.getBoundingClientRect();

        return [Math.round(width), Math.round(height)];
      }),
    ),
  );

test('Settings, Frame keeps the frame app card and its frames the same size while it loads', async ({
  page,
  openFixture,
}) => {
  await rememberCounts(page, {
    'frame:devices': frameUpdatable.devices.length,
    'frame:tabs': frameUpdatable.layout.tabs.length,
  });

  const release = await openHeldSection(
    page,
    openFixture,
    'frame',
    frameBackend([], frameUpdatable),
  );

  await expect(page.locator('.sp-app .bone').first()).toBeVisible();

  const [card, rows, controls] = await appBoxes(page);

  release();
  await expect(page.locator('[aria-busy="true"], .bone')).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Update ${name}` })).toBeEnabled();

  const [loadedCard, loadedRows, loadedControls] = await appBoxes(page);

  expect({ card: loadedCard, rows: loadedRows }).toEqual({ card, rows });
  // Buttons take their words' width; only their height is the bones'.
  expect(loadedControls?.map(([, height]) => height)).toEqual(
    controls?.map(([, height]) => height),
  );
});
