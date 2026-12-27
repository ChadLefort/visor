import type { Page } from '@playwright/test';
import { AUTO_THEME, autoTheme, DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { SettingsSnapshot } from '@visor/shared/settings/settings';
import { expect, keepScreen, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { DEMO_JIRA_BOARD } from '~/demo/jira-boards';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { jiraBackend } from '~/web/jira/jira-backend.fixture';

import { settingsFixture } from './fixtures.test-utils';
import { openSettings } from './settings-layout.fixture';
import { fakeSettings } from './settings-server.fixture';

const settingsServer = () => {
  let snapshot: SettingsSnapshot = { ...settingsFixture, restartRequired: false };

  return async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings' && request.method === 'PUT') {
      const { settings } = (await request.json()) as Pick<SettingsSnapshot, 'settings'>;

      snapshot = { ...snapshot, settings, revision: snapshot.revision + 1 };

      return Response.json(snapshot);
    }

    if (pathname === '/api/settings') return Response.json(snapshot);

    return undefined;
  };
};

const open = (page: Page, openFixture: OpenFixture, at: string) =>
  openSettings(page, openFixture, at, settingsServer());

const OPUS = {
  provider: 'anthropic',
  id: 'claude-opus-5-5',
  name: 'Claude Opus 5.5',
  contextWindow: 200_000,
  thinkingLevels: ['off', 'high'],
};

test('an unavailable default model keeps its label and id beside the picker, with the notice under both', async ({
  page,
  openFixture,
}) => {
  // The owner's default is Opus, which Anthropic has refused.
  const snapshot: SettingsSnapshot = {
    ...settingsFixture,
    restartRequired: false,
    settings: { ...settingsFixture.settings, provider: OPUS.provider, model: OPUS.id },
  };

  const refused = {
    marks: [
      {
        provider: OPUS.provider,
        modelId: OPUS.id,
        kind: 'refused',
        reason: 'Anthropic refused it (subscription)',
        since: '2026-11-09T08:00:00.000Z',
      },
    ],
    fallbacks: [],
  };

  await openSettings(page, openFixture, '/settings/models', (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/models/available') {
      return Response.json({ models: [OPUS], workspace: { path: null, branch: null } });
    }

    if (pathname === '/api/settings') return Response.json(snapshot);
  });
  await page.evaluate(
    `queryClient.setQueryData(${JSON.stringify(DASHBOARD_KEY)}, (dashboard) => ({ ...dashboard, modelAvailability: ${JSON.stringify(refused)} }))`,
  );

  const field = page.locator('.settings-model-default');

  await expect(field.locator('.model-unavailable')).toContainText('Claude Opus 5.5 is unavailable');

  for (const width of [1280, 1920]) {
    await page.setViewportSize({ width, height: 1400 });

    const layout = await field.evaluate((element) => {
      const box = (selector: string) => {
        const found = element.querySelector(selector)?.getBoundingClientRect();

        if (!found) throw new Error(`No ${selector}.`);

        return found;
      };

      const label = box('.settings-model-label');
      const id = box('.settings-model-id');
      const notice = box('.model-unavailable');
      const field = element.getBoundingClientRect();

      return {
        labelOnOneLine: label.width > 80 && label.height < 30,
        idOnOneLine: id.height < 30,
        noticeSpans: notice.left <= field.left + 1 && notice.right >= field.right - 1,
        noticeBelow: notice.top >= id.bottom,
      };
    });

    expect(layout).toEqual({
      labelOnOneLine: true,
      idOnOneLine: true,
      noticeSpans: true,
      noticeBelow: true,
    });
  }
});

// The switch's input is hidden under its label, which is what a press lands on.
const firstSwitch = (page: Page) => page.locator('label:has([role="switch"])').first();

const pathname = (page: Page) => page.evaluate('router.state.location.pathname');

// Where Settings goes and what it saves is in Settings.test.tsx; these need Chrome's layout, drag,
// scrolling or a clock.

