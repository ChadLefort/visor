import type { Page } from '@playwright/test';
import { expect, test, typeSequence } from '@visor/testing/browser.fixture';
import * as z from 'zod';

import { crowdingFrameButtons, drawFrameButtons } from '@/desktop/frame-buttons.fixture';

import {
  expectSettingsDocumentStill,
  openSettingsLayout,
  settingsScreenshot,
} from './settings-layout.fixture';

// Stays in Chrome: these check layout, scrolling, sizes, reloads and Vim keys, which need a real page.

const COLLAPSED = '.settings-nav[data-collapsed]';

// The first toggle on the page, as the Settings nav or the workspace rail has it.
const sidebarToggle = (page: Page) => page.locator('.sidebar-toggle').first();

const navigate = (page: Page, to: string) => page.evaluate(`router.navigate({ to: '${to}' })`);

const enableVim = (page: Page) => page.evaluate('setVimMode(true)');

const keybindRows = (page: Page) => page.locator('.keybind-row');

const filterKeys = (page: Page) => page.locator('[aria-label="Filter keys"]');

/** Reloads the page, which waits for the new page's own load event, then for `ready`. */
const reloadSettings = async (page: Page, ready: string) => {
  await page.reload();
  await expect(page.locator(ready).first()).toBeAttached();
};

test('Keyboard filtering keeps focus and phones keep page scrolling', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture);
  await expect.poll(() => keybindRows(page).count()).toBeGreaterThan(50);
  await filterKeys(page).focus();
  await page.keyboard.insertText('palette');
  await expect.poll(() => keybindRows(page).count()).toBeLessThan(10);
  await expect(filterKeys(page)).toBeFocused();
  await expect(filterKeys(page)).toHaveValue('palette');
  await expect(page.locator('.keybind-label').first()).toContainText('palette');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.settings-page')).toHaveCSS('overflow-y', 'auto');
  await expect(page.locator('.settings-nav')).toHaveCSS('display', 'none');
});

test('capture Settings layouts', async ({ page, openFixture }) => {
  test.skip(!process.env.SETTINGS_SCREENSHOTS, 'Set SETTINGS_SCREENSHOTS to capture them.');

  const phase = process.env.SETTINGS_SCREENSHOT_PHASE ?? 'after';

  await openSettingsLayout(page, openFixture);

  for (const section of ['keyboard', 'tools', 'projects']) {
    await navigate(page, `/settings/${section}`);
    await expect(
      page.locator('.keybind-groups, .capability-tree, .repository-list').first(),
    ).toBeAttached();

    for (const width of [1280, 1920, 2560]) {
      await page.setViewportSize({ width, height: 1400 });
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        document.querySelector('.settings-main')?.scrollTo(0, 0);
      });
      await settingsScreenshot(page, `${phase}-${section}-${width}`);

      if (section !== 'tools') continue;

      // Skills and MCP servers each have a tab of their own.
      for (const part of ['skills', 'mcp']) {
        await page.evaluate(`router.navigate({ href: '/settings/tools?part=${part}' })`);
        await expect(
          page.locator('.capability-tree, .settings-section-description').first(),
        ).toBeAttached();
        await settingsScreenshot(page, `${phase}-${part}-${width}`);
      }

      await navigate(page, '/settings/tools');
      await expect(page.locator('.capability-tree').first()).toBeAttached();
    }
  }
});

test('long Settings content scrolls without moving the Mac nav or document', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'tools', 1920, 1000);
  // The Tools tab's one long list.
  await expect(page.locator('.capability-tree')).toHaveCount(1);

  const navTop = () =>
    page.locator('.settings-nav').evaluate((nav) => nav.getBoundingClientRect().top);

  const top = await navTop();

  await page.locator('.settings-main').evaluate((main) => main.scrollTo(0, 100000));
  await page.evaluate(() => window.scrollTo(0, 100000));
  expect(await page.locator('.settings-main').evaluate((main) => main.scrollTop)).toBeGreaterThan(
    0,
  );
  expect(await navTop()).toBe(top);
  await expectSettingsDocumentStill(page);

  const backgrounds = await page.evaluate(() => {
    const probe = document.createElement('div');

    probe.style.background = 'var(--bg)';
    document.body.append(probe);

    const surface = getComputedStyle(probe).backgroundColor;

    probe.remove();

    return [document.documentElement, document.body, document.getElementById('root')].map(
      (element) => !!element && getComputedStyle(element).backgroundColor === surface,
    );
  });

  expect(backgrounds).toEqual([true, true, true]);
  await page.locator('.settings-nav-groups').evaluate((groups) => groups.scrollTo(0, 100000));
  expect(
    await page.locator('.settings-search').evaluate((search) => search.getBoundingClientRect().top),
  ).toBeGreaterThanOrEqual(48);
  await settingsScreenshot(page, 'after-tools-scrolled-1920x1000');
});

