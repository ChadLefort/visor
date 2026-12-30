import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';

import { autoLaunchColors } from '~/desktop/launch-colors-schema';

import { setupDelivery, setupPreload } from './actions';
import { setupPage } from './page';
import { setupScreen } from './screens';
import type { SetupView } from './screens';

const colors = autoLaunchColors('dark');
const address = 'http://setup.test/';

const distros = [
  { name: 'Ubuntu', isDefault: true, wsl: 2 },
  { name: 'Debian', isDefault: false, wsl: 2 },
  { name: 'Ubuntu-20.04', isDefault: false, wsl: 1 },
] as const;

const openSetup = async (page: Page, launch = colors) => {
  const messages: unknown[] = [];

  await page.exposeFunction('__electrobunSendToHost', (message: unknown) => {
    messages.push(message);
  });
  await page.addInitScript(setupPreload('token'));
  await page.route(address, (route) =>
    route.fulfill({ contentType: 'text/html', body: setupPage(launch) }),
  );
  await page.goto(address);
  await expect.poll(() => messages.splice(0)).toEqual([{ token: 'token', action: 'ready' }]);

  return {
    messages,
    show: (view: SetupView) => page.evaluate(setupDelivery(setupScreen(view, launch))),
  };
};

const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement;

    return element instanceof HTMLInputElement
      ? element.name || element.value
      : (element?.textContent ?? '');
  });

test('a screen starts at its heading, and the keyboard reaches and sends everything on it', async ({
  page,
}) => {
  const { messages, show } = await openSetup(page);

  await show({ kind: 'choose', distros });
  await expect(page.getByRole('heading', { name: 'Where should Visor run?' })).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('radio', { name: 'Ubuntu Your default' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'Debian WSL 2' })).toBeChecked();

  for (const name of ['Upgrade', 'Use another Visor', 'Continue']) {
    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe(name);
  }

  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Upgrade' }).click();
  await expect
    .poll(() => messages)
    .toEqual([
      { token: 'token', action: 'choose', distro: 'Debian' },
      { token: 'token', action: 'upgrade', distro: 'Ubuntu-20.04' },
    ]);
});

test('a refused form puts the cursor on what to change and says why', async ({ page }) => {
  const { messages, show } = await openSetup(page);
  const view = { kind: 'make-user', distro: 'Ubuntu', name: 'sam', otherDistros: false } as const;

  await show(view);
  await page.getByLabel('Password', { exact: true }).fill('one');
  await page.getByLabel('Password again').fill('two');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => messages)
    .toEqual([{ token: 'token', action: 'make-user', name: 'sam', password: 'one', again: 'two' }]);

  await show({ ...view, error: { field: 'again', message: 'The passwords don’t match.' } });
  await expect(page.getByLabel('Password again')).toBeFocused();
  await expect(page.getByLabel('Password again')).toHaveAccessibleDescription(
    'The passwords don’t match.',
  );
});

test('each step is announced, and progress moves without drawing the screen again', async ({
  page,
}) => {
  const { show } = await openSetup(page);

  const installing = (progress: number): SetupView => ({
    kind: 'setting-up',
    distro: 'Ubuntu',
    step: { kind: 'installing', progress },
  });

  await show(installing(0.1));
  await expect(page.getByRole('status')).toHaveText('Installing Visor');
  await expect(page.getByText('10%')).toBeVisible();

  const { html: _, ...rest } = setupScreen(installing(0.6), colors);

  await page.getByRole('button', { name: 'Cancel' }).focus();
  await page.evaluate(setupDelivery(rest));
  await expect(page.getByText('60%')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();

  await show({ kind: 'setting-up', distro: 'Ubuntu', step: { kind: 'starting' } });
  await expect(page.getByRole('status')).toHaveText('Starting Visor');
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
});

test("the window's buttons show on the loading screen's theme and on the cards", async ({
  page,
}) => {
  const light = autoLaunchColors('light');
  const { show } = await openSetup(page, light);

  const inkIs = (color: string) =>
    expect(page.locator('html')).toHaveCSS('--text', color.toLowerCase());

  await show({ kind: 'opening' });
  await inkIs(light.text);

  await show({ kind: 'install-ubuntu' });
  await inkIs(colors.text);
});

const LONG = 'A-distro-with-a-very-long-name-that-someone-really-gave-it';

// oxlint-disable-next-line visor/comments -- Windows' 200% scaling halves the width a page has
for (const width of [720, 520]) {
  test(`every screen fits a window ${width} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 480 });

    const { show } = await openSetup(page);

    const views: SetupView[] = [
      { kind: 'needs-wsl', error: 'WSL wasn’t installed.' },
      { kind: 'restart', opensItself: true },
      { kind: 'install-ubuntu' },
      { kind: 'choose', distros: [...distros, { name: LONG, isDefault: false, wsl: 1 }] },
      { kind: 'virtualization' },
      { kind: 'make-user', distro: LONG, name: 'sam', otherDistros: true },
      { kind: 'setting-up', distro: LONG, step: { kind: 'installing', progress: 1 } },
      { kind: 'another-visor', address: '' },
      { kind: 'network', distro: LONG, restartsWsl: true, error: 'Windows didn’t let Visor.' },
      { kind: 'network', distro: LONG, restartsWsl: true, doing: 'port' },
      {
        kind: 'problem',
        code: 'download-failed',
        distro: LONG,
        detail: 'f'.repeat(200),
        otherDistros: true,
      },
    ];

    for (const view of views) {
      await show(view);

      const cut = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('.card, .card *')]
          .filter(({ scrollWidth, clientWidth }) => clientWidth && scrollWidth > clientWidth + 1)
          .map(({ className, tagName }) => `${tagName} ${className}`),
      );

      expect(cut, view.kind).toEqual([]);
      await page.locator('footer').scrollIntoViewIfNeeded();
      await expect(page.locator('footer')).toBeInViewport({ ratio: 0.95 });
    }
  });
}
