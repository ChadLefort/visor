import { join } from 'node:path';

import type { Locator, Page } from '@playwright/test';
import type { SettingsSnapshot } from '@visor/shared/settings';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { settingsFixture } from '@/web/settings/fixtures.test-utils';
import { openSettings } from '@/web/settings/settings-layout.fixture';
import { todo } from '@/web/todos/todo.fixture';
import { FOCUS_COMPOSER } from '@/web/vim/command-ids';

// Stays in a browser: it checks what covers a field at a phone's size. Chromium has no iOS
// keyboard, so the keyboard is a shorter window, as the installed app sees it.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

/** Saves the page to PHONE_COMPOSER_SCREENSHOT_DIR when that's set, to check the look by eye. */
const screenshot = async (page: Page, name: string) => {
  const directory = process.env.PHONE_COMPOSER_SCREENSHOT_DIR;

  if (directory)
    await page.screenshot({ path: join(directory, `${name}.png`), animations: 'disabled' });
};

const keyboard = async (page: Page, up: boolean) => {
  await page.setViewportSize({ width: 390, height: up ? 420 : 844 });

  if (up) await expect(page.locator('html')).toHaveAttribute('data-keyboard');
  else await expect(page.locator('html')).not.toHaveAttribute('data-keyboard');
};

// The whole field shows below the pinned header and above the keyboard, with nothing over it.
const uncovered = (field: Locator, header: string) =>
  field.evaluate((element, header) => {
    const box = element.getBoundingClientRect();
    const top = document.querySelector(header)?.getBoundingClientRect().bottom ?? 0;
    const bottom = window.visualViewport?.height ?? innerHeight;
    const middle = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);

    return box.top >= top && box.bottom <= bottom && !!middle && element.contains(middle);
  }, header);

const openHome = async (page: Page, openFixture: OpenFixture) => {
  await fakeBackend(page, async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/todos' && request.method === 'POST') {
      const { title } = (await request.json()) as { title: string };

      return Response.json({ ...todo, id: 'todo-new', title }, { status: 201 });
    }

    if (pathname === '/api/events')
      return new Response(new ReadableStream(), {
        headers: { 'content-type': 'text/event-stream' },
      });

    return Response.json({ error: 'No live APIs in this fixture' }, { status: 503 });
  });
  await openFixture(new URL('../../chats/NewChat.fixture.tsx', import.meta.url));
  await expect(page.locator('.cm-content')).toBeAttached();
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
};

test("the new chat's composer steps aside for the To-dos field while the keyboard is up", async ({
  page,
  openFixture,
}) => {
  await openHome(page, openFixture);

  const composer = page.locator('.new-chat > .composer-wrap');
  const draft = page.locator('.new-chat .cm-content');
  const field = page.getByRole('textbox', { name: 'Add a to-do' });

  await draft.tap();
  await page.keyboard.insertText('Draft for later');

  // Tapping the field focuses it, then the keyboard comes up.
  await field.tap();
  await keyboard(page, true);
  await expect(composer).toBeHidden();
  expect(await uncovered(field, '.topbar')).toBe(true);
  await screenshot(page, 'todo-focused-bar-aside');

  await page.keyboard.type('Water the plants');
  await page.keyboard.press('Enter');
  await expect(page.locator('.todo-capture [role="status"]')).toHaveText('Added Water the plants.');
  await expect(field).toBeFocused();

  // The new row pushes the field down; typing on brings it back into view.
  await page.keyboard.type('Feed');
  expect(await uncovered(field, '.topbar')).toBe(true);
  await field.clear();

  // Done takes focus from the field and the keyboard down; the draft is still there.
  await field.blur();
  await keyboard(page, false);
  await expect(composer).toBeVisible();
  await expect(draft).toHaveText('Draft for later');

  // The composer's own field keeps it in view.
  await draft.tap();
  await keyboard(page, true);
  await expect(composer).toBeVisible();
  expect(await uncovered(draft, '.topbar')).toBe(true);

  // A command that focuses the composer brings it back from beside the field.
  await field.tap();
  await expect(composer).toBeHidden();
  await page.evaluate((id) => Reflect.get(window, 'runCommand')(id), FOCUS_COMPOSER);
  await expect(draft).toBeFocused();
  await expect(composer).toBeVisible();
});

test('a wide layout keeps the composer while typing in the To-dos field', async ({
  page,
  openFixture,
}) => {
  await openHome(page, openFixture);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('textbox', { name: 'Add a to-do' }).focus();
  await page.setViewportSize({ width: 1280, height: 500 });
  await expect(page.locator('.new-chat > .composer-wrap')).toBeVisible();
});

test("Settings' save bar steps aside for a field while the keyboard is up, and comes back to save", async ({
  page,
  openFixture,
}) => {
  let saved = false;

  await openSettings(page, openFixture, '/settings/advanced', async (request) => {
    const { pathname } = new URL(request.url);
    const snapshot: SettingsSnapshot = { ...settingsFixture, restartRequired: false };

    if (pathname !== '/api/settings') return undefined;

    if (request.method === 'PUT') {
      saved = true;

      return Response.json({ ...snapshot, ...(await request.json()), revision: 2 });
    }

    return Response.json(snapshot);
  });

  const bar = page.locator('.settings-save');
  const address = page.getByRole('textbox', { name: 'Browser address' });

  await address.tap();
  await address.fill('http://visor.example:5400');
  await expect(bar).toBeVisible();

  // The Settings fixture doesn't follow the visual viewport, so the keyboard is marked by hand.
  await page.setViewportSize({ width: 390, height: 420 });
  await page.evaluate(() => {
    document.documentElement.dataset.keyboard = '';
  });
  await expect(bar).toBeHidden();
  await address.scrollIntoViewIfNeeded();
  expect(await uncovered(address, '.settings-page-header')).toBe(true);

  await address.blur();
  await expect(bar).toBeVisible();
  await expect(bar.locator('.settings-save-status')).toHaveText('Unsaved: Browser address');

  await address.tap();
  await expect(bar).toBeHidden();
  await address.blur();
  await page.evaluate(() => {
    delete document.documentElement.dataset.keyboard;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await bar.getByRole('button', { name: 'Save changes' }).tap();
  await expect.poll(() => saved).toBe(true);
});
