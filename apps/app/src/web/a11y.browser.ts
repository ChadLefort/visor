import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import { todo } from '@visor/shared/todos/todo.fixture';
import {
  animationsDone,
  expect,
  fakeBackend,
  sheetSettled,
  test,
} from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';
import { themeCss } from '@visor/ui/themes/css';

import { DEMO_JIRA_BOARD } from '~/demo/jira-boards';

import { gitBackend } from './git/git-backend.fixture';
import { jiraBackend } from './jira/jira-backend.fixture';
import { openSettings } from './settings/settings-layout.fixture';
import { todosBackend } from './todos/todos-backend.fixture';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const ACCEPTED = [
  {
    rule: 'label-content-name-mismatch',
    within: '[role="menuitem"]:has(> .avatar-initials)',
    why: "A person's initials stand in for their photo beside the name that labels the item.",
  },
  {
    rule: 'label-content-name-mismatch',
    within: 'file-tree-container',
    why: '@pierre/trees labels each row with its file name and draws its Git status beside it.',
  },
  {
    rule: 'scrollable-region-focusable',
    within: '.command-palette-list',
    why: 'The search field keeps focus and moves through the results, scrolling them into view.',
  },
];

const accepted = (page: Page, rule: string, path: string[]) =>
  page.evaluate(
    ({ path, selectors }) => {
      let root: Document | ShadowRoot = document;

      for (const part of path) {
        const element: Element | null = root.querySelector(part);

        if (!element) return false;

        if (selectors.some((selector) => element.matches(selector))) return true;

        root = element.shadowRoot ?? root;
      }

      return false;
    },
    { path, selectors: ACCEPTED.filter((each) => each.rule === rule).map(({ within }) => within) },
  );

const violations = async (page: Page, build = (axe: AxeBuilder) => axe.withTags(WCAG)) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await animationsDone(page.locator('body'));

  const found = [];

  for (const { id, impact, nodes } of (await build(new AxeBuilder({ page })).analyze())
    .violations) {
    if (impact !== 'serious' && impact !== 'critical') continue;

    const targets = [];

    for (const { target, html } of nodes) {
      const path = target.flat();

      if (!(await accepted(page, id, path))) targets.push(`${path.join(' >> ')} ${html}`);
    }

    if (targets.length) found.push({ id, targets });
  }

  return found;
};

const openTodos = async (page: Page, openFixture: OpenFixture, search = '') => {
  await fakeBackend(page, todosBackend().handleRequest);
  await openFixture(new URL('./todos/Todos.fixture.tsx', import.meta.url), { search });
  await expect(page.locator('.todo-row').first()).toBeVisible();
};

const openToolBatch = async (page: Page, openFixture: OpenFixture) => {
  await openFixture(new URL('./conversation/tools/ToolBatch.fixture.tsx', import.meta.url));
  await expect(page.locator('.tool-batch').first()).toBeVisible();
};

const gitPanel = (page: Page) => page.getByRole('complementary', { name: 'Git' });

const openGit = async (page: Page, openFixture: OpenFixture) => {
  await fakeBackend(page, gitBackend().handle);
  await openFixture(new URL('./git/GitPanel.fixture.tsx', import.meta.url));
  await expect(gitPanel(page)).toBeVisible();
};

const openAssignee = async (page: Page, openFixture: OpenFixture) => {
  await openFixture(new URL('./panels/ChoiceMenus.fixture.tsx', import.meta.url));
  await page.getByRole('button', { name: 'Assignee: Unassigned. Change assignee' }).click();
  await expect(page.getByRole('menu', { name: 'Assignee' })).toBeVisible();
};

const openBoardSelect = async (page: Page, openFixture: OpenFixture) => {
  await openSettings(
    page,
    openFixture,
    '/settings/jira',
    jiraBackend({ jiraBoard: DEMO_JIRA_BOARD }).handleRequest,
  );
  await page.locator('[data-setting-id="jira.defaultBoard"] .select-trigger').click();
  await expect(page.getByRole('listbox')).toBeVisible();
};

