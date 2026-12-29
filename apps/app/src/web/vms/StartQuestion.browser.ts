import type { Page } from '@playwright/test';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import type { RunsIn } from '@visor/shared/vms/runs-in';
import { expect, fakeBackend, keepScreen, test } from '@visor/testing/browser/browser.fixture';

const SITE = '/repos/site';

const choices: RunsIn['choices'] = [
  { vm: null, label: 'This computer' },
  { vm: SITE, label: 'site VM', description: 'Made with the first start', copies: true },
  { vm: 'new', label: 'New VM', description: 'For this work alone', copies: true },
];

const FEW = [
  { path: '.env', picked: true },
  { path: '.env.production', picked: false, production: true },
];

const open = async (
  page: Page,
  openFixture: (entry: URL) => Promise<void>,
  files: object[] = FEW,
) => {
  const setups: unknown[] = [];

  await fakeBackend(page, async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/dashboard') return Response.json(dashboard);

    if (pathname === '/api/chats/runs-in') {
      return Response.json(
        setups.length
          ? { vm: SITE, choices }
          : { asks: { project: SITE, where: true, files: true }, vm: null, choices },
      );
    }

    if (pathname === '/api/projects/files') {
      return Response.json({ files });
    }

    if (pathname !== '/api/projects/setup') return;

    setups.push(await request.json());

    return Response.json({ ok: true });
  });
  await openFixture(new URL('./StartQuestion.fixture.tsx', import.meta.url));

  return setups;
};

test('the first start asks for the place and the files at once, and the next one asks nothing', async ({
  page,
  openFixture,
}) => {
  const setups = await open(page, openFixture);
  const send = page.getByRole('button', { name: 'Send' });
  const dialog = page.getByRole('alertdialog');

  await send.click();
  await expect(dialog.getByRole('radio')).toHaveCount(2);
  await expect(dialog.getByRole('radio', { name: /site VM/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /production/ })).not.toBeChecked();
  await expect(
    dialog.locator('.checkbox', { hasText: 'production' }).locator('.checkbox-indicator'),
  ).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
  await keepScreen(page, 'start-question-desktop');
  await dialog.getByRole('radio', { name: /site VM/ }).focus();
  await page.keyboard.press('ArrowUp');
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await page.setViewportSize({ width: 390, height: 844 });
  await keepScreen(page, 'start-question-mobile');
  await dialog.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText(`Started: ${SITE}`)).toBeVisible();
  expect(setups).toEqual([{ path: SITE, vm: SITE, files: ['.env'] }]);
  await expect(page.getByRole('button', { name: 'Runs in: site VM' })).toBeVisible();
  await send.click();
  await expect(dialog).toHaveCount(0);
});

test('one start can go into a VM of its own while the project keeps its VM', async ({
  page,
  openFixture,
}) => {
  const setups = await open(page, openFixture);

  await page.getByRole('button', { name: /^Runs in/ }).click();
  await page.getByRole('menuitemradio', { name: /New VM/ }).click();
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText('Started: new')).toBeVisible();
  expect(setups).toEqual([{ path: SITE, vm: SITE, files: ['.env'] }]);
});

test('a long list of files scrolls inside the question, with Start still on screen', async ({
  page,
  openFixture,
}) => {
  const many = Array.from({ length: 500 }, (_, index) => ({
    path: `config/local/settings-${index}.json`,
    picked: true,
  }));

  await open(page, openFixture, many);
  await page.getByRole('button', { name: 'Send' }).click();

  const dialog = page.getByRole('alertdialog');
  const list = dialog.locator('.project-files-list');

  await expect(dialog.getByRole('checkbox')).toHaveCount(500);

  for (const size of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    expect((await list.boundingBox())?.height).toBeLessThanOrEqual(280);
    await expect(dialog.getByRole('button', { name: 'Start' })).toBeInViewport({ ratio: 1 });
  }

  await dialog.getByRole('checkbox', { name: 'settings-499' }).scrollIntoViewIfNeeded();
  await expect(dialog.getByRole('button', { name: 'Start' })).toBeInViewport({ ratio: 1 });
});
