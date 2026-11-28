import type { Page } from '@playwright/test';
import type { Capabilities } from '@visor/shared/capabilities';
import { offeredByVisor, TOOL_CATALOG } from '@visor/shared/tool-catalog';
import { expect, sheetSettled, test } from '@visor/testing/browser.fixture';

import { capabilitiesFixture } from './capabilities.fixture';
import { settingsFixture } from './fixtures.test-utils';
import {
  expectSectionStill,
  openHeldSection,
  openSettings,
  rememberCounts,
  settingsScreenshot,
} from './settings-layout.fixture';
import { fakeSettings } from './settings-server.fixture';

// The groups, menu, picking and switches are in CapabilitySettings.test.tsx; these need a layout.
// Settings are kept as the backend keeps them, with bash off, so a switch's save holds.
const openTools = async (
  page: Page,
  openFixture: Parameters<typeof openSettings>[1],
  fixture = capabilitiesFixture,
) => {
  const settings = fakeSettings({
    ...settingsFixture,
    settings: { ...settingsFixture.settings, disabledTools: ['bash'] },
  });

  await openSettings(page, openFixture, '/settings/tools', (request) =>
    new URL(request.url).pathname.endsWith('/capabilities')
      ? Response.json(fixture)
      : settings.handleRequest(request),
  );

  return settings;
};

const tools = (page: Page) => page.getByRole('treegrid', { name: 'Tools' });
const row = (page: Page, name: string) => tools(page).locator(`[role="row"][data-name="${name}"]`);
const detail = (page: Page) => page.locator('section.capability-detail');

// The focused row's name, or a group head's title.
const focusedRow = (page: Page) =>
  page.evaluate(
    () =>
      document.activeElement?.getAttribute('data-name') ??
      document.activeElement?.querySelector('.capability-group-title')?.textContent ??
      document.activeElement?.getAttribute('aria-label') ??
      null,
  );

test.describe('on a wide screen', () => {
  // Vim is off on narrow screens.
  test.use({ viewport: { width: 1280, height: 1400 } });

  test('the arrow keys move through rows across groups, and the switch is its own stop', async ({
    page,
    openFixture,
  }) => {
    await openTools(page, openFixture);
    await expect(row(page, 'cron_list')).toBeVisible();
    await row(page, 'memory').focus();

    // Down from the last row of one group reaches the next group's head, then its first row.
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => focusedRow(page)).toBe('Loaded on demand');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => focusedRow(page)).toBe('screen_open');

    // Enter opens it; Escape closes it and leaves focus on the row.
    await page.keyboard.press('Enter');
    await expect(detail(page).getByRole('heading', { name: 'screen_open' })).toBeVisible();
    await expect(detail(page)).toContainText('On demand, once an agent asks for it');
    await page.keyboard.press('Escape');
    await expect(detail(page)).toHaveCount(0);
    await expect.poll(() => focusedRow(page)).toBe('screen_open');

    // Right reaches the row's switch, whose Space switches it without opening the row.
    await page.keyboard.press('ArrowRight');
    await expect(row(page, 'screen_open').getByRole('switch')).toBeFocused();
    await page.keyboard.press(' ');
    await expect(row(page, 'screen_open').getByRole('switch')).not.toBeChecked();
    await expect(detail(page)).toHaveCount(0);

    // Space on a row opens it too, and the list narrows beside the panel.
    await row(page, 'read').focus();
    await page.keyboard.press(' ');
    await expect(detail(page).getByRole('heading', { name: 'read' })).toBeVisible();
    await expect(row(page, 'read').locator('.capability-row-brief')).toBeHidden();

    // Left on a group head folds it.
    await row(page, 'bash').focus();
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => focusedRow(page)).toBe('Sent with every chat');
    await page.keyboard.press('ArrowLeft');
    await expect(row(page, 'read')).toHaveCount(0);
  });

  test('with Vim, Ctrl+J and Ctrl+K reach the filter, the list and the panel, and j and k move', async ({
    page,
    openFixture,
  }) => {
    await openTools(page, openFixture);
    await expect(row(page, 'cron_list')).toBeVisible();
    await page.evaluate('setVimMode(true)');

    const filter = page.getByRole('searchbox', { name: 'Filter tools' });

    await filter.focus();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+j');
    await expect.poll(() => focusedRow(page)).toBe('Sent with every chat');

    for (const name of [
      'bash',
      'read',
      'stage_report',
      'memory',
      'Loaded on demand',
      'screen_open',
    ])
      await page.keyboard.press('j').then(() => expect.poll(() => focusedRow(page)).toBe(name));

    await page.keyboard.press('k');
    await expect.poll(() => focusedRow(page)).toBe('Loaded on demand');
    await page.keyboard.press('j');
    await page.keyboard.press('Enter');
    await expect(detail(page).getByRole('heading', { name: 'screen_open' })).toBeVisible();

    // The panel is a pane beside the list.
    await page.keyboard.press('Control+l');
    await expect
      .poll(() =>
        page.evaluate(() => Boolean(document.activeElement?.closest('.capability-detail'))),
      )
      .toBe(true);
    await page.keyboard.press('Control+h');
    await expect
      .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('.capability-tree'))))
      .toBe(true);

    await page.keyboard.press('Control+k');
    await expect(filter).toBeFocused();
  });

  test('the close button shuts the panel and hands focus back to the row', async ({
    page,
    openFixture,
  }) => {
    await openTools(page, openFixture);
    await row(page, 'stage_report').locator('.capability-row-name').click();
    await expect(detail(page)).toContainText('Always on: Visor needs it.');
    await detail(page).getByRole('button', { name: 'Close' }).click();
    await expect(detail(page)).toHaveCount(0);
    await expect(row(page, 'stage_report')).toBeFocused();
    await expect(row(page, 'stage_report').locator('.capability-row-brief')).toBeVisible();
  });
});

