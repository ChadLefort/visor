import type { Page } from '@playwright/test';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { EditProjectSchema } from '@visor/shared/projects/projects';
import type { EditProjectDto } from '@visor/shared/projects/projects';
import type { Vm } from '@visor/shared/vms/vm-protocol';
import { expect, fakeBackend, keepScreen, test } from '@visor/testing/browser/browser.fixture';

import { settingsFixture } from '~/web/settings/fixtures.test-utils';

const projectServer = (path = '/repos/site', vms: Vm[] = []) => {
  const state = {
    project: { path, name: 'Site', color: 'default', icon: 'auto' } as EditProjectDto,
    saves: [] as EditProjectDto[],
    setups: [] as unknown[],
    fail: true,
  };

  const handleRequest = async (request: Request) => {
    const pathname = new URL(request.url).pathname;

    if (pathname === '/api/dashboard') {
      return Response.json({ ...dashboard, projects: [state.project] });
    }

    if (pathname === '/api/settings') return Response.json(settingsFixture);

    if (pathname === '/api/tools') return Response.json({ gh: true, cli: [], vm: true });

    if (pathname === '/api/vms') return Response.json(vms);

    if (pathname === '/api/projects/files') {
      return Response.json({
        files: [
          { path: '.env', picked: true },
          { path: 'apps/api/.env.local', picked: true },
          { path: '.env.production', picked: false },
        ],
      });
    }

    if (pathname === '/api/projects/setup') {
      state.setups.push(await request.json());

      return Response.json({ ok: true });
    }

    if (pathname === '/api/vms/files') return Response.json({ kept: [{ path: '.env' }] });

    if (pathname === '/api/vms/blocked') {
      return Response.json({ hosts: [{ host: 'fonts.example.com', port: 443 }] });
    }

    if (pathname === '/api/vms/allow') return Response.json({ hosts: [] });

    if (pathname !== '/api/projects/edit') return;

    const parsed = EditProjectSchema.safeParse(await request.json());

    if (!parsed.success) return Response.json({ error: 'Invalid metadata' }, { status: 400 });

    if (state.fail) return Response.json({ error: 'Could not save project' }, { status: 503 });

    state.saves.push(parsed.data);
    state.project = parsed.data;

    return Response.json({ ok: true });
  };

  return { state, handleRequest };
};

const open = async (
  page: Page,
  openFixture: (entry: URL) => Promise<void>,
  path?: string,
  vms?: Vm[],
) => {
  const server = projectServer(path, vms);

  await fakeBackend(page, server.handleRequest);
  await openFixture(new URL('./EditProject.fixture.tsx', import.meta.url));

  return server.state;
};

const button = (page: Page, text: string) => page.getByRole('button', { name: text, exact: true });

const route = (page: Page) => page.locator('output[hidden]');

const nameInput = (page: Page) => page.locator('form input').first();

const choice = (page: Page, value: string) =>
  page.locator('label').filter({ has: page.locator(`input[value="${value}"]`) });

const openEditor = async (page: Page, name: string) => {
  await page.getByRole('button', { name: `More actions for ${name}`, exact: true }).click();
  await page.getByRole('menuitem').filter({ hasText: 'Edit project' }).click();
  await expect(nameInput(page)).toBeAttached();
};

const enterName = async (page: Page, name: string) => {
  await nameInput(page).focus();
  await nameInput(page).selectText();
  await page.keyboard.insertText(name);
};

test('opens the project editor and preserves edits through a failed save and retry', async ({
  page,
  openFixture,
}) => {
  const state = await open(page, openFixture);

  await openEditor(page, 'Site');
  await expect(route(page)).toHaveText('/work/edit');
  await enterName(page, 'Website');
  await choice(page, 'blue').click();
  await choice(page, 'globe').click();
  await button(page, 'Save').click();
  await expect(page.getByText('Could not save project')).toBeVisible();
  await expect(route(page)).toHaveText('/work/edit');
  expect(state.saves).toEqual([]);
  state.fail = false;
  await button(page, 'Save').click();
  await expect(route(page)).toHaveText('/work');
  expect(state.saves).toEqual([
    { path: '/repos/site', name: 'Website', color: 'blue', icon: 'globe' },
  ]);
  await expect(page.locator('.project-name').first()).toHaveText('Website');
  await openEditor(page, 'Website');
  await expect(nameInput(page)).toHaveValue('Website');
});