test.use({ viewport: { width: 1280, height: 1400 } });

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true });

  test('a phone lists the sections, opens one with a way back, and comes back to the list', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, '/settings');
    await expect(page.locator('.settings-nav-groups')).toBeAttached();
    expect(
      await page.evaluate('router.state.location.pathname + router.state.location.searchStr'),
    ).toBe('/settings');
    await expect(page.locator('.settings-main')).toHaveCSS('display', 'none');

    await page
      .locator('.settings-nav a')
      .filter({ hasText: /^\s*Notifications/ })
      .click();
    await expect.poll(() => pathname(page)).toBe('/settings/notifications');
    await expect(page.locator('.settings-nav')).toHaveCSS('display', 'none');
    await expect(page.getByRole('switch').first()).toBeAttached();

    await page.locator('a[aria-label="Back to Settings"]').click();
    await expect.poll(() => pathname(page)).toBe('/settings');
    await expect(page.locator('.settings-nav')).not.toHaveCSS('display', 'none');
  });

  test('phone Editor keeps its full-width card, stacked fields and back header', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, '/settings/editor');
    await firstSwitch(page).click();
    await expect(page.locator('.settings-languages')).toBeAttached();

    const layout = await page.evaluate(() => {
      const element = (selector: string) => {
        const found = document.querySelector(selector);

        if (!found) throw new Error(`No ${selector}.`);

        return found;
      };

      const box = (selector: string) => {
        const { x, width } = element(selector).getBoundingClientRect();

        return { x, width };
      };

      return {
        page: box('.settings-section-page'),
        card: box('.settings-section'),
        title: getComputedStyle(element('.settings-page-header h1')).fontSize,
        back: getComputedStyle(element('.settings-page-back')).display,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });

    // oxlint-disable-next-line visor/comments -- Playwright's Chrome hides scrollbars
    // Playwright's Chrome hides scrollbars, as a phone overlays them, so 390px leaves 16px gutters.
    expect(layout).toEqual({
      page: { x: 16, width: 358 },
      card: { x: 16, width: 358 },
      title: '22px',
      back: 'grid',
      overflow: false,
    });
  });

  test('phone Jira board selects fill the card like the other selects', async ({
    page,
    openFixture,
  }) => {
    const opened = { ...DEMO_JIRA_BOARD, id: 5, name: 'Core Ops', projectKeys: ['CORE'] };

    await openSettings(
      page,
      openFixture,
      '/settings/jira',
      jiraBackend({ jiraBoard: DEMO_JIRA_BOARD, jiraBoards: [opened] }).handleRequest,
    );

    for (const id of ['jira.defaultBoard', 'jira.mappedBoard']) {
      const select = page.locator(`[data-setting-id="${id}"]`);

      await expect(select.locator('.select-trigger')).toBeVisible();

      const widths = await select.evaluate((field) => ({
        trigger: field.querySelector('.select-trigger')?.getBoundingClientRect().width,
        card: (
          field.closest('.settings-section')?.querySelector('legend + p') ?? field
        ).getBoundingClientRect().width,
      }));

      expect(widths.trigger).toBe(widths.card);
    }
  });
});

const dragHandle = async (page: Page, row: string) => {
  const box = await page.locator(`[data-row="${row}"] [slot="drag"]`).boundingBox();

  if (!box) throw new Error(`The ${row} row has no handle.`);

  return { x: box.x + 8, y: box.y + box.height / 2 };
};

const drag = async (page: Page, source: string, target: string) => {
  const [from, to] = await Promise.all([dragHandle(page, source), dragHandle(page, target)]);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();

  for (const step of [0.2, 0.5, 0.8, 1]) {
    await page.mouse.move(from.x + (to.x - from.x) * step, from.y + (to.y - from.y) * step + 6);
  }

  await page.mouse.up();
};

const rows = (page: Page) =>
  page
    .locator('[data-row]')
    .evaluateAll((found) =>
      found.map((row) => (row instanceof HTMLElement ? row.dataset.row : undefined)).join(' '),
    );

const reorderRail = async (page: Page) => {
  await expect
    .poll(() => rows(page))
    .toBe(
      'chat bot divider-0 work todos calendar jira divider-1 code github divider-2 servers usage',
    );

  await drag(page, 'usage', 'bot');
  await expect(page.locator('[data-row]').nth(2)).toHaveAttribute('data-row', 'usage');
  expect((await rows(page)).split(' ').slice(0, 3)).toEqual(['chat', 'bot', 'usage']);

  await page.locator('[data-row="chat"]').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.locator('[data-row]').first()).toHaveAttribute('data-row', 'bot');
  await expect(page.locator('[data-row="chat"]')).toBeFocused();
};