// The on demand tools last, where Visor's own are and where their bones put their group.
const onDemandLast: Capabilities = {
  ...capabilitiesFixture,
  tools: capabilitiesFixture.tools.toSorted((a, b) => Number(a.deferred) - Number(b.deferred)),
  mcpServers: [],
};

// Each tab's list while it loads: a head for each group and a bone for each row, or a line where
// no MCP servers will say so.
for (const [part, bones, loaded] of [
  ['', '[aria-label="Reading tools"] .capability-tree > *', 'Sent with every chat'],
  ['?part=skills', '[aria-label="Reading skills"] .capability-tree > *', 'Bundled with Visor'],
  ['?part=mcp', 'p[aria-label="Reading mcp servers"]', /^No servers in/],
] as const)
  test(`${part || 'Tools'} loads into its bones without a shift at 1440px`, async ({
    page,
    openFixture,
  }) => {
    await rememberCounts(page, {
      tools: 6,
      'tools:onDemand': 2,
      skills: 4,
      'skills:bundled': 2,
      mcpServers: 0,
    });

    const release = await openHeldSection(page, openFixture, `tools${part}`, (request) => {
      const { pathname } = new URL(request.url);

      if (pathname.endsWith('/capabilities')) return Response.json(onDemandLast);

      return pathname.endsWith('/mcp-clients') ? Response.json({ clients: [] }) : undefined;
    });

    await expect(page.locator(bones)).toHaveCount(
      part === '' ? 8 : part === '?part=skills' ? 6 : 1,
    );
    // Only the tab's own part shows.
    await expect(page.locator('.settings-group .settings-section')).toHaveCount(1);

    const rows = page.locator('.capability-tree > *');

    const tops = await rows.evaluateAll((items) =>
      items.map((item) => Math.round(item.getBoundingClientRect().top)),
    );

    await expectSectionStill(page, release, ['.page-tabs', '.settings-section', '.settings-panel']);
    await expect(page.getByText(loaded).first()).toBeVisible();
    expect(
      await rows.evaluateAll((items) =>
        items.map((item) => Math.round(item.getBoundingClientRect().top)),
      ),
    ).toEqual(tops);
  });

// Every tool Visor lists, as many as the owner has, so the rows are as long as his.
const visorTools: Capabilities = {
  ...capabilitiesFixture,
  tools: Object.entries(TOOL_CATALOG)
    .filter(([name]) => !offeredByVisor(name))
    .map(([name, info]) => ({
      name,
      description: `The ${name} tool, described at about the length a real one is. More here.`,
      required: 'required' in info && info.required,
      deferred: 'deferred' in info && info.deferred,
      tokens: 100,
    })),
};