test('cancels project edits without saving or changing the displayed identity', async ({
  page,
  openFixture,
}) => {
  const state = await open(page, openFixture);

  await openEditor(page, 'Site');
  await enterName(page, 'Discarded name');
  await button(page, 'Cancel').focus();
  await page.keyboard.press('Enter');
  await expect(route(page)).toHaveText('/work');
  expect(state.saves).toEqual([]);
  await expect(page.locator('.project-name').first()).toHaveText('Site');
});

test('selects labelled appearance choices and saves the stable project path with the keyboard', async ({
  page,
  openFixture,
}) => {
  const state = await open(page, openFixture);

  state.fail = false;
  await openEditor(page, 'Site');
  await page.locator('input[value=default]').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.locator('input[value=auto]').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('input[value=blue]')).toBeChecked();
  await expect(page.locator('input[value=code]')).toBeChecked();
  await expect(
    page.locator('.project-color-choices [data-selected] .project-swatch svg'),
  ).toHaveCSS('visibility', 'visible');
  await button(page, 'Save').focus();
  await page.keyboard.press(' ');
  await expect(route(page)).toHaveText('/work');
  expect(state.saves).toEqual([{ path: '/repos/site', name: 'Site', color: 'blue', icon: 'code' }]);
});

const fitsWidth = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('fits narrow screens with a secondary expandable path and reachable form actions', async ({
  page,
  openFixture,
}) => {
  const path = '/Users/owner/development/workspace/monorepo/apps/customer-facing-website';
  const state = await open(page, openFixture, path);

  await openEditor(page, 'Site');
  await enterName(page, 'Customer website');
  await choice(page, 'blue').click();
  await choice(page, 'globe').click();
  await keepScreen(page, 'edit-project-desktop', { fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('details')).not.toHaveAttribute('open');
  expect(
    await page.evaluate(() => {
      const editor = document.querySelector('.project-edit')?.getBoundingClientRect();
      const input = document.querySelector('form input')?.getBoundingClientRect();

      return !!editor && !!input && input.left - editor.left >= 16 && editor.right <= innerWidth;
    }),
  ).toBe(true);
  expect(
    await page.locator('.project-choice').evaluateAll((choices) =>
      choices.every((element) => {
        const bounds = element.getBoundingClientRect();

        return (
          bounds.height >= 44 &&
          bounds.left >= 16 &&
          bounds.right <= innerWidth - 16 &&
          element.scrollWidth <= element.clientWidth
        );
      }),
    ),
  ).toBe(true);
  expect(
    await page.getByRole('button', { name: /Workflow$/ }).evaluate((trigger) => {
      const bounds = trigger.getBoundingClientRect();

      return bounds.left >= 16 && bounds.right <= innerWidth - 16;
    }),
  ).toBe(true);
  await keepScreen(page, 'edit-project-mobile', { fullPage: true });
  await page.locator('summary').focus();
  await page.keyboard.press(' ');
  await expect(page.locator('details')).toHaveAttribute('open');
  await expect(page.locator('.project-edit-path')).toHaveText(path);
  expect(await fitsWidth(page)).toBe(true);
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await fitsWidth(page)).toBe(true);
  state.fail = false;
  await button(page, 'Save').click();
  await expect(route(page)).toHaveText('/work');
  expect(state.saves).toEqual([{ path, name: 'Customer website', color: 'blue', icon: 'globe' }]);
});

test('a project in a VM picks its files, and allows a blocked host, on a phone too', async ({
  page,
  openFixture,
}) => {
  const path = '/repos/site';

  const vm: Vm = {
    name: 'devvm-site',
    folder: path,
    running: true,
    clone: true,
    network: 'allowlist',
    image: 'base',
    desktop: false,
  };

  const state = await open(page, openFixture, path, [vm]);

  Object.assign(state.project, { vm: path, filesPicked: true });
  state.fail = false;
  await page.reload();
  await openEditor(page, 'Site');

  const production = page.getByRole('checkbox', { name: /^\.env\.production/ });

  await expect(production).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: '.env', exact: true })).toBeChecked();
  await keepScreen(page, 'project-vm-desktop', { fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Allow fonts.example.com:443' }).click();
  await expect(page.getByText('fonts.example.com:443 is blocked')).toHaveCount(0);
  await keepScreen(page, 'project-vm-mobile', { fullPage: true });
  expect(await fitsWidth(page)).toBe(true);
  await page.getByRole('checkbox', { name: 'apps/api/.env.local' }).focus();
  await page.keyboard.press(' ');
  await button(page, 'Save').click();
  await expect(route(page)).toHaveText('/work');
  expect(state.setups).toEqual([{ path, files: ['.env'] }]);
});
