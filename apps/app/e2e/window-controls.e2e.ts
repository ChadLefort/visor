import type { Page } from '@playwright/test';

import { hostCapabilities } from '~/desktop/bridge.fixture';
import { desktopInteractionPreload } from '~/desktop/interaction-preload';
import { WINDOW_CONTROLS } from '~/desktop/interactions';
import { windowControlsPreload } from '~/desktop/window-controls/controls-page';

import { expect, test, visit } from './demo.fixture';
import { chatPath, LOGIN_CHAT } from './visual/screen.fixture';

const TICKET = '/work/TEST-428';
const PULL = '/github/aperture/test-chambers/pull/124';

test.beforeEach(async ({ page, baseURL }) => {
  const url = String(baseURL);

  const bridge = desktopInteractionPreload(
    url,
    { home: 'home', switching: 'switching' },
    hostCapabilities({ windowControls: true, pane: false }),
    [{ name: 'Here', url }],
  );

  await page.addInitScript(
    `window.__electrobunSendToHost = () => {};${bridge};${windowControlsPreload({ token: 'controls' })}`,
  );
});

const underButtons = (page: Page) =>
  page.evaluate(({ width, height }) => {
    const found = new Set<string>();

    for (let x = innerWidth - width + 2; x < innerWidth; x += 4) {
      for (let y = 1; y < height; y += 3) {
        const [behind] = document
          .elementsFromPoint(x, y)
          .filter(({ localName }) => localName !== 'visor-window-controls');

        const text = Array.from(behind?.childNodes ?? []).some(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        );

        const control = behind?.closest('a, button, input, svg, img');

        if (behind && (text || control)) {
          found.add((control ?? behind).outerHTML.replace(/>.*/s, '>'));
        }
      }
    }

    return [...found];
  }, WINDOW_CONTROLS);

const press = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).first().click();

const openMessages = async (page: Page) => {
  await visit(page, await chatPath(page.request, LOGIN_CHAT));
  await expect(page.getByRole('button', { name: 'Checks, Failed' })).toBeVisible();
};

const readChat = async (page: Page) => {
  await visit(page, TICKET);
  await press(page, 'Focus conversation');
  await expect(page.locator('.zen-mode')).toBeVisible();
};

const readNarrowChat = async (page: Page) => {
  await visit(page, TICKET);
  await press(page, 'More conversation actions');
  await page.getByRole('menuitem', { name: 'Focus conversation' }).click();
  await expect(page.locator('.zen-mode')).toBeVisible();
};

const fillWithTerminal = async (page: Page) => {
  await visit(page, TICKET);
  await press(page, 'Show terminal');
  await press(page, 'Full screen terminal');
  await expect(page.locator('[data-terminal="full"]')).toBeVisible();
};

const fillWithGit = async (page: Page) => {
  await visit(page, TICKET);
  await press(page, 'More conversation actions');
  await page.getByRole('menuitem', { name: 'Git' }).click();
  await page.getByRole('treeitem', { name: 'login.ts' }).click();
  await expect(page.locator('.diff-overlay-expanded')).toBeVisible();
};

const fillWithPull = async (page: Page) => {
  await visit(page, `${PULL}?tab=files`);
  await press(page, 'Full screen');
  await expect(page.locator('.pull-panel-frame[data-expanded]')).toBeVisible();
};

const fillWithTodo = async (page: Page) => {
  await visit(page, '/todos');
  await page
    .getByRole('row', { name: 'Review the release notes' })
    .getByText('Review the release notes')
    .first()
    .click();
  await press(page, 'Focus todo');
  await expect(page.locator('.todo-modal-focus')).toBeVisible();
};

const openArtifact = async (page: Page) => {
  await openMessages(page);
  await page
    .getByRole('region', { name: 'Conversation messages' })
    .getByRole('button', { name: /Login redirect flow/ })
    .click();
  await expect(page.getByRole('dialog', { name: 'Login redirect flow' })).toBeVisible();
};

const splitPanes = async (page: Page) => {
  await openMessages(page);
  await press(page, 'New pane');
  await page.getByRole('option').nth(1).click();
  await expect(page.getByRole('group', { name: /pane 1 of 2$/ })).toBeVisible();
};

const fillWithPane = async (page: Page) => {
  await splitPanes(page);
  await page.locator('.pane-header').last().dblclick();
  await expect(page.getByRole('button', { name: 'Restore panes' }).first()).toBeVisible();
};

const scrollSettings = async (page: Page) => {
  await visit(page, '/settings/appearance');
  await page.locator('.settings-main').hover();
  await page.mouse.wheel(0, 420);
};

const show = (path: string) => (page: Page) => visit(page, path);

type View = [name: string, open: (page: Page) => Promise<unknown>];

const VIEWS: [size: string, viewport: { width: number; height: number }, views: View[]][] = [
  [
    'a wide window',
    { width: 1280, height: 800 },
    [
      ['Home', show('/')],
      ['a chat', show(TICKET)],
      ['a chat alone', readChat],
      ['the terminal', fillWithTerminal],
      ['Git', fillWithGit],
      ['a pull request', show(PULL)],
      ["a pull request's files", fillWithPull],
      ['a todo', fillWithTodo],
      ['an artifact', openArtifact],
      ['panes side by side', splitPanes],
      ['one pane of two', fillWithPane],
      ['Code', show('/code')],
      ['Settings', show('/settings/appearance')],
      ['Settings, scrolled', scrollSettings],
      ['an error', show('/github/aperture/test-chambers/pull/999')],
    ],
  ],
  [
    'a narrow window',
    { width: 820, height: 700 },
    [
      ['a chat', show(TICKET)],
      ['a chat alone', readNarrowChat],
    ],
  ],
  [
    'the narrowest window',
    { width: 560, height: 700 },
    [
      ['Home', show('/')],
      ['a chat', show(TICKET)],
      ['Settings', show('/settings')],
      ['Settings, scrolled', scrollSettings],
    ],
  ],
];

for (const [size, viewport, views] of VIEWS) {
  test.describe(size, () => {
    test.use({ viewport });

    for (const [name, open] of views) {
      test(`nothing in ${name} sits under the window's buttons`, async ({ page }) => {
        await open(page);
        await expect(page.locator('html[data-window-controls]')).toBeAttached();
        await expect(page.locator('.bone:visible'), 'the page has loaded').toHaveCount(0);
        await expect.poll(() => underButtons(page)).toEqual([]);
      });
    }
  });
}