// What a phone shows: how far the page runs sideways, and the controls under 44px tall.
const phoneLayout = (page: Page) =>
  page.evaluate(() => {
    const targets = [
      ...document.querySelectorAll(
        '.settings-panel :is([role="row"], .capability-row-switch, .capability-lock, .capability-menu-trigger, .settings-panel-filter)',
      ),
    ];

    return {
      sideways: document.documentElement.scrollWidth - innerWidth,
      small: targets
        .filter((target) => target.getBoundingClientRect().height < 44)
        .map((target) => target.className || target.getAttribute('role')),
      narrow: targets
        .filter(
          (target) =>
            target.matches('.capability-row-switch, .capability-menu-trigger') &&
            target.getBoundingClientRect().width < 44,
        )
        .map((target) => target.className),
    };
  });

test.describe('on a phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });

  test('rows open in place, targets are 44px and nothing runs sideways', async ({
    page,
    openFixture,
  }) => {
    await openTools(page, openFixture, visorTools);
    await expect(tools(page).locator('.capability-row')).toHaveCount(visorTools.tools.length);
    await page.evaluate(() => document.fonts.ready);

    // The menu is an icon button with a name, and opens as a sheet.
    const sheet = page.getByRole('dialog', { name: 'Show' });

    const choose = async (from: string, choice: string) => {
      await page.getByRole('button', { name: `Show tools: ${from}` }).click();
      await expect(sheet).toContainText('Applies to');
      await sheetSettled(page);
      await page.getByRole('menuitemradio', { name: new RegExp(`^${choice}`) }).click();
      await expect(sheet).toHaveCount(0);
    };

    await choose('All tools', 'General chats');
    await expect(row(page, 'read')).toHaveCount(0);
    await choose('General chats', 'General chats');
    await expect(page.getByRole('button', { name: 'Show tools: All tools' })).toBeVisible();

    const longest = visorTools.tools.toSorted((a, b) => b.name.length - a.name.length)[0];

    if (!longest) throw new Error('No tools.');

    await row(page, longest.name).locator('.capability-row-name').tap();
    await expect(row(page, longest.name).locator('.capability-inline-detail')).toContainText(
      'More here.',
    );
    await expect(detail(page)).toHaveCount(0);

    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });

      const layout = await phoneLayout(page);

      expect(layout.sideways, `${width}px`).toBeLessThanOrEqual(0);
      expect(layout.small, `${width}px`).toEqual([]);
      expect(layout.narrow, `${width}px`).toEqual([]);
    }

    // Tapping the switch saves without opening that row; tapping the open row again closes it.
    await row(page, 'read').locator('.capability-row-switch').tap();
    await expect(row(page, 'read').getByRole('switch')).not.toBeChecked();
    await expect(row(page, 'read').locator('.capability-inline-detail')).toHaveCount(0);
    await row(page, longest.name).locator('.capability-row-name').tap();
    await expect(row(page, longest.name).locator('.capability-inline-detail')).toHaveCount(0);
  });
});

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Tools, skills and MCP' }).getByRole('link', { name });

const shownLists = (page: Page) =>
  page
    .locator('.settings-group [role="treegrid"]')
    .evaluateAll((lists) => lists.map((list) => list.getAttribute('aria-label')));

const address = (page: Page) => page.evaluate('router.state.location.searchStr');

test('each tab shows only its part, with the folders under all three, and the address keeps it', async ({
  page,
  openFixture,
}) => {
  await openTools(page, openFixture);
  await expect(tools(page)).toBeVisible();
  expect(await shownLists(page)).toEqual(['Tools']);
  await expect(tab(page, 'Tools')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('textbox', { name: 'Skills directory' })).toHaveCount(0);
  await settingsScreenshot(page, 'tools-tabs');

  await tab(page, 'Skills').click();
  await expect(page.getByRole('treegrid', { name: 'Skills' })).toBeVisible();
  expect(await shownLists(page)).toEqual(['Skills']);
  expect(await address(page)).toBe('?part=skills');

  // Where skills are read from heads the Skills card, over the list it fills; agents' folder is on
  // Instructions and subagents.
  const skills = page.locator('[data-setting-id="disabledSkills"]');

  await expect(skills.getByRole('textbox', { name: 'Skills directory' })).toBeVisible();
  expect(
    await skills.evaluate(
      (card) =>
        (card.querySelector('[data-setting-id="skillsRoot"]')?.getBoundingClientRect().bottom ??
          0) <= (card.querySelector('[role="treegrid"]')?.getBoundingClientRect().top ?? 0),
    ),
  ).toBe(true);
  await expect(page.getByRole('textbox', { name: 'Agents directory' })).toHaveCount(0);
  await settingsScreenshot(page, 'tools-tabs-skills');

  await tab(page, 'MCP').click();
  await expect(page.getByRole('treegrid', { name: 'MCP servers' })).toBeVisible();
  expect(await shownLists(page)).toEqual(['MCP servers']);

  // Back goes to the tab before, and a link to a tab, as a reload or a shared one opens, shows it.
  await page.evaluate('router.history.back()');
  await expect(page.getByRole('treegrid', { name: 'Skills' })).toBeVisible();
  await openSettings(page, openFixture, '/settings/tools?part=mcp', (request) =>
    new URL(request.url).pathname.endsWith('/capabilities')
      ? Response.json(capabilitiesFixture)
      : fakeSettings(settingsFixture).handleRequest(request),
  );
  await expect(page.getByRole('treegrid', { name: 'MCP servers' })).toBeVisible();
  await expect(tab(page, 'MCP')).toHaveAttribute('aria-current', 'page');

  // With Vim, L and H pick the next and previous tab.
  await page.evaluate('setVimMode(true)');
  await tab(page, 'MCP').focus();
  await page.keyboard.press('Shift+H');
  await expect(page.getByRole('treegrid', { name: 'Skills' })).toBeVisible();
});