test.use({ reducedMotion: 'reduce' });

test.describe('no serious or critical WCAG problems', () => {
  test('in a conversation with a reply running through tool calls', async ({
    page,
    openFixture,
  }) => {
    await openToolBatch(page, openFixture);
    expect(await violations(page)).toEqual([]);
  });

  test('in a new chat with the status line', async ({ page, openFixture }) => {
    await fakeBackend(page, (request) =>
      new URL(request.url).pathname === '/api/events'
        ? new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } })
        : Response.json({ error: 'No live APIs in this fixture' }, { status: 503 }),
    );
    await openFixture(new URL('./chats/NewChat.fixture.tsx', import.meta.url), {
      search: '?usage',
    });
    await expect(page.locator('.runtime-quota')).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });

  test('in the Git view', async ({ page, openFixture }) => {
    await openGit(page, openFixture);
    expect(await violations(page)).toEqual([]);
  });

  test('in a confirm dialog', async ({ page, openFixture }) => {
    await openGit(page, openFixture);
    await gitPanel(page).getByRole('button', { name: 'As a list' }).click();
    await page.getByRole('row', { name: 'index.html' }).hover();
    await page.getByRole('button', { name: 'Discard changes to index.html' }).click();
    await expect(page.getByRole('alertdialog', { name: 'Discard changes?' })).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });

  test('in the Todos details', async ({ page, openFixture }) => {
    await openTodos(page, openFixture, `?todo=${todo.id}`);
    await expect(page.locator('.item-modal')).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });

  test('in the command palette', async ({ page, openFixture }) => {
    await openFixture(new URL('./commands/CommandPalette.fixture.tsx', import.meta.url));
    await page.locator('main > button').click();
    await expect(page.getByRole('listbox', { name: 'Search results' })).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });

  test('in Settings with a Select open', async ({ page, openFixture }) => {
    await openBoardSelect(page, openFixture);
    expect(await violations(page)).toEqual([]);
  });

  test('in an open menu', async ({ page, openFixture }) => {
    await openAssignee(page, openFixture);
    expect(await violations(page)).toEqual([]);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test('in a bottom sheet', async ({ page, openFixture }) => {
      await openAssignee(page, openFixture);
      await sheetSettled(page);
      expect(await violations(page)).toEqual([]);
    });
  });
});

const contrastByTheme = async (page: Page) => {
  const sheet = await page.evaluateHandle(() => {
    const themed = new CSSStyleSheet();

    document.adoptedStyleSheets = [...document.adoptedStyleSheets, themed];

    return themed;
  });

  const found: Record<string, string[]> = {};

  for (const theme of BUILT_IN_THEMES) {
    await sheet.evaluate((themed, css) => themed.replaceSync(css), themeCss(theme));
    await expect
      .poll(() =>
        page.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue('--bg-solid'),
        ),
      )
      .toBe(theme.palette.bg);

    const failed = await violations(page, (axe) => axe.withRules(['color-contrast']));

    if (failed.length) found[theme.name] = failed.flatMap(({ targets }) => targets);
  }

  return found;
};

test.describe('readable text in every built-in theme', () => {
  test('in a conversation with tool calls', async ({ page, openFixture }) => {
    await openToolBatch(page, openFixture);
    expect(await contrastByTheme(page)).toEqual({});
  });

  test('in Todos', async ({ page, openFixture }) => {
    await openTodos(page, openFixture);
    expect(await contrastByTheme(page)).toEqual({});
  });

  test('in an open Select', async ({ page, openFixture }) => {
    await openBoardSelect(page, openFixture);
    await expect(page.locator('[role="option"][data-focused]')).toHaveCount(1);
    expect(await contrastByTheme(page)).toEqual({});
  });
});