const editDividers = async (page: Page) => {
  await page
    .locator('.reorder-actions button')
    .filter({ hasText: /^\s*Add divider/ })
    .click();
  await expect(page.locator('[data-row="divider-3"]')).toBeAttached();
  await page.locator('[data-row="divider-0"] [aria-label="Remove divider"]').click();
  await expect(page.locator('[data-row="divider-3"]')).toHaveCount(0);
};

test('Sidebar reorders the rail, edits dividers, and turns a feature off everywhere', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '/settings/sidebar');
  await expect(page.locator('[data-row="chat"]')).toBeAttached();
  await reorderRail(page);
  await editDividers(page);
  await expect(page.locator('.settings-save-status')).toHaveText('Unsaved: Rail order');
  await page
    .locator('.settings-save button')
    .filter({ hasText: /^\s*Save changes/ })
    .click();
  await expect(page.locator('.settings-save-status')).toHaveText(/^Saved/);

  await page.locator('label:has([aria-label="Show Calendar"])').click();

  await page.evaluate(`router.navigate({ to: '/calendar' })`);
  await expect(page.locator('.empty-state h2')).toHaveText('Turned off in Settings, Sidebar');

  const rail = await page
    .locator('.workspace-views button')
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')).join(' '));

  expect(rail.startsWith('Bot Chats Usage')).toBe(true);
  expect(rail).not.toContain('Calendar');

  await page.evaluate('openPaletteForTouch()');

  const options = page.locator('.command-palette-list [role="option"]');

  await expect(options.first()).toBeAttached();

  const listed = (await options.allTextContents()).join('|');

  expect(listed).toContain('Todos');
  expect(listed).not.toContain('Calendar');
});

const railLabels = (page: Page) =>
  page
    .locator('.workspace-views button')
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));

test('a Sidebar switch takes its view off the rail before the save answers, with no Save bar', async ({
  page,
  openFixture,
}) => {
  const settings = fakeSettings();

  await openSettings(page, openFixture, '/settings/sidebar', settings.handleRequest);
  settings.hold();
  await page.locator('label:has([aria-label="Show Calendar"])').click();
  await expect(page.getByRole('switch', { name: 'Show Calendar' })).not.toBeChecked();
  await expect.poll(() => settings.waiting()).toBe(1);
  await expect(page.locator('.settings-save')).toHaveCount(0);

  await page.evaluate(`router.navigate({ to: '/chat' })`);
  await expect(page.locator('.workspace-views button').first()).toBeAttached();
  expect(await railLabels(page)).not.toContain('Calendar');
  expect(await railLabels(page)).toContain('Todos');

  settings.release();
  await expect.poll(() => settings.snapshot().settings.sidebarOff).toEqual(['calendar']);
  expect(await railLabels(page)).not.toContain('Calendar');
});

test('on a page with both, a switch saves at once while a typed change waits for Save, then saves onto it', async ({
  page,
  openFixture,
}) => {
  const settings = fakeSettings();
  const status = page.locator('.settings-save-status');

  await openSettings(page, openFixture, '/settings/workflow', settings.handleRequest);

  const days = page.getByRole('textbox', { name: 'Keep bot chats' });

  await days.fill('7');
  await days.press('Tab');
  await expect(status).toHaveText('Unsaved: Keep bot chats');

  await page.locator('[data-setting-id="automaticRunsPaused"]').click();
  await expect.poll(() => settings.snapshot().settings.automaticRunsPaused).toBe(true);
  expect(settings.snapshot().settings.botChatRetentionDays).toBe(2);
  await expect(status).toHaveText('Unsaved: Keep bot chats');
  await expect(page.getByText('Settings changed elsewhere')).toHaveCount(0);

  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(status).toHaveText(/^Saved/);
  expect(settings.snapshot().settings).toMatchObject({
    automaticRunsPaused: true,
    botChatRetentionDays: 7,
  });
  expect(settings.saves.map(({ revision }) => revision)).toEqual([4, 5]);
});

