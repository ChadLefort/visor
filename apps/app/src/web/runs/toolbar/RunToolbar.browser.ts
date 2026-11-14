import type { Page } from '@playwright/test';
import { backendCaughtUp, expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { generalTicket } from '@/web/local-tasks/test-fixtures';

const MORE = '[aria-label="More conversation actions"]';

// What the page asked the fake backend for, and the bodies it posted.
let requests: string[];
let payloads: unknown[];

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

test.beforeEach(async ({ page, openFixture }) => {
  requests = [];
  payloads = [];
  await fakeBackend(page, async (request) => {
    const path = new URL(request.url).pathname;

    // backendCaughtUp's own request, which the 404 answers.
    if (path === '/api/caught-up') return undefined;

    requests.push(`${request.method} ${path}`);

    // A read, like the diff's of the conversation, gets the harness's 404: the answer below would
    // reach it as a conversation with no ticket, which the page can't show.
    if (request.method !== 'POST') return undefined;

    payloads.push(await request.json());

    if (path.endsWith('/move-to-project'))
      return Response.json({
        ...generalTicket,
        kind: 'chat',
        repository: '/fixture/project-59',
      });

    return Response.json({ checkpointId: 'checkpoint', ok: true });
  });
  await openFixture(new URL('./RunToolbar.fixture.tsx', import.meta.url));
  await expect(page.locator(MORE)).toBeAttached();
});

const holds = (page: Page, expression: string) =>
  expect.poll(() => page.evaluate(`Boolean(${expression})`)).toBe(true);

const clickText = (page: Page, text: string) =>
  page
    .locator('button')
    .filter({ hasText: new RegExp(`^${text}$`) })
    .click();

const item = (page: Page, key: string) => page.locator(`[data-key="${key}"]`);

const focusedText = (page: Page, text: string) => expect(page.locator(':focus')).toHaveText(text);

const focusedKey = (page: Page, key: string) =>
  expect(page.locator(':focus')).toHaveAttribute('data-key', key);

const moreFocused = (page: Page) => expect(page.locator(MORE)).toBeFocused();

const dialogs = (page: Page) => page.locator('[role="alertdialog"], [role="dialog"]');

const atWidth = (page: Page, width: number, height = 900) =>
  page.setViewportSize({ width, height });

const openMenu = async (page: Page) => {
  await page.locator(MORE).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeAttached();
  // Settled, not expanded: at some window sizes a sheet rests just short of its full detent.
  await holds(
    page,
    `!document.querySelector('.bottom-sheet-overlay') || (!!document.querySelector('.bottom-sheet-overlay:not([data-entering])') && document.querySelector('.bottom-sheet').getBoundingClientRect().bottom <= innerHeight + 1)`,
  );
};

const captureToolbar = async (page: Page, name: string) => {
  const directory = process.env.TOOLBAR_SCREENSHOT_DIR;

  if (directory) await page.screenshot({ path: `${directory}/${name}.png` });
};

const menuItems = (page: Page, selector = '[role="menuitem"]') =>
  page.evaluate(
    (items) => Array.from(document.querySelectorAll(items), (entry) => entry.textContent.trim()),
    selector,
  );

const checkRemovalConfirmation = async (page: Page) => {
  await page.keyboard.press('End');
  await focusedText(page, 'Remove');
  await page.keyboard.press('Enter');
  await expect(dialogs(page)).not.toHaveCount(0);
  await expect(page.locator('body')).toContainText('Its artifacts are deleted.');
  await backendCaughtUp(page);
  expect(requests.some((request) => request.startsWith('POST'))).toBe(false);
  expect(
    await page.evaluate(`(() => {
      const dialog = document.querySelector('.confirm-modal');
      const bounds = dialog.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth && dialog.scrollWidth <= dialog.clientWidth;
    })()`),
  ).toBe(true);
  await focusedText(page, 'Cancel');
  await clickText(page, 'Cancel');
  await expect(dialogs(page)).toHaveCount(0);
  await moreFocused(page);
};

const checkProjectListLayout = async (page: Page) => {
  await expect(page.locator('.bottom-sheet')).toHaveCount(1);
  await expect(page.locator('.run-actions-popover')).toHaveCount(0);
  await expect(page.getByRole('menuitem')).toHaveCount(60);
  await holds(
    page,
    `document.querySelector('.bottom-sheet').getBoundingClientRect().bottom <= innerHeight + 1`,
  );
  expect(
    await page.evaluate(`(() => {
      const sheet = document.querySelector('.bottom-sheet');
      const content = document.querySelector('.bottom-sheet-content');
      const rect = sheet.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight + 1
        && content.scrollHeight > content.clientHeight && content.scrollWidth <= content.clientWidth;
    })()`),
  ).toBe(true);
};

const checkMenuGroups = async (page: Page, width: number) => {
  expect(await menuItems(page, '[role="menuitem"], [role="menuitemradio"]')).toEqual(
    width > 760
      ? ['Fork to Pi', 'Continue as chat', 'Archive', 'Remove']
      : [
          'Search',
          'View diff',
          'Browse code',
          'Open in editor',
          'Fork to Pi',
          'Focus conversation',
          'Continue as chat',
          'Archive',
          'ManualPause after each stage',
          'AutoContinue until blocked',
          'Remove',
        ],
  );
  expect(
    await item(page, 'remove').evaluate((remove) =>
      remove.previousElementSibling?.getAttribute('role'),
    ),
  ).toBe('separator');
  expect(
    await page.evaluate(`(() => {
      const separators = Array.from(document.querySelectorAll('.run-actions-menu [role="separator"]'));
      return separators.length === ${width > 760 ? 2 : 5} && separators.every(separator =>
        separator.previousElementSibling && separator.nextElementSibling
        && separator.previousElementSibling.getAttribute('role') !== 'separator'
        && separator.nextElementSibling.getAttribute('role') !== 'separator');
    })()`),
  ).toBe(true);
};

test('keeps removal last, keyboard-accessible and confirmed on desktop and mobile', async ({
  page,
}) => {
  for (const width of [1440, 390, 320]) {
    await atWidth(page, width);
    await holds(
      page,
      `(getComputedStyle(document.querySelector('.run-toolbar-desktop')).display !== 'none') === ${width > 760}`,
    );
    await page.emulateMedia({
      reducedMotion: width === 320 ? 'no-preference' : 'reduce',
    });
    await openMenu(page);
    await expect(page.locator('.bottom-sheet')).toHaveCount(width <= 760 ? 1 : 0);
    await expect(page.locator('.run-actions-popover')).toHaveCount(width > 760 ? 1 : 0);
    await checkMenuGroups(page, width);
    await checkRemovalConfirmation(page);
  }
});

test.describe('on a touch screen', () => {
  // Tapped, as on a phone: a mouse left resting where it clicked would hover a project as the list
  // opens under it, and focus it.
  test.use({ hasTouch: true });

  test('drills into long project lists within one mobile sheet and returns without moving', async ({
    page,
  }) => {
    const projects = page.locator('[role="menu"][aria-label="Projects"]');

    await clickText(page, 'Chat with projects');

    for (const width of [390, 320]) {
      await atWidth(page, width, 740);
      await page.emulateMedia({
        reducedMotion: width === 320 ? 'no-preference' : 'reduce',
      });
      await openMenu(page);
      await item(page, 'move-to-project').tap();
      await expect(projects).toBeAttached();
      await checkProjectListLayout(page);
      await focusedText(page, 'Back');
      await page.keyboard.press('Enter');
      await expect(page.locator('[role="menu"][aria-label="Conversation actions"]')).toBeAttached();
      await backendCaughtUp(page);
      expect(requests).toEqual([]);
      await focusedKey(page, 'move-to-project');
      await page.keyboard.press('Enter');
      await expect(projects).toBeAttached();
      await page.keyboard.press('Escape');
      await expect(page.locator('.bottom-sheet')).toHaveCount(0);
      await moreFocused(page);
    }

    await openMenu(page);
    await expect(item(page, 'move-to-project')).toBeAttached();
    await item(page, 'move-to-project').tap();
    await expect(projects).toBeAttached();
    await focusedText(page, 'Back');
    await page.keyboard.press('Tab');
    await page.keyboard.press('End');
    await focusedKey(page, '/fixture/project-59');
    await page.keyboard.press('Enter');
    await expect(page.locator('.bottom-sheet')).toHaveCount(0);
    // The request is counted as it arrives and its body a moment later.
    await expect.poll(() => payloads.at(-1)).toEqual({ folder: '/fixture/project-59' });
    expect(requests.some((request) => request.endsWith('/move-to-project'))).toBe(true);
  });
});

test('keeps the desktop project submenu anchored beside conversation actions', async ({ page }) => {
  const projects = page.locator('[role="menu"][aria-label="Projects"]');

  await clickText(page, 'Chat with projects');
  await openMenu(page);
  await item(page, 'move-to-project').focus();
  await page.keyboard.press('ArrowRight');
  await expect(projects).toBeAttached();
  await expect(page.locator('.run-actions-popover')).toHaveCount(2);
  await expect(page.locator('.bottom-sheet')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(projects).toHaveCount(0);
  await backendCaughtUp(page);
  expect(requests).toEqual([]);
  await page.keyboard.press('Escape');
});

test('keeps workflow mode selection keyboard accessible in a mobile sheet', async ({ page }) => {
  await atWidth(page, 320, 740);
  await openMenu(page);
  await expect(item(page, 'manual')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowUp');
  await focusedKey(page, 'auto');
  await page.keyboard.press('Enter');
  await expect(page.locator('.bottom-sheet')).toHaveCount(0);
  await moreFocused(page);
  await expect.poll(() => payloads.at(-1)).toEqual({ mode: 'auto' });
  expect(requests.some((request) => request.endsWith('/mode'))).toBe(true);
});

test('opens the Pi fork dialog from More', async ({ page }) => {
  await openMenu(page);
  await item(page, 'fork').click();
  await expect(page.locator('.pi-fork-dialog')).toBeAttached();
  await expect(page.locator('body')).toContainText(
    'Copy the current conversation into the Pi CLI.',
  );
  await page.getByLabel('Close Pi fork', { exact: true }).click();
  await expect(page.locator('.pi-fork-dialog')).toHaveCount(0);
  await moreFocused(page);
});

test('confirms local task deletion and limits chat actions without workflow modes', async ({
  page,
}) => {
  await clickText(page, 'Local task');
  await openMenu(page);
  expect((await menuItems(page)).at(-1)).toBe('Delete local task');
  await item(page, 'delete-local-task').click();
  await expect(page.locator('body')).toContainText('Delete local task?');
  await expect(page.locator('body')).toContainText('Running work stops; the worktree is kept.');
  await backendCaughtUp(page);
  expect(requests.some((request) => request.startsWith('DELETE'))).toBe(false);
  await clickText(page, 'Cancel');
  await expect(dialogs(page)).toHaveCount(0);
  await moreFocused(page);
  await clickText(page, 'Chat');
  await openMenu(page);
  expect(await menuItems(page)).toEqual(['Add to board', 'Archive', 'Rename', 'Remove']);
  await expect(page.getByRole('menuitemradio')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await moreFocused(page);
});

// Opens over the conversation's title, as wide as it, on the whole name so typing replaces it.
const renameBoxOpen = (page: Page) =>
  holds(
    page,
    `(() => {
    const input = document.querySelector('.rename-chat-box input');
    const box = document.querySelector('.rename-chat-box').getBoundingClientRect();
    const title = document.querySelector('[data-run-title]').getBoundingClientRect();
    return document.activeElement === input && input.selectionStart === 0 &&
      input.selectionEnd === input.value.length && box.bottom <= title.top &&
      box.width >= Math.min(Math.max(320, title.width), innerWidth - 32) - 1 &&
      document.querySelector('.rename-chat-hint').textContent === 'Enter to rename, Esc to cancel';
  })()`,
  );

const openRename = async (page: Page) => {
  await openMenu(page);
  await item(page, 'rename').click();
  await renameBoxOpen(page);
};

const renameClosed = (page: Page) => expect(page.locator('.rename-chat-box')).toHaveCount(0);

const titleRequests = () => requests.filter((request) => request.endsWith('/title'));

test('renames a chat from More over its title, and Enter saves the trimmed name', async ({
  page,
}) => {
  await clickText(page, 'Chat');
  await openRename(page);
  // No Cancel or Save, only the popover's hidden Dismiss for screen readers.
  expect(
    await page.evaluate(
      `[...document.querySelectorAll('.rename-chat-box button')].some((button) => button.textContent.trim())`,
    ),
  ).toBe(false);
  await page.keyboard.insertText('  Footer plan  ');
  await page.keyboard.press('Enter');
  await renameClosed(page);
  await expect.poll(() => payloads.at(-1)).toEqual({ title: 'Footer plan' });
  expect(titleRequests()).toHaveLength(1);
  await moreFocused(page);
});

test('cancels a chat rename with Escape, a click away, or no change', async ({ page }) => {
  await clickText(page, 'Chat');
  await openRename(page);
  await page.keyboard.insertText('Not this');
  await page.keyboard.press('Escape');
  await renameClosed(page);
  await moreFocused(page);

  await openRename(page);
  await page.mouse.click(5, 700);
  await renameClosed(page);

  // An unchanged or blank name closes without saving.
  await openRename(page);
  await page.keyboard.press('Enter');
  await renameClosed(page);
  await openRename(page);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await renameClosed(page);
  await backendCaughtUp(page);
  expect(titleRequests()).toHaveLength(0);
});

// Phones keep only the details and More, with no groups left to divide.
const toolbarGroups = (width: number) => {
  if (width <= 760) return 0;

  return width > 900 ? 2 : 1;
};

const checkResponsiveActions = async (page: Page, width: number) => {
  const expanded = width > 900;

  await expect(item(page, 'diff')).toHaveCount(expanded ? 0 : 1);
  await expect(item(page, 'manual')).toHaveCount(expanded ? 0 : 1);
  await expect(item(page, 'focus')).toHaveCount(width <= 760 ? 1 : 0);
  await expect(item(page, 'details')).toHaveCount(0);
  expect(
    await page.evaluate(`(() => {
      const actions = ['View diff', 'Browse code', 'Open in editor', 'Focus conversation', 'Run details'];
      const elements = Array.from(document.querySelectorAll('.run-toolbar button, [role="menuitem"]'))
        .filter(element => element.getClientRects().length);
      return actions.map(label => elements.filter(element => (element.getAttribute('aria-label') || element.textContent.trim()).replace('Open run details', 'Run details') === label).length);
    })()`),
  ).toEqual([1, 1, 1, 1, 1]);
  await holds(page, 'document.documentElement.scrollWidth <= innerWidth');
  expect(
    await page.evaluate(`(() => {
      const groups = Array.from(document.querySelectorAll('.run-toolbar-group')).filter(element => element.getClientRects().length);
      return groups.length === ${toolbarGroups(width)} && groups.every(group => {
        const divider = getComputedStyle(group, '::after');
        const bounds = group.getBoundingClientRect();
        const next = group.nextElementSibling.getBoundingClientRect();
        return divider.width === '1px' && divider.height === '20px' && divider.backgroundColor !== 'rgba(0, 0, 0, 0)'
          && bounds.right <= next.left && bounds.height >= 20;
      });
    })()`),
  ).toBe(true);
};

test('moves only hidden actions into More across viewport and conversation widths', async ({
  page,
}) => {
  for (const width of [1440, 1000, 900, 390, 320]) {
    await atWidth(page, width);
    await openMenu(page);
    await checkResponsiveActions(page, width);
    await captureToolbar(page, `toolbar-${width}-more`);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await captureToolbar(page, `toolbar-${width}`);
  }
});

test('keeps hidden actions reachable and keyboard focus stable during conversation resizing', async ({
  page,
}) => {
  const panelWidth = (width: string) =>
    page.locator('.conversation-panel').evaluate((panel: HTMLElement, value) => {
      panel.style.width = value;
    }, width);

  await clickText(page, 'Narrow conversation');
  await openMenu(page);
  await expect(item(page, 'diff')).toBeAttached();
  await expect(item(page, 'focus')).toHaveCount(0);
  await expect(item(page, 'manual')).toHaveCount(1);
  await captureToolbar(page, 'toolbar-desktop-collapsed-more');
  await page.keyboard.press('Escape');
  await clickText(page, 'Expand conversation');
  await openMenu(page);
  await expect(item(page, 'diff')).toHaveCount(0);
  await expect(item(page, 'manual')).toHaveCount(0);
  await item(page, 'fork').focus();
  await panelWidth('700px');
  await expect(item(page, 'diff')).toBeAttached();
  await expect(item(page, 'manual')).toHaveCount(1);
  await focusedKey(page, 'fork');
  await panelWidth('100%');
  await expect(item(page, 'diff')).toHaveCount(0);
  await expect(item(page, 'manual')).toHaveCount(0);
});

test('restores More focus after a narrow-screen diff and invokes hidden layout actions', async ({
  page,
}) => {
  await atWidth(page, 320, 740);
  await openMenu(page);
  await item(page, 'diff').focus();
  await focusedKey(page, 'diff');
  await page.keyboard.press('Enter');
  await expect(page.locator('.diff-dialog')).toBeAttached();
  await page.getByLabel('Close diff', { exact: true }).click();
  await expect(page.locator('.diff-dialog')).toHaveCount(0);
  await moreFocused(page);
  await openMenu(page);
  await item(page, 'focus').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-toolbar-action="focus"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await moreFocused(page);
});

test('archives the conversation from More', async ({ page }) => {
  await openMenu(page);
  await item(page, 'archive').click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect.poll(() => requests).toContain('POST /api/conversations/archive');
  expect(payloads.at(-1)).toMatchObject({ archived: true });
});

test('brings back an archived conversation the dashboard no longer lists', async ({ page }) => {
  await clickText(page, 'Archived');
  await openMenu(page);
  await expect(item(page, 'archive')).toHaveText('Unarchive');
  await item(page, 'archive').click();
  await expect.poll(() => payloads.length).toBeGreaterThan(0);
  expect(payloads.at(-1)).toMatchObject({ archived: false });
});
