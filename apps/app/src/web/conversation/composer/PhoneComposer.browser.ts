import { join } from 'node:path';

import type { Locator, Page } from '@playwright/test';
import {
  expect,
  fakeBackend,
  type OpenFixture,
  scrollEnd,
  sheetSettled,
  test,
} from '@visor/testing/browser.fixture';

// Stays in a browser: it checks a phone's compact composer at rest and in use, with touch, focus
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
const chips = (page: Page) => page.locator('.composer-wrap .composer-chips');
const pill = (page: Page) => page.locator('.composer-wrap .composer-pill');
const more = (page: Page) => page.getByRole('button', { name: 'Message options' });
const model = (page: Page) => page.locator('[aria-label^="Model (applies"]');
const item = (page: Page, name: string | RegExp) => page.getByRole('menuitem', { name });

// Taps the page above the composer, as a thumb leaving the box does.
const tapAway = (page: Page) => page.locator('.topbar').tap({ position: { x: 200, y: 10 } });

const height = async (page: Page, selector: string) =>
  (await page.locator(selector).boundingBox())?.height ?? 0;

// One row: +, the field and Send, each a full touch target, with none of the old toolbar.
const expectOneRow = async (page: Page) => {
  await expect(field(page)).toBeVisible();
  await expect(page.locator('.composer-wrap .composer-toolbar')).toHaveCount(0);
  await expect(page.locator('.composer-wrap .composer-attach:not(.composer-record)')).toHaveCount(
    0,
  );
  await expect(page.locator('.composer-wrap .runtime-quota')).toBeHidden();

  const [plus, send, box] = await Promise.all([
    more(page).boundingBox(),
    page.locator('.composer-wrap .send-button').boundingBox(),
    pill(page).boundingBox(),
  ]);

  expect(plus?.height).toBeGreaterThanOrEqual(44);
  expect(send?.height).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeLessThan(60);
};

// The chips show as one thin row inside the pill, under the field and beside +, as the iPhone
// app's do.
const expectChips = async (page: Page) => {
  await expect(chips(page)).toBeVisible();

  const [row, input, box, plus] = await Promise.all([
    chips(page).boundingBox(),
    page.locator('.composer-wrap .cm-editor').boundingBox(),
    pill(page).boundingBox(),
    more(page).boundingBox(),
  ]);

  expect(row?.height).toBeLessThanOrEqual(48);
  expect(row?.y ?? 0).toBeGreaterThanOrEqual((input?.y ?? 0) + (input?.height ?? 0) - 1);
  expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThanOrEqual(
    (box?.y ?? 0) + (box?.height ?? 0),
  );
  expect(row?.x ?? 0).toBeGreaterThanOrEqual((plus?.x ?? 0) + (plus?.width ?? 0) - 1);
};

const openMore = async (page: Page) => {
  await more(page).tap();
  await sheetSettled(page);
};

test('a new chat is one slim row at rest, and opens out to its model, effort and usage chips', async ({
  page,
  openFixture,
}) => {
  await openNewChat(page, openFixture);
  await expectOneRow(page);
  await expect(chips(page)).toBeHidden();
  await expect(field(page)).toHaveAttribute('aria-label', 'First message');
  await screenshot(page, 'home-compact');

  await field(page).tap();
  await expectChips(page);
  await expect(chips(page).locator(model(page))).toBeVisible();
  await expect(chips(page).getByRole('button', { name: /^Thinking level/ })).toBeVisible();
  await expect(chips(page).getByRole('button', { name: /usage/i })).toBeVisible();
  // + holds the folder and links, so the chips have neither.
  await expect(page.getByRole('button', { name: /^Where Visor works/ })).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Link a todo, event, ticket or pull request' }),
  ).toBeHidden();
  await screenshot(page, 'home-open');

  // Left empty, it folds back to one row.
  await tapAway(page);
  await expect(chips(page)).toBeHidden();
});