const documentBackgrounds = (page: Page) =>
  page.evaluate(() =>
    [document.documentElement, document.body, document.getElementById('root')].map(
      (element) => element && getComputedStyle(element).backgroundColor,
    ),
  );

test('translucent Settings keeps the workspace document backgrounds', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'editor');
  await navigate(page, '/chat');
  await expect(page.locator('.fixture-workspace')).toBeAttached();
  await page.evaluate('changeWindowLook({ opacity: 0.5, blur: 20 })');

  const workspace = await documentBackgrounds(page);

  expect(workspace).toEqual([expect.any(String), 'rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
  await navigate(page, '/settings/editor');
  await expect(page.locator('.settings-section-page')).toBeAttached();
  expect(await documentBackgrounds(page)).toEqual(workspace);
  await reloadSettings(page, '.settings-section-page');
  await page.evaluate('changeWindowLook({ opacity: 0.5, blur: 20 })');
  expect(await documentBackgrounds(page)).toEqual(workspace);
});

test('Settings sidebar toggles with Mod+E, Vim Space e and the Mac menu', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'editor');
  await sidebarToggle(page).click();
  await expect(page.locator(COLLAPSED)).toBeAttached();
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.locator(COLLAPSED)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.locator(COLLAPSED)).toBeAttached();

  await enableVim(page);
  await sidebarToggle(page).focus();
  await typeSequence(page, ' e');
  await expect(page.locator(COLLAPSED)).toHaveCount(0);
  await page.evaluate(`menu.pick({ command: 'sidebar' })`);
  await expect(page.locator(COLLAPSED)).toBeAttached();
  await navigate(page, '/chat');
  await expect(page.locator('.fixture-workspace')).toBeAttached();
  await page.keyboard.press('ControlOrMeta+e');
  await expect(sidebarToggle(page)).toHaveAttribute('aria-expanded', 'false');
  await navigate(page, '/settings/editor');
  await expect(page.locator('.settings-nav')).toBeAttached();
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.locator(COLLAPSED)).toBeAttached();
});

const headingBoxes = (page: Page) =>
  Promise.all(
    [
      page.locator('[aria-label="Back to Visor"]'),
      page.locator('.settings-nav .sidebar-toggle'),
    ].map(async (control) => {
      const box = await control.boundingBox();

      if (!box) throw new Error('A heading control has no box.');

      return { top: box.y, left: box.x, width: box.width, height: box.height };
    }),
  );

test('Settings heading buttons start below the Mac window buttons, expanded or collapsed', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'editor', 1280, 800);

  const [back, toggle] = await headingBoxes(page);

  expect(back?.top).toBeGreaterThanOrEqual(56);
  expect(back).toMatchObject({ top: toggle?.top, width: toggle?.width, height: toggle?.height });

  await sidebarToggle(page).click();
  await expect(page.locator(COLLAPSED)).toBeAttached();

  const [railBack, railToggle] = await headingBoxes(page);

  expect(railBack?.top).toBe(back?.top);
  expect(railToggle?.top).toBeGreaterThan((railBack?.top ?? 0) + (railBack?.height ?? 0));
  expect(railBack?.left).toBe(railToggle?.left);
  await settingsScreenshot(page, 'after-desktop-rail');

  // A browser has no window buttons to clear.
  await page.evaluate(() => document.documentElement.removeAttribute('data-desktop-frame'));
  expect((await headingBoxes(page))[0]?.top).toBeLessThan(48);
});

// The window's top left corner: its buttons, the rail and the start of the section beside it.
const CORNER = { x: 0, y: 0, width: 480, height: 240 };

