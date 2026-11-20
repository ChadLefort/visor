import { readDashboard, visit } from '../demo.fixture';
import { OUTSIDE_CONTAINER, VISUAL } from './capture.fixture';
import {
  capture,
  captureDialog,
  capturePart,
  chatPath,
  expect,
  homeSettled,
  linkPicker,
  LOGIN_CHAT,
  openLinkPicker,
  test,
} from './screen.fixture';

test.skip(!VISUAL, OUTSIDE_CONTAINER);

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  // Home is also the new chat composer.
  test('Home', async ({ page }) => {
    await visit(page, '/');
    await homeSettled(page);
    await capture(page, 'phone-home.png');
  });

  // A narrow phone, where the top bar still names the page.
  test('Home at 360 wide', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await visit(page, '/');
    await homeSettled(page);
    await capture(page, 'phone-360-home.png');
  });

  test('the navigation sheet', async ({ page }) => {
    await visit(page, '/');
    await page.getByRole('button', { name: 'Open navigation' }).tap();

    await expect(page.getByRole('navigation', { name: 'Workspace views' })).toBeVisible();
    await captureDialog(page, 'phone-navigation.png');
  });

  test('the Archive', async ({ page }) => {
    await visit(page, '/');
    await page.getByRole('button', { name: 'Open navigation' }).tap();
    await page.getByRole('button', { name: /^Archived/ }).tap();

    const archived = page.getByRole('grid', { name: 'Archived conversations' });

    await archived.scrollIntoViewIfNeeded();
    await expect(archived.getByText('Morning briefing')).toBeVisible();
    await captureDialog(page, 'phone-archive.png');
  });

  test('a chat', async ({ page }) => {
    const chat = (await readDashboard(page.request)).chats?.find(
      ({ summary }) => summary === 'Draft release notes from this week’s merged work.',
    );

    if (!chat) throw new Error('The demo has no release notes chat.');

    await visit(page, `/chat/${chat.key}`);

    await expect(
      page.getByRole('region', { name: 'Conversation messages' }).getByText('Saved carts'),
    ).toBeVisible();
    await capture(page, 'phone-chat.png');
  });

  // The composer's + holds attaching, linking, shell mode and the model, with the usage at its foot.
  test("a chat's + menu", async ({ page }) => {
    await visit(page, await chatPath(page.request, LOGIN_CHAT));
    await page.getByRole('button', { name: 'Message options' }).tap();
    await expect(page.getByRole('group', { name: 'Account usage' })).toBeVisible();
    await captureDialog(page, 'phone-chat-menu.png');
  });

  // Typing grows the field and shows one thin row of chips over it.
  test('a chat while typing', async ({ page }) => {
    await visit(page, await chatPath(page.request, LOGIN_CHAT));
    await page.getByRole('textbox', { name: 'Message Visor' }).tap();
    await page.keyboard.insertText('Yes, open it as a draft and link TEST-428.');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.insertText('Put the cookie change in its description.');
    await expect(page.getByRole('group', { name: 'Message settings' })).toBeVisible();
    await capture(page, 'phone-chat-typing.png');
  });

  // The header's "+ Link" picks in a sheet, its rows at a finger's size.
  test("a chat's link picker", async ({ page }) => {
    await visit(page, await chatPath(page.request, LOGIN_CHAT));
    await page.getByRole('button', { name: 'Open run details' }).tap();
    await openLinkPicker(page);
    await capturePart(linkPicker(page), 'phone-chat-link-picker.png');
  });

  test('a ticket in Development', async ({ page }) => {
    await visit(page, '/development/TEST-428');

    await expect(page.getByRole('button', { name: 'Start Branch' })).toBeVisible();
    await capture(page, 'phone-development-ticket.png');
  });

  test("a ticket's details", async ({ page }) => {
    await visit(page, '/development/TEST-428');
    await page.getByRole('button', { name: 'Open run details' }).tap();

    await expect(page.getByText('Ticket details', { exact: true })).toBeVisible();
    await captureDialog(page, 'phone-development-details.png');
  });

  for (const view of ['month', 'agenda'])
    test(`the Calendar's ${view}`, async ({ page }) => {
      // The demo's hourly cron runs at the minute the demo started, so its runs stay off the
      // calendar, as the filter on this device would leave them.
      await page.addInitScript(() =>
        localStorage.setItem(
          'visor:calendar:filter',
          JSON.stringify({ state: { kinds: ['run'], calendars: [], crons: [] }, version: 1 }),
        ),
      );
      await visit(page, `/calendar?view=${view}`);

      await expect(page.getByRole('radio', { name: view, exact: false })).toBeChecked();
      await expect(page.getByRole('button', { name: /^Mandatory fun go\/no-go/ })).toBeVisible();
      await capture(page, `phone-calendar-${view}.png`);
    });

  test('Todos', async ({ page }) => {
    await visit(page, '/todos');

    await expect(page.getByRole('grid', { name: 'Today' }).getByRole('row').first()).toBeVisible();
    await capture(page, 'phone-todos.png', [page.getByText(/^Next [A-Z][a-z]{2} \d/)]);
  });

  test('the Crons', async ({ page }) => {
    await visit(page, '/bot');

    await expect(page.getByRole('heading', { name: 'Morning briefing' })).toBeVisible();
    await capture(page, 'phone-crons.png', [page.getByText(/^Next [A-Z][a-z]{2} \d/)]);
  });

  test('the cron editor', async ({ page }) => {
    await visit(page, '/bot');
    await page.getByRole('button', { name: 'Edit Weekend dependency review' }).click();

    const dialog = page.getByRole('dialog');

    // Its name field takes focus, so on touch React Aria keeps the sheet hidden until the keyboard
    // that focus opens has come up, up to 600ms where none does.
    await expect(page.locator('.form-modal')).toHaveCSS('opacity', '1');
    await captureDialog(page, 'phone-cron-editor.png', [dialog.getByText(/visor-demo-/)]);
  });

  test("the Code view's file tree", async ({ page, demo }) => {
    await visit(page, `/code?${new URLSearchParams({ folder: demo.repository })}`);

    await expect(page.getByRole('treeitem', { name: 'chambers.html' })).toBeVisible();
    await capture(page, 'phone-code-tree.png');
  });

  test('a file in the Code view', async ({ page, demo }) => {
    await visit(
      page,
      `/code?${new URLSearchParams({ folder: demo.repository, file: 'src/chambers.ts' })}`,
    );

    await expect(page.getByRole('textbox', { name: 'Contents of src/chambers.ts' })).toContainText(
      'chamberStatus',
    );
    await capture(page, 'phone-code-file.png');
  });

  test('Projects', async ({ page }) => {
    await visit(page, '/projects');

    await expect(page.getByRole('button', { name: 'Add a project' })).toBeVisible();
    await capture(page, 'phone-projects.png');
  });

  test('Jira', async ({ page }) => {
    await visit(page, '/jira');

    await expect(
      page.getByRole('grid', { name: 'To Do issues' }).getByRole('row').first(),
    ).toBeVisible();
    await capture(page, 'phone-jira.png');
  });

  test('a Jira issue', async ({ page }) => {
    await visit(page, '/jira/TEST-421');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Send a welcome email after onboarding' }),
    ).toBeVisible();
    await capture(page, 'phone-jira-issue.png');
  });

  test('GitHub', async ({ page }) => {
    await visit(page, '/github');

    await expect(
      page.getByRole('link', { name: /Show saved carts on the account page/ }),
    ).toBeVisible();
    await capture(page, 'phone-github.png');
  });

  test('a pull request', async ({ page }) => {
    await visit(page, '/github/aperture/test-chambers/pull/124');

    await expect(
      page.getByRole('heading', { level: 1, name: /^Show saved carts on the account page/ }),
    ).toBeVisible();
    await capture(page, 'phone-github-pull.png');
  });

  test('Settings', async ({ page }) => {
    await visit(page, '/settings');

    await expect(page.getByRole('link', { name: 'Account' })).toBeVisible();
    await capture(page, 'phone-settings.png');
  });

  // Each with the choice it opens on.
  for (const [section, choice] of [
    ['appearance', 'One Dark'],
    ['models', '1 hour'],
    ['workflow', 'Manual'],
  ] as const)
    test(`Settings, ${section}`, async ({ page }) => {
      await visit(page, `/settings/${section}`);

      await expect(page.getByRole('radio', { name: choice })).toBeChecked();
      await capture(page, `phone-settings-${section}.png`);
    });

  test('the command palette', async ({ page }) => {
    await visit(page, '/');
    await page.getByRole('button', { name: 'Command palette' }).tap();

    await expect(page.getByLabel('Search Visor')).toBeVisible();
    await captureDialog(page, 'phone-command-palette.png');
  });
});