for (const width of [1214, 1920, 2560]) {
  test(`section column fills the page to its cap, centered, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, '/settings/editor');
    await page.setViewportSize({ width, height: 1400 });
    await expect(page.locator('.settings-section-page .settings-section').first()).toBeAttached();

    const layout = await page.evaluate(() => {
      const main = document.querySelector('.settings-main')?.getBoundingClientRect();
      const section = document.querySelector('.settings-section-page')?.getBoundingClientRect();

      if (!main || !section) throw new Error('No section column.');

      return {
        width: section.width,
        left: section.left - main.left,
        right: main.right - section.right,
      };
    });

    // Beside the nav it takes the page less its 40px gutters, up to 1200px on a wide screen.
    expect(layout.width).toBe(width < 1400 ? width - 320 - 2 * 40 : 1200);
    expect(Math.abs(layout.left - layout.right)).toBeLessThanOrEqual(1);
  });
}

const headingSizes = (page: Page) =>
  page.evaluate(() => {
    const title = document.querySelector('.settings-page-header h1');

    if (!title) throw new Error('The section has no title.');

    const headings = [...document.querySelectorAll('.settings-page-body :is(legend,h2,h3)')];

    return {
      title: Number.parseFloat(getComputedStyle(title).fontSize),
      visible: title.getBoundingClientRect().height > 1,
      subsections: headings.map((heading) => Number.parseFloat(getComputedStyle(heading).fontSize)),
    };
  });

test('the first password is asked for under its heading, inside its card', async ({
  page,
  openFixture,
}) => {
  const answer = settingsServer();

  await openSettings(page, openFixture, '/settings/account', (request) =>
    new URL(request.url).pathname === '/api/auth/metadata'
      ? Response.json({ passwordConfigured: false, localTrust: 'enabled', authSource: 'local' })
      : answer(request),
  );

  const card = page.getByRole('group', { name: 'Password' });

  const look = () =>
    card.evaluate((element) => {
      const heading = element.querySelector('legend')?.getBoundingClientRect();
      const field = element.querySelector('[name=username] + *');
      const box = field?.getBoundingClientRect();

      return {
        under: heading && box && box.top >= heading.bottom,
        indent: heading && box && box.left - heading.left,
        line: field && getComputedStyle(field).borderTopWidth,
      };
    });

  await expect.poll(look).toEqual({ under: true, indent: 0, line: '0px' });
});

test('wide section titles lead a consistent subsection hierarchy', async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1920, height: 1400 });
  await open(page, openFixture, '/settings/editor');
  await expect(page.locator('.settings-section-page .settings-section').first()).toBeAttached();

  for (const section of ['editor', 'appearance', 'calendars', 'models', 'account']) {
    await page.evaluate(`router.navigate({ to: '/settings/${section}' })`);
    await expect.poll(() => pathname(page)).toBe(`/settings/${section}`);
    await expect(page.locator('.settings-section-page .settings-section').first()).toBeAttached();

    if (section === 'editor') {
      await firstSwitch(page).click();
      await expect(page.locator('.settings-languages')).toBeAttached();
    }

    const sizes = await headingSizes(page);

    expect(sizes.visible).toBe(true);
    expect(sizes.subsections.length).toBeGreaterThan(0);
    expect(new Set(sizes.subsections).size).toBe(1);

    for (const size of sizes.subsections) expect(sizes.title).toBeGreaterThan(size);
  }
});

test('waits for a delayed control past five seconds and reveals it', async ({
  page,
  openFixture,
}) => {
  await page.clock.install();
  await open(page, openFixture, '/settings/notifications?setting=fixture.delayed');
  await expect(page.locator('[data-setting-id="todoNotifications"]')).toBeAttached();
  await page.clock.runFor(6000);
  await page
    .locator('.settings-page-body')
    .evaluate((body) =>
      body.insertAdjacentHTML(
        'beforeend',
        '<details><summary>More</summary><div data-setting-id="fixture.delayed"><button>Loaded later</button></div></details>',
      ),
    );
  await expect(page.getByRole('button', { name: 'Loaded later' })).toBeFocused();
  expect(
    await page
      .locator('.settings-page-body details')
      .evaluate((details) => details instanceof HTMLDetailsElement && details.open),
  ).toBe(true);
});

test('scrolls to a setting with no control, then leaves focus alone', async ({
  page,
  openFixture,
}) => {
  const search = page.locator('.settings-search input');

  await page.clock.install();
  await open(page, openFixture, '/settings/notifications?setting=fixture.plain');
  await expect(page.locator('[data-setting-id="todoNotifications"]')).toBeAttached();
  await page
    .locator('.settings-page-body')
    .evaluate((body) =>
      body.insertAdjacentHTML(
        'beforeend',
        '<div style="height: 4000px"></div><p data-setting-id="fixture.plain">Only words here</p>',
      ),
    );
  await expect(page.locator('[data-setting-id="fixture.plain"]')).toBeInViewport({ ratio: 1 });

  await search.focus();
  await page
    .locator('[data-setting-id="fixture.plain"]')
    .evaluate((plain) => plain.insertAdjacentHTML('beforeend', '<button>Arrived later</button>'));
  await expect(page.getByRole('button', { name: 'Arrived later' })).toBeAttached();
  await page.clock.runFor(6000);
  await expect(search).toBeFocused();
});

test('Add project is styled when Settings is the first page opened', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '/settings/projects');
  await page.getByRole('button', { name: 'Add a project' }).click();

  const option = page.getByRole('button', { name: /Choose a repository/ });

  await expect(option).toBeVisible();
  await expect(option).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('.add-project-dialog ul')).toHaveCSS('list-style-type', 'none');
});

test('Instances divides its sync switches into rows, as the other sections do', async ({
  page,
  openFixture,
}) => {
  const self = 'https://visor-tower.example.com';

  const view = {
    linked: true,
    self,
    master: self,
    members: [{ url: self, name: 'Tower' }],
    sync: { todos: false, calendar: false },
  };

  await openSettings(page, openFixture, '/settings/instances', async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/link') return Response.json(view);

    if (pathname === '/api/link/backends') return Response.json([]);

    return settingsServer()(request);
  });

  const rows = page.locator('[data-setting-id^="instances.sync"]');

  await expect(rows).toHaveCount(2);

  for (const row of await rows.all()) await expect(row).toHaveCSS('border-top-style', 'solid');
});

type Handle = (request: Request) => Promise<Response | undefined> | Response | undefined;

const openThemed = async (
  page: Page,
  openFixture: OpenFixture,
  at: string,
  theme: string,
  handle: Handle = () => undefined,
) => {
  const settings = settingsServer();

  await openSettings(
    page,
    openFixture,
    at,
    async (request) => {
      if (new URL(request.url).pathname === '/fixture-appearance') {
        return Response.json({ theme, custom: [] });
      }

      return (await handle(request)) ?? settings(request);
    },
    true,
  );
  await expect(page.locator('.settings-section-page')).toBeAttached();
};

const LIGHT = 'github-light';

const portsCard = (page: Page) =>
  page.locator('.settings-section', { has: page.getByRole('group', { name: 'Port range' }) });

const expectPortRange = async (page: Page) => {
  const group = page.getByRole('group', { name: 'Port range' });
  const first = group.getByRole('textbox', { name: 'First port' });
  const last = group.getByRole('textbox', { name: 'Last port' });
  const [a, b] = await Promise.all([first.boundingBox(), last.boundingBox()]);

  if (!a || !b) throw new Error('A port field has no box.');

  expect(Math.abs(a.y - b.y)).toBeLessThan(1);
  expect(b.x - (a.x + a.width)).toBeLessThan(64);
  await expect(group.locator('.range-field-to')).toHaveText('to');
  await expect(group.locator('.range-field-summary')).toHaveText('1,000 ports');

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()?.width ?? 0,
  );

  await last.fill('55009');
  await expect(group.locator('.range-field-summary')).toHaveText('10 ports');

  await last.fill('');
  await last.press('Tab');
  await expect(group.getByRole('alert')).toHaveText(
    'Set the last port too, or clear both for the default range.',
  );
};

test('Ports keeps both ends of the range together, counts it and says what is missing', async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openThemed(page, openFixture, '/settings/advanced', LIGHT);
  await page.goto('about:blank');

  await openThemed(page, openFixture, '/settings/advanced', DEFAULT_APPEARANCE.theme);
  await expectPortRange(page);
});

test.describe('ports on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('Ports stays on one line on a phone, with touch-sized fields', async ({
    page,
    openFixture,
  }) => {
    await openThemed(page, openFixture, '/settings/advanced', DEFAULT_APPEARANCE.theme);
    await portsCard(page).scrollIntoViewIfNeeded();

    const box = await page.locator('.range-field .unit-number-group').first().boundingBox();

    expect(box?.height).toBeGreaterThanOrEqual(44);
    await expectPortRange(page);
  });
});

const keyRows = (page: Page) =>
  page.locator('.jira-key-projects > li').evaluateAll((rows) =>
    rows.map((row) => {
      const key = row.querySelector('.jira-key')?.getBoundingClientRect();
      const chips = row.querySelector('[role="group"]')?.getBoundingClientRect();
      const workflow = row.querySelector('.jira-key-workflow button')?.getBoundingClientRect();

      return {
        key: key && { left: key.left, center: key.top + key.height / 2 },
        chips: chips && { left: chips.left, center: chips.top + chips.height / 2 },
        workflow: workflow && {
          left: workflow.left,
          right: workflow.right,
          top: workflow.top,
          height: workflow.height,
        },
      };
    }),
  );

test("Jira keys line up in a column beside their projects, and a key's menu links another", async ({
  page,
  openFixture,
}) => {
  const jira = jiraBackend({
    jiraBoard: DEMO_JIRA_BOARD,
    jiraProjects: { TEST: ['/workspace/pi'] },
  });

  await openSettings(page, openFixture, '/settings/jira', jira.handleRequest);

  const test = page.getByRole('group', { name: 'TEST projects' });

  await expect(test.getByRole('button', { name: 'Remove link to Visor project' })).toBeVisible();

  const rows = await keyRows(page);
  const [first] = rows;

  expect(rows).toHaveLength(3);

  for (const { key, chips, workflow } of rows) {
    expect(key?.left).toBe(first?.key?.left);
    expect(chips?.left).toBe(first?.chips?.left);
    expect(Math.abs((key?.center ?? 0) - (chips?.center ?? 0))).toBeLessThanOrEqual(0.5);
    expect(workflow?.left).toBe(first?.workflow?.left);
    expect(workflow?.left).toBeGreaterThan(chips?.left ?? Infinity);
  }

  await expect(page.getByRole('button', { name: /Workflow for TEST tickets/ })).toContainText(
    'Default',
  );

  const gel = page.getByRole('group', { name: 'GEL projects' });

  await gel.getByRole('button', { name: 'Link a project to GEL' }).click();
  await page.getByRole('menuitem', { name: 'Visor project' }).click();
  await expect(gel.getByRole('button', { name: 'Remove link to Visor project' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 900 });

  const width = await page.evaluate(() => innerWidth);

  for (const { key, chips, workflow } of await keyRows(page)) {
    expect(chips?.left).toBe(key?.left);
    expect(chips?.center).toBeGreaterThan(key?.center ?? Infinity);
    expect(workflow?.left).toBeGreaterThanOrEqual(key?.left ?? Infinity);
    expect(workflow?.top).toBeGreaterThan(chips?.center ?? Infinity);
    expect(workflow?.right).toBeLessThanOrEqual(width);
    expect(workflow?.height).toBeGreaterThanOrEqual(44);
  }
});

const LONG_BOARD =
  'Platform reliability, incident follow-up and on-call handover board for every team across the whole quarter';

const jiraWithLongBoard = () => {
  const jira = jiraBackend({ jiraBoard: DEMO_JIRA_BOARD });

  return async (request: Request) => {
    const answer = await jira.handleRequest(request);

    if (new URL(request.url).pathname !== '/api/jira/boards' || !answer) return answer;

    const list = (await answer.json()) as { boards: { name: string }[] };
    const [, second] = list.boards;

    if (second) second.name = LONG_BOARD;

    return Response.json(list);
  };
};

const expectKeysAligned = async (page: Page) => {
  const keys = page.locator('[role="option"] .option-detail');

  await expect(keys.first()).toBeVisible();

  const boxes = await keys.evaluateAll((found) =>
    found.map((key) => ({
      right: Math.round(key.getBoundingClientRect().right),
      cut: key.scrollWidth > key.clientWidth,
    })),
  );

  expect(boxes.length).toBeGreaterThan(1);
  expect(new Set(boxes.map(({ right }) => right)).size).toBe(1);
  expect(boxes.some(({ cut }) => cut)).toBe(false);
};

const openBoardMenu = async (page: Page) => {
  const trigger = page.locator('[data-setting-id="jira.defaultBoard"] .select-trigger');

  await expect(trigger).toContainText('TEST Sprint board');
  await trigger.click();
  await expectKeysAligned(page);

  await page.getByRole('option', { name: new RegExp(LONG_BOARD) }).click();

  const key = trigger.locator('.option-detail');

  await expect(key).toBeVisible();
  expect(await key.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(
    await trigger
      .locator('.option-label')
      .evaluate((element) => element.scrollWidth > element.clientWidth),
  ).toBe(true);
};

test("a board's project key lines up at the end of every menu row and of the select", async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openThemed(
    page,
    openFixture,
    '/settings/jira',
    DEFAULT_APPEARANCE.theme,
    jiraWithLongBoard(),
  );
  await openBoardMenu(page);
});

test.describe('board keys on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("a board's project key lines up on a phone too", async ({ page, openFixture }) => {
    await openThemed(page, openFixture, '/settings/jira', LIGHT, jiraWithLongBoard());
    await openBoardMenu(page);
  });
});

const NAMED_CLI = {
  inUse: { source: 'own', path: '/Users/owner/.local/share/acme-visor/bin/visor' },
  capabilities: {
    status: 'ready',
    cli: { id: 'acme', name: 'Acme', version: '2.4.0' },
    capabilities: ['workspaces', 'deploy', 'environment-check', 'phone'],
    others: ['teleport'],
  },
};

const BUNDLED_CLI = {
  inUse: { source: 'bundled' },
  capabilities: {
    status: 'ready',
    cli: { id: 'default', name: 'Visor', version: '1.0.0' },
    capabilities: ['workspaces', 'environment-check'],
    others: [],
  },
};

const cliPanel = (page: Page) => page.getByRole('region', { name: 'Visor CLI' });

const openCli = async (page: Page, openFixture: OpenFixture, visor: unknown) => {
  await openThemed(page, openFixture, '/settings/projects', DEFAULT_APPEARANCE.theme, (request) =>
    new URL(request.url).pathname === '/api/tools'
      ? Response.json({ gh: true, cli: [], sandbox: false, visor })
      : undefined,
  );
  await expect(cliPanel(page)).toBeVisible();
  await cliPanel(page).scrollIntoViewIfNeeded();
};

const expectCliFits = async (page: Page) => {
  const [panel, about, offers] = await Promise.all([
    cliPanel(page).boundingBox(),
    cliPanel(page).locator('.cli-about').boundingBox(),
    cliPanel(page).getByRole('group', { name: 'Offers' }).boundingBox(),
  ]);

  if (!panel || !about || !offers) throw new Error('The CLI panel is missing a part.');

  expect(offers.x).toBeLessThan(about.x + 1);
  expect(offers.x + offers.width).toBeLessThanOrEqual(panel.x + panel.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()?.width ?? 0,
  );
};

test('the Visor CLI panel names the CLI and lists its offers by the text', async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCli(page, openFixture, NAMED_CLI);
  await expect(cliPanel(page).locator('.cli-name')).toHaveText('Acme');
  await expectCliFits(page);
  await page.goto('about:blank');
  await openCli(page, openFixture, BUNDLED_CLI);
});

test.describe('the Visor CLI panel on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('the Visor CLI panel stacks on a phone', async ({ page, openFixture }) => {
    await openCli(page, openFixture, NAMED_CLI);
    await expectCliFits(page);
    await page.goto('about:blank');
    await openCli(page, openFixture, BUNDLED_CLI);
  });
});

const drawnScheme = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);

const drawnBackground = (page: Page) =>
  page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--bg-solid').trim(),
  );

test('Auto turns with the system while the page is open, and a picked theme stays', async ({
  page,
  openFixture,
}) => {
  await openThemed(page, openFixture, '/settings/appearance', AUTO_THEME);

  const themes = page.getByRole('radiogroup', { name: 'Theme' });

  await expect(themes.getByRole('radio').first()).toBeChecked();
  await expect(themes.getByRole('radio', { name: /^Auto/ })).toBeChecked();
  await expect.poll(() => drawnBackground(page)).toBe(autoTheme('dark').palette.bg);

  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => drawnBackground(page)).toBe(autoTheme('light').palette.bg);
  await expect(page.getByRole('button', { name: 'New theme from GitHub Light' })).toBeVisible();
  await keepScreen(page, 'auto-light');

  await page.goto('about:blank');
  await openThemed(page, openFixture, '/settings/appearance', 'one-dark');
  await expect(themes.getByRole('radio', { name: 'One Dark' })).toBeChecked();
  await expect.poll(() => drawnScheme(page)).toBe('dark');
});