const showTheme = async (page: Page, theme: string) => {
  const background = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg'));

  const before = await background();

  await page.evaluate(
    `queryClient.setQueryData(['dashboard'], (saved) => saved && { ...saved, appearance: { theme: '${theme}', custom: [] } })`,
  );
  await expect.poll(background).not.toBe(before);
};

test("Settings' rail, expanded or collapsed, leaves the Mac window buttons clear", async ({
  page,
  openFixture,
}) => {
  const phase = process.env.SETTINGS_SCREENSHOT_PHASE ?? 'after';

  // The Mac app's usual window. Settings leaves the buttons where the window starts them.
  await openSettingsLayout(page, openFixture, 'editor', 1440, 960);
  await drawFrameButtons(page, 'heading');
  expect(await crowdingFrameButtons(page.locator('.settings-page'), 'heading')).toEqual([]);
  await settingsScreenshot(page, `${phase}-expanded-dark`, CORNER);

  await sidebarToggle(page).click();
  await expect(page.locator(COLLAPSED)).toBeAttached();
  // The rail narrows with a short animation.
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== 'running'),
  );
  await settingsScreenshot(page, `${phase}-collapsed-dark`, CORNER);
  await showTheme(page, 'github-light');
  await settingsScreenshot(page, `${phase}-collapsed-light`, CORNER);
  expect(await crowdingFrameButtons(page.locator('.settings-page'), 'heading')).toEqual([]);

  // A browser has no window buttons, so the rail keeps its narrow width.
  await page.evaluate(() => document.documentElement.removeAttribute('data-desktop-frame'));
  expect(await sidebarWidth(page)).toBe(60);
});

test('reloading Settings reveals its navigation and keeps the workspace sidebar collapsed', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture);
  await navigate(page, '/chat');
  await expect(page.locator('.fixture-workspace')).toBeAttached();
  await sidebarToggle(page).click();
  await expect(sidebarToggle(page)).toHaveAttribute('aria-expanded', 'false');
  await reloadSettings(page, '.settings-page');
  await expect(page.locator(COLLAPSED)).toHaveCount(0);
  await navigate(page, '/chat');
  await expect(sidebarToggle(page)).toHaveAttribute('aria-expanded', 'false');
});

const LayoutSchema = z.object({
  state: z.object({ sidebarWidths: z.object({ navigation: z.number() }) }),
});

const AppearanceSchema = z.object({
  sidebarWidths: z.object({ navigation: z.number() }).optional(),
});

const sidebarWidth = (page: Page) =>
  page.locator('.settings-sidebar').evaluate((sidebar) => {
    if (!(sidebar instanceof HTMLElement)) throw new Error('The sidebar is not an element.');

    return sidebar.offsetWidth;
  });

const resizeBy = async (page: Page, distance: number) => {
  const box = await page.locator('.sidebar-resize').boundingBox();

  if (!box) throw new Error('The resize handle has no box.');

  const point = { x: box.x + box.width - 4, y: box.y + 200 };

  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + distance, point.y);
  await page.mouse.up();
};

const savedWidths = async (page: Page) => {
  // What this browser keeps, and what the backend keeps for every window.
  const [stored, appearance] = await Promise.all([
    page.evaluate(() => localStorage.getItem('visor:layout:preferences')),
    page.evaluate(async () => {
      const response = await fetch('/fixture-appearance');

      if (!response.ok) throw new Error(`The fixture's appearance answered ${response.status}.`);

      return response.json();
    }),
  ]);

  return [
    LayoutSchema.parse(JSON.parse(stored ?? 'null')).state.sidebarWidths.navigation,
    AppearanceSchema.parse(appearance).sidebarWidths?.navigation,
  ];
};

const checkResizeKeys = async (page: Page) => {
  await page.locator('.sidebar-resize').focus();
  await page.keyboard.press('Home');
  await expect.poll(() => sidebarWidth(page)).toBe(220);
  await page.keyboard.press('End');
  await expect.poll(() => sidebarWidth(page)).toBe(480);
};