test("a new chat's + attaches, links and picks its folder, and its usage ring opens the limits", async ({
  page,
  openFixture,
}) => {
  await openNewChat(page, openFixture, '?usage');
  await field(page).tap();

  // The account's fullest window, as a ring the chip's height.
  const usage = chips(page).getByRole('button', { name: 'Weekly usage 100%' });

  await expect(usage).toBeVisible();
  expect((await usage.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await usage.tap();
  await sheetSettled(page);
  await expect(page.getByRole('meter', { name: 'Weekly window usage' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);

  await openMore(page);
  await expect(item(page, 'Attach files')).toBeVisible();
  await expect(item(page, 'Link a todo, event, ticket or pull request')).toBeVisible();
  // The chips show the model, and the ring the usage, so + repeats neither.
  await expect(item(page, /^Model/)).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Account usage' })).toHaveCount(0);
  // A chat that hasn't started has no shell.
  await expect(item(page, 'Shell mode')).toHaveCount(0);
  await expect(item(page, 'Folder')).toContainText('No folder');
  await screenshot(page, 'home-menu');

  await item(page, 'Folder').tap();
  await sheetSettled(page);
  await expect(page.getByRole('dialog', { name: 'Where Visor works' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);

  await openMore(page);

  await item(page, 'Link a todo, event, ticket or pull request').tap();
  await sheetSettled(page);
  await page.getByRole('menuitemradio', { name: /Plan the release/ }).tap();
  await page
    .getByRole('button', { name: 'Close link a todo, event, ticket or pull request' })
    .tap();
  await expect(page.locator('.link-picker-popover')).toHaveCount(0);
  await expect(chips(page).getByText('Plan the release')).toBeVisible();

  await openMore(page);

  const chooser = page.waitForEvent('filechooser');

  await item(page, 'Attach files').tap();
  await (await chooser).setFiles({ name: 'plan.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('.composer-wrap .composer-pill .image-chips')).toBeVisible();
});

test('a conversation is one row at rest, and typing grows the field over one row of chips', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./PhoneComposer.fixture.tsx', import.meta.url));
  await expect(field(page)).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expectOneRow(page);
  await expect(chips(page)).toBeHidden();
  await expect(field(page)).toHaveAttribute('aria-label', 'Message Visor');
  await screenshot(page, 'conversation-compact');

  await field(page).tap();
  await expectChips(page);
  await expect(chips(page).locator(model(page))).toBeVisible();
  await expect(chips(page).getByRole('button', { name: /^Thinking level/ })).toBeVisible();

  const resting = await height(page, '.composer-wrap .composer-pill');

  await page.keyboard.insertText('Ship the release');

  for (const line of ['Then tell the team', 'And close the ticket', 'And the next', 'And more'])
    await page.keyboard.press('Shift+Enter').then(() => page.keyboard.insertText(line));

  // It grows a few lines, then scrolls inside, and never becomes the old composer.
  await expect.poll(() => height(page, '.composer-wrap .composer-pill')).toBeGreaterThan(resting);
  expect(await height(page, '.composer-wrap .cm-editor')).toBeLessThanOrEqual(117);
  expect(
    await page
      .locator('.composer-wrap .cm-scroller')
      .evaluate((scroller) => scroller.scrollHeight > scroller.clientHeight),
  ).toBe(true);
  await expectChips(page);
  await expect(page.locator('.composer-wrap .composer-toolbar')).toHaveCount(0);
  await screenshot(page, 'conversation-typing');

  // A draft keeps the chips; emptied and left, they fold away.
  await tapAway(page);
  await expectChips(page);
  await field(page).tap();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await tapAway(page);
  await expect(chips(page)).toBeHidden();
  // Focus from the keyboard shows them too.
  await field(page).focus();
  await expectChips(page);
});

// iOS doesn't focus a tapped button, so the editor's blur leaves nothing in the composer focused
// before the press lands; the Done key and a picker taking over blur it the same way. Chromium
// focuses the button, so this does what iOS does by hand.
const blurAsIos = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;

    if (active instanceof HTMLElement) active.blur();
  });

test('its chips work after the editor blurs as iOS does, and stay until a tap lands away', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./PhoneComposer.fixture.tsx', import.meta.url));
  await expect(field(page)).toBeAttached();
  await field(page).tap();
  await blurAsIos(page);
  await expectChips(page);

  await model(page).tap();
  await sheetSettled(page);
  await page.getByRole('button', { name: 'Close model' }).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await blurAsIos(page);
  await expectChips(page);

  await tapAway(page);
  await expect(chips(page)).toBeHidden();
});

test("a conversation's + has shell mode, the chat's link picker, the model and the usage", async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./PhoneComposer.fixture.tsx', import.meta.url), { search: '?usage' });
  await expect(field(page)).toBeAttached();
  // A chat links from its + rather than a "+ Link" in the composer.
  await expect(
    composer(page).getByRole('button', { name: 'Link a todo, event, ticket or pull request' }),
  ).toHaveCount(0);

  // The context and the account's usage show as rings among the chips, each opening its details.
  await field(page).tap();
  await expectChips(page);

  const context = chips(page).getByRole('button', { name: /^Context / });
  const usage = chips(page).getByRole('button', { name: 'Weekly usage 87%' });

  await expect(context).toBeVisible();
  await expect(usage).toBeVisible();
  await screenshot(page, 'conversation-rings');
  await usage.tap();
  await sheetSettled(page);
  await expect(page.getByRole('meter', { name: 'Weekly limit usage' })).toBeVisible();
  await page.keyboard.press('Escape');
  await context.tap();
  await sheetSettled(page);
  await expect(page.getByRole('dialog', { name: 'Context' })).toContainText('Context window');
  await page.keyboard.press('Escape');
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);

  await openMore(page);
  await expect(item(page, 'Attach files')).toBeVisible();
  await expect(item(page, /^Model/)).toHaveCount(0);
  await expect(item(page, 'Folder')).toHaveCount(0);
  await screenshot(page, 'conversation-menu');

  await item(page, 'Shell mode').tap();
  await expect(page.locator('.composer-wrap .bash-toggle')).toBeVisible();
  await expect(page.locator('.composer-wrap .composer-editor[data-bash]')).toBeAttached();
  // Its chips are shell mode's badge and exit, in one row, each a full touch target.
  await expectChips(page);
  await expect(chips(page).locator(model(page))).toBeHidden();
  expect(
    (await page.getByRole('button', { name: 'Exit shell mode' }).boundingBox())?.height,
  ).toBeGreaterThanOrEqual(44);
  expect(
    await page.locator('.composer-wrap .bash-toggle').evaluate((toggle) => {
      const box = toggle.getBoundingClientRect();

      return toggle.contains(document.elementFromPoint(box.left + 4, box.bottom + 6));
    }),
  ).toBe(true);
  await openMore(page);
  // A command has no attachments or links.
  await expect(item(page, 'Attach files')).toHaveCount(0);
  await item(page, 'Shell mode').tap();
  await expect(page.locator('.composer-wrap .bash-toggle')).toHaveCount(0);

  await openMore(page);
  await item(page, 'Link a todo, event, ticket or pull request').tap();
  await sheetSettled(page);
  await expect(page.getByRole('dialog', { name: /^Link a/ })).toBeVisible();
  await page.getByRole('button', { name: /^Close link a/ }).tap();
  await expect(page.locator('.link-picker-popover')).toHaveCount(0);
});

// A row of the commands menu fits it: the description gives way, and nothing scrolls sideways.
test('the commands menu over the field fits its rows', async ({ page, openFixture }) => {
  await openFixture(new URL('./PhoneComposer.fixture.tsx', import.meta.url));
  await field(page).tap();
  await page.keyboard.insertText('/');

  const menu = page.getByRole('listbox', { name: 'Commands' });

  await expect(menu.getByRole('option').first()).toBeVisible();
  expect(
    await menu.evaluate((list) => ({
      fits: list.scrollWidth <= list.clientWidth,
      rows: [...list.querySelectorAll('.slash-option')].every(
        (row) => row.scrollWidth <= row.clientWidth,
      ),
    })),
  ).toEqual({ fits: true, rows: true });
});

// What stops a send shows over the field by itself.
for (const [search, problem] of [
  ['?unavailable', '[data-unavailable]'],
  ['?catalog-error', '.runtime-error'],
] as const)
  test(`a conversation shows its chips by itself for ${search.slice(1)}`, async ({
    page,
    openFixture,
  }) => {
    await openFixture(new URL('./PhoneComposer.fixture.tsx', import.meta.url), { search });
    await expect(page.locator(`.composer-wrap ${problem}`)).toBeVisible();
    await expect(chips(page)).toBeVisible();
    await expect(page.locator('.composer-wrap .composer-toolbar')).toHaveCount(0);
  });

test.describe('a narrow window without touch', () => {
  test.use({ isMobile: false, hasTouch: false });

  // Presses `key` until `target` has focus, each stop on the way one of the chips or the mic.
  const tabTo = async (page: Page, target: Locator, key: 'Tab' | 'Shift+Tab') => {
    for (let stop = 0; stop < 8; stop += 1) {
      await page.keyboard.press(key);

      if (await target.evaluate((element) => element === document.activeElement)) return;

      await expect(
        page.locator('.composer-wrap :is(.composer-chips, .composer-record):focus-within'),
      ).toHaveCount(1);
    }

    await expect(target).toBeFocused();
  };

  test('Tab reaches +, the field, the chips and Send, and + opens its menu from the keyboard', async ({
    page,
    openFixture,
  }) => {
    await openFixture(new URL('./PhoneComposer.fixture.tsx', import.meta.url));
    await expect(field(page)).toBeAttached();
    await expectOneRow(page);
    await field(page).focus();
    await expectChips(page);
    await page.keyboard.insertText('Ship it');
    // The chips sit between the field and Send, the model first.
    await page.keyboard.press('Tab');
    await expect(model(page)).toBeFocused();
    await tabTo(page, page.locator('.composer-wrap .send-button'), 'Tab');
    await tabTo(page, field(page), 'Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(more(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(item(page, 'Attach files')).toBeVisible();
  });
});

test.describe('wider than a phone', () => {
  test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

  // The whole composer as it was: its toolbar holds attach, the status line and Send.
  const expectWhole = async (page: Page) => {
    await expect(composer(page)).not.toHaveAttribute('data-compact');
    await expect(page.locator('.composer-wrap .composer-toolbar .composer-attach')).toBeVisible();
    await expect(
      page.locator('.composer-wrap .composer-toolbar .runtime-statusline-container'),
    ).toBeVisible();
    await expect(page.locator('.composer-wrap .composer-toolbar .send-button')).toBeVisible();
    await expect(chips(page)).toHaveCount(0);
    await expect(more(page)).toHaveCount(0);
  };

  test("a new chat's composer is unchanged", async ({ page, openFixture }) => {
    await openNewChat(page, openFixture);
    await field(page).blur();
    await expectWhole(page);

    // Its chips ride at the top of the box, over the field.
    const [links, editor] = await Promise.all([
      composer(page).locator('.composer .new-chat-links').boundingBox(),
      composer(page).locator('.cm-editor').boundingBox(),
    ]);

    expect((links?.y ?? 0) + (links?.height ?? 0)).toBeLessThanOrEqual(editor?.y ?? 0);
    await expect(
      page.getByRole('button', { name: 'Link a todo, event, ticket or pull request' }),
    ).toBeVisible();
  });

  test("a conversation's composer and heading are unchanged", async ({ page, openFixture }) => {
    await openFixture(new URL('./PhoneComposer.fixture.tsx', import.meta.url), {
      search: '?long',
    });
    await expect(field(page)).toBeAttached();
    await expectWhole(page);

    const timeline = page.getByRole('region', { name: 'Conversation messages' });
    const heading = page.locator('.conversation-panel > .panel-heading');

    await expect(heading).toHaveCSS('position', 'static');
    await timeline.hover();

    const ended = scrollEnd(timeline);

    await page.mouse.wheel(0, -600);
    await ended;
    await page.mouse.wheel(0, 300);
    await expect(page.locator('.conversation-panel')).not.toHaveAttribute('data-heading-hidden');
  });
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
