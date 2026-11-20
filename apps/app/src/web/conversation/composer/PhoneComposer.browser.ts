import { join } from 'node:path';

import type { Page } from '@playwright/test';
import {
  expect,
  fakeBackend,
  type OpenFixture,
  sheetSettled,
  test,
} from '@visor/testing/browser.fixture';

import { FOCUS_COMPOSER } from '@/web/vim/command-ids';

// Stays in a browser: it checks what a phone's composer shows at rest and open, with touch, focus
// moving into sheets and the composer's real geometry.
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  colorScheme: 'dark',
});

/** Saves the page to PHONE_COMPOSER_SCREENSHOT_DIR when that's set, to check the look by eye. */
const screenshot = async (page: Page, name: string) => {
  const directory = process.env.PHONE_COMPOSER_SCREENSHOT_DIR;

  if (directory)
    await page.screenshot({ path: join(directory, `${name}.png`), animations: 'disabled' });
};

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

const openNewChat = async (page: Page, openFixture: OpenFixture, search = '') => {
  await fakeBackend(page, (request) =>
    new URL(request.url).pathname === '/api/events'
      ? new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } })
      : Response.json({ error: 'No live APIs in this fixture' }, { status: 503 }),
  );
  await openFixture(new URL('../../chats/NewChat.fixture.tsx', import.meta.url), { search });
  await expect(page.locator('.cm-content')).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
};

const composer = (page: Page) => page.locator('.composer-wrap');
const field = (page: Page) => page.locator('.composer-wrap .cm-content');
const links = (page: Page) => page.locator('.composer-wrap .new-chat-links');
const model = (page: Page) => page.locator('[aria-label^="Model (applies"]');

// Taps the page above the composer, as a thumb leaving the box does.
const tapAway = (page: Page) => page.locator('.topbar').tap({ position: { x: 200, y: 10 } });

const expectResting = async (page: Page) => {
  await expect(links(page)).toBeHidden();
  await expect(page.locator('.composer-wrap .runtime-statusline-container')).toBeHidden();
  await expect(page.locator('.composer-wrap .composer-attach')).toBeHidden();
  await expect(field(page)).toBeVisible();

  const [send, box] = await Promise.all([
    page.locator('.composer-wrap .send-button').boundingBox(),
    composer(page).boundingBox(),
  ]);

  expect(send?.height).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeLessThan(60);
};

const expectOpen = async (page: Page) => {
  await expect(links(page)).toBeVisible();
  await expect(page.locator('.composer-wrap .runtime-statusline-container')).toBeVisible();
};

test('a new chat rests as one row and opens on a tap, keeping its bottom edge', async ({
  page,
  openFixture,
}) => {
  await openNewChat(page, openFixture);
  await expectResting(page);
  await expect(field(page)).toHaveAttribute('aria-label', 'First message');
  await screenshot(page, 'home-compact');

  const before = await composer(page).boundingBox();

  await field(page).tap();
  await expectOpen(page);

  const after = await composer(page).boundingBox();

  // It grows upward from where it rested.
  expect(
    Math.abs((after?.y ?? 0) + (after?.height ?? 0) - (before?.y ?? 0) - (before?.height ?? 0)),
  ).toBeLessThan(1);
  expect(after?.height).toBeGreaterThan(before?.height ?? 0);
  await screenshot(page, 'home-open');

  // Empty and left, it rests again; a command that focuses it opens it.
  await tapAway(page);
  await expectResting(page);
  await page.evaluate((id) => Reflect.get(window, 'runCommand')(id), FOCUS_COMPOSER);
  await expect(field(page)).toBeFocused();
  await expectOpen(page);
});

test('a draft or an attachment keeps it open, and emptied it rests again', async ({
  page,
  openFixture,
}) => {
  await openNewChat(page, openFixture);
  await field(page).tap();
  await page.keyboard.insertText('Plan the release');
  await tapAway(page);
  await expectOpen(page);

  await field(page).tap();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await tapAway(page);
  await expectResting(page);

  await page
    .locator('.composer-wrap input[type="file"]')
    .setInputFiles({ name: 'plan.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('.composer-wrap .image-chips')).toBeVisible();
  await expectOpen(page);
});

test('its own model sheet keeps it open, and the model it picks stays through a rest', async ({
  page,
  openFixture,
}) => {
  await openNewChat(page, openFixture);
  await field(page).tap();
  await model(page).tap();
  await expect(page.locator('.bottom-sheet-overlay[data-expanded]')).toBeVisible();
  await expect(field(page)).not.toBeFocused();
  await expectOpen(page);

  await page.locator('input[aria-label="Search models"]').fill('Second');
  await page.locator('.model-row').filter({ hasText: 'Second fixture model' }).tap();
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
  await tapAway(page);
  await expectResting(page);
  await field(page).tap();
  await expect(model(page)).toContainText('Second fixture model');
});

// iOS doesn't focus a tapped button, so the editor's blur leaves nothing in the composer focused
// before the press lands; the Done key and a picker taking over blur it the same way. Chromium
// focuses the button, so this does what iOS does by hand.
const blurAsIos = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;

    if (active instanceof HTMLElement) active.blur();
  });