test('Settings shares sidebar resize, limits, collapse and persisted width', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'editor');
  await expect(page.locator('.sidebar-resize')).toHaveAttribute('aria-valuenow', '320');
  await resizeBy(page, 80);
  await expect.poll(() => sidebarWidth(page)).toBe(400);
  await expect.poll(() => savedWidths(page)).toEqual([400, 400]);
  await page.reload();
  await expect.poll(() => sidebarWidth(page)).toBe(400);
  await expect(page.locator('.settings-section-page')).toBeAttached();

  const centered = await page.evaluate(() => {
    const pane = document.querySelector('.settings-main')?.getBoundingClientRect();
    const content = document.querySelector('.settings-section-page')?.getBoundingClientRect();

    return (
      !!pane && !!content && Math.abs(content.left - pane.left - (pane.right - content.right)) <= 1
    );
  });

  expect(centered).toBe(true);
  await sidebarToggle(page).click();
  // The Mac app's rail, as wide as its window buttons.
  await expect.poll(() => sidebarWidth(page)).toBe(94);
  await expect(page.locator('.sidebar-resize')).toHaveCSS('display', 'none');
  await page.reload();
  await expect.poll(() => sidebarWidth(page)).toBe(400);
  await checkResizeKeys(page);
  await enableVim(page);
  await page.locator('.settings-rows a').first().focus();
  await page.keyboard.press('j');
  await expect(page.locator(':focus')).toContainText('Appearance');
  await page.keyboard.press('k');
  await expect(page.locator(':focus')).toContainText('Account');
  await expectSettingsDocumentStill(page);
});

const scrollingBoxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.settings-main, .settings-main *')]
      .filter(
        (element) =>
          /auto|scroll/.test(getComputedStyle(element).overflowY) &&
          element.scrollHeight > element.clientHeight + 1,
      )
      .map((element) => element.className),
  );

const focusedRow = (page: Page) =>
  page.evaluate(() => {
    const rows = [...document.querySelectorAll('.keybind-row')];

    return { index: rows.indexOf(document.activeElement ?? document.body), count: rows.length };
  });

const toolbarTop = (page: Page) =>
  page
    .locator('.settings-panel-toolbar')
    .evaluate((toolbar) => toolbar.getBoundingClientRect().top);

const listGap = (page: Page) =>
  page
    .locator('.keybind-groups')
    .evaluate((list) => innerHeight - list.getBoundingClientRect().bottom);

const checkKeyboardLayout = async (page: Page) => {
  const layout = await page.evaluate(() => {
    const box = (selector: string) => {
      const found = document.querySelector(selector);

      if (!found) throw new Error(`No ${selector}.`);

      return found.getBoundingClientRect();
    };

    return {
      bottom: innerHeight - box('.keybind-groups').bottom,
      width: box('.settings-section-page').width - box('.settings-panel').width,
    };
  });

  expect(layout.bottom).toBeGreaterThanOrEqual(0);
  expect(layout.bottom).toBeLessThanOrEqual(32);
  expect(layout.width).toBe(0);
  await expect(page.locator('[aria-label^="Expand "]')).toHaveCount(0);
  expect(await scrollingBoxes(page)).toEqual(['keybind-groups']);
};