test('a setting found by search opens its tab and takes focus there', async ({
  page,
  openFixture,
}) => {
  await openTools(page, openFixture);
  await expect(tools(page)).toBeVisible();

  for (const [label, id] of [
    ['MCP servers', 'disabledMcpServers'],
    ['Skills', 'disabledSkills'],
    ['Skills directory', 'skillsRoot'],
    ['Web search', 'webSearchProvider'],
  ] as const) {
    await page.getByRole('searchbox', { name: 'Search settings' }).fill(label);
    await page
      .getByRole('region', { name: 'Search results' })
      .getByRole('link', { name: label, exact: true })
      .click();
    await expect(
      page.locator(`[data-setting-id="${id}"]:focus-within, [data-setting-id="${id}"]:focus`),
    ).toHaveCount(1);
  }

  await expect(tab(page, 'Tools')).toHaveAttribute('aria-current', 'page');
});

test('an unsaved skills folder keeps its edit across the tabs, and only leaving Settings asks', async ({
  page,
  openFixture,
}) => {
  await openTools(page, openFixture);
  await tab(page, 'Skills').click();

  const folder = page.getByRole('textbox', { name: 'Skills directory' });

  await folder.fill('/elsewhere/skills');
  await tab(page, 'Tools').click();
  await expect(tools(page)).toBeVisible();
  await expect(page.locator('.settings-leave-modal')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
  await tab(page, 'Skills').click();
  await expect(folder).toHaveValue('/elsewhere/skills');

  // Still unsaved, so leaving Settings asks, as it did before the tabs.
  await page.evaluate("void router.navigate({ to: '/chat' })");
  await expect(page.locator('.settings-leave-modal h2')).toHaveText('Leave Settings?');
});

test("when the lists can't be read, Skills directory is still there to put right, and search finds it", async ({
  page,
  openFixture,
}) => {
  const settings = fakeSettings(settingsFixture);

  await openSettings(page, openFixture, '/settings/tools', (request) =>
    new URL(request.url).pathname.endsWith('/capabilities')
      ? Response.json({ error: "Visor can't read /missing/skills" }, { status: 500 })
      : settings.handleRequest(request),
  );
  await expect(page.getByText("Visor can't read /missing/skills")).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search settings' }).fill('Skills directory');
  await page
    .getByRole('region', { name: 'Search results' })
    .getByRole('link', { name: 'Skills directory', exact: true })
    .click();
  await expect(page.getByRole('textbox', { name: 'Skills directory' })).toBeFocused();
  await expect(tab(page, 'Skills')).toHaveAttribute('aria-current', 'page');
});

test("a tab's search, menu choice and open row are as it left them after another tab", async ({
  page,
  openFixture,
}) => {
  await openTools(page, openFixture);

  const filter = page.getByRole('searchbox', { name: 'Filter tools' });

  await filter.fill('bash');
  await expect(row(page, 'read')).toHaveCount(0);
  await row(page, 'bash').locator('.capability-row-name').click();
  await expect(detail(page)).toBeVisible();

  await tab(page, 'Skills').click();
  await expect(page.getByRole('treegrid', { name: 'Skills' })).toBeVisible();
  await tab(page, 'Tools').click();
  await expect(filter).toHaveValue('bash');
  await expect(row(page, 'read')).toHaveCount(0);
  await expect(detail(page)).toBeVisible();
});