test('opened, it stays open through the editor blurring as iOS does, so the model applies', async ({
  page,
  openFixture,
}) => {
  await openNewChat(page, openFixture);
  await field(page).tap();
  await blurAsIos(page);
  await expectOpen(page);

  await model(page).tap();
  await sheetSettled(page);
  await screenshot(page, 'model-menu-open');
  await page.locator('input[aria-label="Search models"]').fill('Second');
  await page.locator('.model-row').filter({ hasText: 'Second fixture model' }).tap();
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
  await blurAsIos(page);
  await expectOpen(page);
  await expect(model(page)).toContainText('Second fixture model');

  // The keyboard gone, a tap on the page is what folds it away.
  await tapAway(page);
  await expectResting(page);
});

test('opened, the Link row links a todo after the editor blurs as iOS does, and stays open', async ({
  page,
  openFixture,
}) => {
  await openNewChat(page, openFixture);
  await field(page).tap();
  await blurAsIos(page);
  await expectOpen(page);

  await page.getByRole('button', { name: 'Link a todo, event, ticket or pull request' }).tap();
  await sheetSettled(page);
  await screenshot(page, 'link-picker-open');
  // A new chat starts from one todo or event, so todos pick as radios.
  await page.getByRole('menuitemradio', { name: /Plan the release/ }).tap();
  await expect(
    page.locator('.composer-wrap .new-chat-links').getByText('Plan the release'),
  ).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: /Plan the release/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page
    .getByRole('button', { name: 'Close link a todo, event, ticket or pull request' })
    .tap();
  await expect(page.locator('.link-picker-popover')).toHaveCount(0);

  // A link keeps it open even once it's left.
  await tapAway(page);
  await expectOpen(page);
});

test('opened, its other controls work after the editor blurs as iOS does', async ({
  page,
  openFixture,
}) => {
  await openNewChat(page, openFixture);
  await field(page).tap();

  const overlay = page.getByRole('dialog');

  for (const name of [/^Where Visor works/, /^Provider account limits/]) {
    await blurAsIos(page);
    await page.getByRole('button', { name }).tap();
    await expect(overlay).toBeVisible();
    await expectOpen(page);
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);
  }

  await blurAsIos(page);
  await page.getByRole('button', { name: /^Thinking level/ }).tap();
  await sheetSettled(page);
  await expectOpen(page);
  await page.getByRole('menuitemradio', { name: /high/i }).tap();
  await blurAsIos(page);
  await expectOpen(page);
  await expect(page.getByRole('button', { name: /^Thinking level/ })).toContainText('high');

  // Attaching hands off to the system's file picker, which blurs the editor too.
  await blurAsIos(page);

  const chooser = page.waitForEvent('filechooser');

  await page.getByRole('button', { name: 'Attach files' }).tap();
  await (await chooser).setFiles({ name: 'plan.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('.composer-wrap .image-chips')).toBeVisible();
});

test('a wide layout keeps the whole composer while idle', async ({ page, openFixture }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openNewChat(page, openFixture);
  await field(page).blur();
  await expectOpen(page);
  await expect(page.locator('.composer-wrap .composer-attach')).toBeVisible();
});

test('a conversation rests as one row and opens on a tap', async ({ page, openFixture }) => {
  await openFixture(new URL('./PhoneComposer.fixture.tsx', import.meta.url));
  await expect(field(page)).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(page.locator('.composer-wrap .composer-attach')).toBeHidden();
  await expect(field(page)).toHaveAttribute('aria-label', 'Message Visor');
  expect((await composer(page).boundingBox())?.height).toBeLessThan(60);
  await screenshot(page, 'conversation-compact');

  await expect(page.locator('.composer-wrap .composer-link')).toBeHidden();
  await field(page).tap();
  await expect(page.locator('.composer-wrap .composer-attach')).toBeVisible();
  expect((await composer(page).boundingBox())?.height).toBeGreaterThan(60);

  // A chat's "+ Link" sits with the other controls once it's open, at their compact phone size.
  const link = page
    .locator('.composer-wrap')
    .getByRole('button', { name: 'Link a todo, event, ticket or pull request' });

  await expect(link).toBeVisible();
  expect((await link.boundingBox())?.height).toBe(
    (await page.locator('.composer-wrap .composer-attach').boundingBox())?.height,
  );
  await screenshot(page, 'conversation-open');

  // Its model menu works once the editor blurs as iOS does, and a tap on the page folds it away.
  await blurAsIos(page);
  await model(page).tap();
  await sheetSettled(page);
  await page.getByRole('button', { name: 'Close model' }).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await blurAsIos(page);
  await expect(page.locator('.composer-wrap .composer-attach')).toBeVisible();
  await tapAway(page);
  await expect(page.locator('.composer-wrap .composer-attach')).toBeHidden();
});

const quota = (page: Page) => page.locator('.composer-wrap .runtime-quota[data-warning]');

// The account's weekly limit at 87%, as the demo has it, warns in red once the composer opens, but
// doesn't hold it open: an account can sit near a limit for days.
test('a conversation rests while its account is near a limit, and opened shows the usage', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./PhoneComposer.fixture.tsx', import.meta.url), { search: '?usage' });
  await expect(quota(page)).toBeAttached();
  await expect(quota(page)).toBeHidden();
  await expect(page.locator('.composer-wrap .composer-attach')).toBeHidden();
  expect((await composer(page).boundingBox())?.height).toBeLessThan(60);

  await field(page).tap();
  await expect(quota(page)).toBeVisible();
  await expect(quota(page).getByRole('button')).toHaveAccessibleName(/Weekly limit: 87% used/);
});