const checkVimRows = async (page: Page) => {
  const top = await toolbarTop(page);

  await enableVim(page);
  await page.locator('.keybind-row button').first().focus();
  await page.keyboard.press('j');
  await expect.poll(async () => (await focusedRow(page)).index).toBe(1);
  await page.keyboard.press('k');
  await expect.poll(async () => (await focusedRow(page)).index).toBe(0);
  await page.keyboard.press('Shift+G');
  await expect
    .poll(async () => {
      const { index, count } = await focusedRow(page);

      return index === count - 1;
    })
    .toBe(true);
  expect(await page.locator('.keybind-groups').evaluate((list) => list.scrollTop)).toBeGreaterThan(
    0,
  );
  expect(await toolbarTop(page)).toBe(top);
  expect(await page.locator('.settings-main').evaluate((main) => main.scrollTop)).toBe(0);
  await expectSettingsDocumentStill(page);

  await page.keyboard.press('Control+k');
  await expect(page.locator('.settings-panel-toolbar :focus')).toBeAttached();
  await expect(filterKeys(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Control+j');
  await expect(page.locator('.keybind-groups :focus')).toBeAttached();
};

test('Keyboard fills the viewport with one scrolling list and keeps Vim rows', async ({
  page,
  openFixture,
}) => {
  await openSettingsLayout(page, openFixture, 'keyboard', 1920, 1200);
  await expect.poll(() => keybindRows(page).count()).toBeGreaterThan(50);
  await checkKeyboardLayout(page);
  await checkVimRows(page);

  await filterKeys(page).focus();
  await page.keyboard.insertText('palette');
  await expect.poll(() => keybindRows(page).count()).toBeLessThan(10);
  await expect(filterKeys(page)).toHaveValue('palette');
  expect(await listGap(page)).toBeLessThanOrEqual(32);

  await page.setViewportSize({ width: 390, height: 844 });
  await filterKeys(page).selectText();
  await page.keyboard.insertText(' ');
  await expect.poll(() => keybindRows(page).count()).toBeGreaterThan(50);
  await page
    .locator('.keybind-row:last-child')
    .first()
    .evaluate((row) => row.scrollIntoView());
  expect(
    await page.locator('.settings-page').evaluate((settings) => settings.scrollTop),
  ).toBeGreaterThan(0);
  expect(
    await page
      .locator('.keybind-groups')
      .evaluate((list) => list.scrollHeight === list.clientHeight),
  ).toBe(true);
  await expectSettingsDocumentStill(page);
});

// Each section's lists and their rows.
for (const [section, list, row] of [
  ['tools', '.capability-tree', '[role="row"]'],
  ['projects', '.settings-panel > ul', 'li'],
] as const) {
  test(`${section} lists use the content pane without inner scroll boxes`, async ({
    page,
    openFixture,
  }) => {
    await openSettingsLayout(page, openFixture, section, 1920, 1000);
    await expect.poll(() => page.locator(`${list} ${row}`).count()).toBeGreaterThanOrEqual(40);
    expect(await scrollingBoxes(page)).toEqual(['settings-main']);
    expect(
      await page
        .locator(list)
        .evaluateAll((lists) => lists.every((list) => list.scrollHeight === list.clientHeight)),
    ).toBe(true);
    await page.locator('.settings-main').evaluate((main) => main.scrollTo(0, 100000));
    await expectSettingsDocumentStill(page);
  });
}

test('opening Settings reveals its navigation after the workspace sidebar was collapsed', async ({
  page,
  openFixture,
}) => {
  const navContent = page.locator('.settings-nav-content');

  await openSettingsLayout(page, openFixture, 'editor');
  await navigate(page, '/chat');
  await expect(page.locator('.fixture-workspace')).toBeAttached();
  await sidebarToggle(page).click();
  await expect(sidebarToggle(page)).toHaveAttribute('aria-expanded', 'false');
  await navigate(page, '/settings/editor');
  await expect(page.locator('.settings-section-page')).toBeAttached();
  expect((await navContent.boundingBox())?.height).toBeGreaterThan(0);
  await sidebarToggle(page).click();
  await expect(page.locator(COLLAPSED)).toBeAttached();
  await navigate(page, '/chat');
  await expect(page.locator('.fixture-workspace')).toBeAttached();
  await navigate(page, '/settings/editor');
  await expect(page.locator('.settings-section-page')).toBeAttached();
  expect((await navContent.boundingBox())?.height).toBeGreaterThan(0);
});

test("the corner's tooltips open below the Mac window buttons", async ({ page, openFixture }) => {
  await openSettingsLayout(page, openFixture, 'editor');

  for (const [control, label] of [
    [page.locator('[aria-label="Back to Visor"]'), 'Back to Visor'],
    [page.locator('.settings-nav .sidebar-toggle'), 'Collapse sidebar'],
  ] as const) {
    const box = await control.boundingBox();

    if (!box) throw new Error(`${label} has no box.`);

    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    await page.mouse.move(600, 600);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await page.mouse.move(x - 4, y);
    await page.mouse.move(x, y);
    await expect(page.getByRole('tooltip')).toHaveText(label);

    const tooltip = await page
      .locator('.button-tooltip')
      .evaluate((element) => element.getBoundingClientRect().top);

    // The window buttons take the top 48px.
    expect(tooltip).toBeGreaterThan(y);
    expect(tooltip).toBeGreaterThanOrEqual(48);
  }

  await settingsScreenshot(page, 'after-corner-tooltip');
});