test('a new chat rests while its account is near a limit, and opened shows the usage', async ({
  page,
  openFixture,
}) => {
  await openNewChat(page, openFixture, '?usage');
  await expect(quota(page)).toBeAttached();
  await expectResting(page);
  await expect(quota(page)).toBeHidden();

  await field(page).tap();
  await expectOpen(page);
  await expect(quota(page)).toBeVisible();
});

// What stops a send or needs a look opens the composer by itself.
for (const [search, problem] of [
  ['?unavailable', '[data-unavailable]'],
  ['?catalog-error', '.runtime-error'],
] as const)
  test(`a conversation opens by itself for ${search.slice(1)}`, async ({ page, openFixture }) => {
    await openFixture(new URL('./PhoneComposer.fixture.tsx', import.meta.url), { search });
    await expect(page.locator(`.composer-wrap ${problem}`)).toBeVisible();
    await expect(page.locator('.composer-wrap .composer-attach')).toBeVisible();
    expect((await composer(page).boundingBox())?.height).toBeGreaterThan(60);
  });

// How far the toast's bottom edge stays above the composer's top edge.
const toastGap = async (page: Page) => {
  const [raised, box] = await Promise.all([
    page.locator('.toast').boundingBox(),
    composer(page).boundingBox(),
  ]);

  return Math.round((box?.y ?? 0) - (raised?.y ?? 0) - (raised?.height ?? 0));
};

// Nothing covers the send button: a tap in its middle lands on it.
const sendFree = (page: Page) =>
  page.locator('.composer-wrap .send-button').evaluate((button) => {
    const box = button.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);

    return !!hit && button.contains(hit);
  });

test('a toast sits above the composer as it grows and the keyboard comes up', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./PhoneComposer.fixture.tsx', import.meta.url));
  await expect(field(page)).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await field(page).tap();
  await page.keyboard.insertText('Ship the release');
  await page.evaluate(() =>
    Reflect.get(window, 'toast').error("Couldn't send your message", {
      detail: 'The fixture refused it.',
    }),
  );
  await expect(page.getByRole('alertdialog', { name: "Couldn't send your message" })).toBeVisible();
  await expect.poll(() => toastGap(page)).toBe(12);
  expect(await sendFree(page)).toBe(true);
  await screenshot(page, 'toast-above-composer');

  // A few more lines grow the composer upward, and the toast goes with it.
  const before = (await composer(page).boundingBox())?.height ?? 0;

  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText('Then tell the team');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText('And close the ticket');
  await expect
    .poll(async () => (await composer(page).boundingBox())?.height)
    .toBeGreaterThan(before);
  await expect.poll(() => toastGap(page)).toBe(12);
  expect(await sendFree(page)).toBe(true);

  // With the keyboard up, as the installed app sees it, both sit above it.
  await page.setViewportSize({ width: 390, height: 420 });
  await expect(page.locator('html')).toHaveAttribute('data-keyboard');
  await expect.poll(() => toastGap(page)).toBe(12);
  expect(((await composer(page).boundingBox())?.y ?? 0) <= 420).toBe(true);
  expect(await sendFree(page)).toBe(true);

  // With no bar showing at the foot, the toast drops back to it.
  await page.setViewportSize({ width: 390, height: 844 });
  await composer(page).evaluate((bar) => {
    if (bar instanceof HTMLElement) bar.style.display = 'none';
  });
  await expect
    .poll(async () => {
      const box = await page.locator('.toast').boundingBox();

      return Math.round(844 - (box?.y ?? 0) - (box?.height ?? 0));
    })
    .toBe(12);
});
