// Stays in Chrome, but for the desktop folder picker: it proves phone sheets, anchored popovers'
// geometry, native focus and an artifact page loading in its frame.
import type { Page } from '@playwright/test';
import { expect, fakeBackend, sheetSettled, test } from '@visor/testing/browser.fixture';

import { dashboard, task } from '@/web/local-tasks/test-fixtures';

type FixtureState = {
  refreshes: number;
  additions: number;
  removals: number;
  dispatches: number;
  failAdd: boolean;
  failArtifact: boolean;
  pageLoads: number;
};

// Like an agent's report: no viewport tag and a picture embedded as a data: URL.
const ARTIFACT_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Page</title></head><body><h1>Report</h1><img alt="Screenshot" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="><p>${'Text '.repeat(2000)}</p></body></html>`;

const ARTIFACT_PATH = '/api/tickets/chat-1/artifacts/page';

const artifactRequest = (request: Request, state: FixtureState) => {
  const url = new URL(request.url);

  if (url.pathname === ARTIFACT_PATH) {
    if (state.failArtifact)
      return Response.json({ error: 'Visor is restarting.' }, { status: 503 });

    return new Response(ARTIFACT_PAGE, { headers: { 'Content-Type': 'text/html' } });
  }

  if (url.pathname.startsWith('/api/tickets/chat-1/artifacts/')) return new Response('# Report');
};

const instanceRequest = (url: URL, state: FixtureState) => {
  if (url.pathname === '/api/instances/status') {
    if (url.searchParams.has('url')) return Response.json({ online: true });

    state.refreshes++;

    return Response.json({
      'https://online.example.com': true,
      'https://offline.example.com': false,
    });
  }

  if (url.pathname === '/api/link/sign-in')
    return Response.json({ url: 'https://online.example.com/' });

  if (url.pathname === '/api/link/now')
    return Response.json(
      ['online', 'offline'].map((name) => ({
        instance: { url: `https://${name}.example.com`, name },
        items: [],
        error: `${name} didn't say what it has on.`,
      })),
    );
};

const projectRequest = (url: URL, state: FixtureState) => {
  if (url.pathname === '/api/dashboard')
    return Response.json({ ...dashboard, projects: [{ name: 'Site', path: '/repos/site' }] });

  if (url.pathname === '/api/projects') {
    state.additions++;

    return state.failAdd
      ? Response.json({ error: 'Could not add project' }, { status: 503 })
      : Response.json({ ok: true });
  }

  if (url.pathname === '/api/projects/remove') {
    state.removals++;

    return Response.json({ ok: true });
  }
};

const deploymentRequest = (url: URL, state: FixtureState) => {
  if (url.pathname === '/api/deploy/options')
    // The whole answer, as the server's schema fills it in.
    return Response.json({
      repo: 'owner/repo',
      tags: ['v2', 'v1'],
      envs: ['qa'],
      apps: ['api'],
      production: [],
      kinds: {},
    });

  if (url.pathname === '/api/deploy/runs') return Response.json([]);

  if (url.pathname === '/api/deploy/dispatch') {
    state.dispatches++;

    return new Response(null, { status: 403 });
  }
};

// PROJ-1's workflow from In Progress reaches In Review and Done, and no other status on the board.
const jiraRequest = (url: URL) => {
  if (url.pathname === '/api/jira/issues/PROJ-1/transitions')
    return Response.json([
      { id: '21', name: 'Send to review', status: 'In Review' },
      { id: '31', name: 'Close', status: 'Done' },
    ]);
};

type Open = (entry: URL, options: { search: string }) => Promise<void>;

const fixture = async (
  page: Page,
  openFixture: Open,
  mode = 'instances',
  width = 390,
  overrides: Partial<FixtureState> = {},
) => {
  const state = {
    refreshes: 0,
    additions: 0,
    removals: 0,
    dispatches: 0,
    failAdd: true,
    failArtifact: false,
    pageLoads: 0,
    ...overrides,
  };

  await fakeBackend(page, (request) => {
    const url = new URL(request.url);

    return (
      instanceRequest(url, state) ??
      projectRequest(url, state) ??
      deploymentRequest(url, state) ??
      jiraRequest(url) ??
      artifactRequest(request, state)
    );
  });
  // The page loads the frame counts, answered: the fake backend never sees Chrome's Sec-Fetch-Dest.
  page.on('response', (response) => {
    const request = response.request();

    if (
      response.ok() &&
      request.frame() !== page.mainFrame() &&
      new URL(request.url()).pathname === ARTIFACT_PATH
    )
      state.pageLoads++;
  });
  await page.setViewportSize({ width, height: 844 });
  await openFixture(new URL('./InstanceSwitcher.fixture.tsx', import.meta.url), {
    search: `?mode=${mode}`,
  });

  return state;
};

const sheetClosed = (page: Page) => expect(page.locator('.bottom-sheet')).toHaveCount(0);

const menuAction = (page: Page, text: string) =>
  page
    .locator('[role^="menuitem"]')
    .filter({ hasText: new RegExp(`^\\s*${text}\\s*$`) })
    .click();

const versionLabelFits = (page: Page) =>
  page.locator('[role=menuitemradio][data-key="2"] [slot=label]').evaluate((label) => {
    const marker = label.previousElementSibling?.getBoundingClientRect();
    const text = label.getBoundingClientRect();
    const heading = label.closest('.bottom-sheet')?.querySelector('h2')?.getBoundingClientRect();

    if (!marker) return false;

    if (heading)
      return text.width > 80 && text.right <= marker.left && Math.abs(text.left - heading.left) < 1;

    return text.width > 80 && text.left >= marker.right;
  });

// An offline device may only be stale, so it stays there to choose and try again.
const checkOfflineInstanceChoosable = async (page: Page) => {
  for (const label of [PROBLEM_LABEL, 'Offline, Offline'])
    await expect(
      page.locator(`[aria-label="${label}"]:not([aria-disabled="true"])`),
    ).toBeAttached();
};

const openFolders = async (page: Page) => {
  await page.locator('.code-folder-trigger').click();
  await sheetSettled(page);
};

// Wider than the short trigger it opens from, and still lined up with it.
const menuFitsItsTrigger = (page: Page) =>
  page.evaluate(() => {
    const menu = document.querySelector('.run-actions-popover')?.getBoundingClientRect();
    const trigger = document.querySelector('.instance-switcher')?.getBoundingClientRect();

    return !!menu && !!trigger && menu.width >= 240 && Math.abs(menu.left - trigger.left) <= 16;
  });

const output = (page: Page) => page.locator('output');

// The online one answers but couldn't say what it has on.
const PROBLEM = "online didn't say what it has on.";
const PROBLEM_LABEL = `Online, problem: ${PROBLEM}`;

test('mobile instance choices refresh, scroll, retry stale offline devices and restore focus', async ({
  page,
  openFixture,
}) => {
  const state = await fixture(page, openFixture);
  const sheet = page.locator('.bottom-sheet');

  await page.locator('.instance-switcher').click();
  await sheetSettled(page);
  await expect.poll(() => state.refreshes).toBe(1);
  await checkOfflineInstanceChoosable(page);
  await expect
    .poll(() =>
      sheet.evaluate((element) => element.getBoundingClientRect().bottom <= innerHeight + 1),
    )
    .toBe(true);
  expect(
    await sheet.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const content = document.querySelector('.bottom-sheet-content');

      return (
        !!content &&
        box.left >= 0 &&
        box.right <= innerWidth &&
        content.scrollHeight > content.clientHeight
      );
    }),
  ).toBe(true);
  await expect(page.locator('.instance-menu:focus-within')).toBeAttached();
  await page.keyboard.press('Escape');
  await sheetClosed(page);
  await expect(page.locator('.instance-switcher')).toBeFocused();
  await page.keyboard.press('Enter');
  await sheetSettled(page);
  await expect.poll(() => state.refreshes).toBe(2);
  await page.locator('[aria-label="Offline, Offline"]').click();
  await expect(output(page)).toHaveText('https://offline.example.com');
  await sheetClosed(page);
});

test('desktop instance choices keep their anchored popover', async ({ page, openFixture }) => {
  await fixture(page, openFixture, 'instances', 1200);

  const switcher = page.locator('.instance-switcher');
  const switcherWidth = () => switcher.evaluate((element) => element.getBoundingClientRect().width);
  const resting = await switcherWidth();

  await switcher.hover({ position: { x: 8, y: 8 } });
  await expect(switcher).toHaveAttribute('data-hovered');
  expect(await switcherWidth()).toBe(resting);
  await switcher.click();
  await expect(page.locator('.run-actions-popover')).toBeAttached();
  await expect(page.locator('.bottom-sheet')).toHaveCount(0);
  expect(await menuFitsItsTrigger(page)).toBe(true);
  await expect(page.locator('.instance-menu:focus-within')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(switcher).toBeFocused();
});

test('an instance with a problem shows a red dot on one line, with the reason for those who look', async ({
  page,
  openFixture,
}) => {
  await fixture(page, openFixture, 'instances', 1200);

  const switcher = page.locator('.instance-switcher');

  const box = () =>
    switcher.evaluate((element) => {
      const { width, height } = element.getBoundingClientRect();

      return { width, height };
    });

  const resting = await box();

  await switcher.click();
  await expect(page.locator('.run-actions-popover')).toBeAttached();
  expect(await menuFitsItsTrigger(page)).toBe(true);

  const problem = page.locator(`[aria-label="${PROBLEM_LABEL}"]`);
  const offline = page.locator('[aria-label="Offline, Offline"]');
  const dot = problem.locator('.instance-status');

  // No sentence in the row: the reason is on the dot and in the row's name.
  await expect(page.locator('.instance-menu [slot=description]')).toHaveCount(0);
  await expect(problem).not.toContainText(PROBLEM);
  await expect(dot).toHaveAttribute('data-state', 'problem');
  await expect(dot).toHaveAttribute('title', `Problem: ${PROBLEM}`);

  const look = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.instance-menu [role=menuitemradio]')];
    const menu = document.querySelector('.run-actions-popover')?.getBoundingClientRect();

    const color = (state: string) => {
      const dot = document.querySelector(`.instance-status[data-state="${state}"]`);

      return dot ? getComputedStyle(dot).backgroundColor : undefined;
    };

    return {
      heights: rows.map((row) => row.getBoundingClientRect().height),
      // Every row's content stays inside the menu.
      inside: rows.every((row) => !!menu && row.getBoundingClientRect().right <= menu.right + 0.5),
      problem: color('problem'),
      offline: color('offline'),
    };
  });

  // As red as offline, and the row as tall as the others.
  expect(look.problem).toBeDefined();
  expect(look.problem).toBe(look.offline);
  expect(new Set(look.heights).size).toBe(1);
  expect(look.inside).toBe(true);
  await expect(offline).toContainText('Offline');
  await page.keyboard.press('Escape');
  expect(await box()).toEqual(resting);
});

test('mobile project actions retain confirmation and add failures stay open for retry', async ({
  page,
  openFixture,
}) => {
  const state = await fixture(page, openFixture, 'projects');

  await page.locator('[aria-label="More actions for Site"]').click();
  await sheetSettled(page);
  await menuAction(page, 'Remove project');
  await sheetClosed(page);
  await expect(page.locator('body')).toContainText('Remove Site?');
  expect(state.removals).toBe(0);
  await page.keyboard.press('Escape');
  // Off the Mac app, a repository is added by typing its folder, which Enter takes.
  await page.locator('[aria-label="Add a project"]').click();
  await sheetSettled(page);
  await page.getByRole('button', { name: /Choose a repository/ }).click();

  const folder = page.getByRole('searchbox', { name: 'Repository folder' });

  await folder.fill('/repos/notes');
  await folder.press('Enter');
  await expect(page.locator('.bottom-sheet')).toContainText('Could not add project');
  state.failAdd = false;
  await folder.press('Enter');
  await sheetClosed(page);
  expect(state.additions).toBe(2);
  expect(state.removals).toBe(0);
});

test('mobile board move menus preserve destinations, ordering boundaries and card revision', async ({
  page,
  openFixture,
}) => {
  await fixture(page, openFixture, 'board');
  await page.locator('.board-move-menu-button').click();
  await sheetSettled(page);
  await expect(page.locator('[role=menuitem][aria-disabled="true"]')).toHaveText([
    'Move up',
    'Move down',
  ]);
  await menuAction(page, 'Move to Ready');
  await sheetClosed(page);
  await expect(output(page)).toHaveText(
    JSON.stringify({ id: task.id, revision: 0, column: 'Ready', beforeId: null }),
  );
});

test('mobile Jira move menus offer only the statuses the workflow reaches, and move the intended issue', async ({
  page,
  openFixture,
}) => {
  await fixture(page, openFixture, 'jira');
  await page.locator('[aria-label="Move PROJ-1"]').click();
  await sheetSettled(page);
  await expect(page.getByRole('menuitem')).toHaveText(['Move to In Review', 'Move to Done']);
  await menuAction(page, 'Move to In Review');
  await sheetClosed(page);
  await expect(output(page)).toHaveText('PROJ-1:In Review');
});

test('mobile deploy tags remain searchable and choosing a tag does not dispatch a deploy', async ({
  page,
  openFixture,
}) => {
  const state = await fixture(page, openFixture, 'deploy');
  const trigger = page.locator('.deploy-tag-trigger');
  const tags = page.locator('.deploy-tag-menu [role=menuitem]');

  await trigger.click();
  await sheetSettled(page);
  await expect(page.locator('.picker-search input')).toBeFocused();
  await page.keyboard.insertText('v1');
  await expect(tags).toHaveCount(1);
  await tags.click();
  await sheetClosed(page);
  await expect(trigger).toHaveText('v1');
  await expect(trigger).toBeEnabled();
  expect(state.dispatches).toBe(0);
});

const checkFolderDescriptions = async (page: Page) => {
  await expect(page.locator('.code-folder-trigger')).toHaveAttribute(
    'aria-label',
    'Folder: Site · Project',
  );
  await expect(page.locator('[role=menuitemradio][data-key="/repos/site"]')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(
    page.locator('[data-key="/repos/site/.worktrees/PROJ-1"] [slot="description"]'),
  ).toHaveText('Worktree');
};

// The desktop popover's folder choices are in NavigationMenus.test.tsx; this is the phone sheet's.
test('folder navigation at 390px retains names and details and chooses the requested folder', async ({
  page,
  openFixture,
}) => {
  await fixture(page, openFixture, 'folders');

  const trigger = page.locator('.code-folder-trigger');

  await openFolders(page);
  await checkFolderDescriptions(page);
  await page.locator('[role=menuitemradio][data-key="/repos/site"]').click();
  await expect(page.locator('[role=menu]')).toHaveCount(0);
  await expect(output(page)).toHaveAttribute('data-changes', '0');
  await openFolders(page);
  await page.locator('[role=menuitemradio][data-key="/repos/site/.worktrees/PROJ-1"]').focus();
  await page.keyboard.press('Enter');
  await expect(output(page)).toHaveText('/repos/site/.worktrees/PROJ-1');
  await expect(page.locator('[role=menu]')).toHaveCount(0);
  await expect(trigger).toHaveText('PROJ-1 · Worktree');
  await expect(trigger).toHaveAttribute('aria-label', 'Folder: PROJ-1 · Worktree');
  await expect(output(page)).toHaveAttribute('data-changes', '1');
  await expect(trigger).toBeFocused();
});

test('desktop artifact versions retain a popover and show the chosen version when reopened', async ({
  page,
  openFixture,
}) => {
  await fixture(page, openFixture, 'artifact', 1200);

  const version = page.locator('.artifact-version');

  await version.click();
  await expect(page.locator('.run-actions-popover [role=menu]')).toBeAttached();
  await expect(page.locator('.bottom-sheet')).toHaveCount(0);
  expect(await versionLabelFits(page)).toBe(true);
  await menuAction(page, 'Version 1');
  await expect(page.locator('.run-actions-popover')).toHaveCount(0);
  await expect(version).toHaveText('Version 1');
  await expect(page.locator('.artifact-dialog')).toBeAttached();
  await version.click();
  await expect(page.locator('[role=menuitemradio][data-key="1"]')).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('mobile artifact version choices close after selection without closing the viewer', async ({
  page,
  openFixture,
}) => {
  await fixture(page, openFixture, 'artifact');

  const latest = page.locator('[role=menuitemradio][data-key="2"]');

  await page.locator('.artifact-version').click();
  await sheetSettled(page);
  expect(await versionLabelFits(page)).toBe(true);
  await expect(latest).toHaveAttribute('aria-checked', 'true');
  await expect(latest).toHaveText('Version 2 (latest)');
  await page.locator('[role=menuitemradio][data-key="1"]').focus();
  await page.keyboard.press('Enter');
  await sheetClosed(page);
  await expect(page.locator('.artifact-dialog')).toBeAttached();
  await expect(page.locator('.artifact-version')).toHaveText('Version 1');
});

test('a mobile artifact page fills the viewer under its toolbar', async ({ page, openFixture }) => {
  const state = await fixture(page, openFixture, 'artifact-page');
  const frame = page.locator('.artifact-frame');

  await expect(frame).toBeAttached();
  await expect.poll(() => state.pageLoads).toBe(1);
  expect(
    await frame.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const toolbar = document.querySelector('.artifact-toolbar')?.getBoundingClientRect();

      return {
        top: Math.round(box.top - (toolbar?.bottom ?? Number.NaN)),
        bottom: Math.round(innerHeight - box.bottom),
        width: Math.round(box.width),
        tall: box.height > innerHeight / 2,
      };
    }),
  ).toEqual({ top: 0, bottom: 0, width: 390, tall: true });
});

test('an artifact page that fails to load says so and loads on Try again', async ({
  page,
  openFixture,
}) => {
  const state = await fixture(page, openFixture, 'artifact-page', 390, { failArtifact: true });
  const alert = page.locator('.artifact-main [role=alert]');

  await expect(alert).toContainText('The artifact could not be read.');
  await expect(page.locator('.artifact-frame')).toHaveCount(0);

  state.failArtifact = false;
  await alert.locator('button').click();
  await expect(page.locator('.artifact-frame')).toBeAttached();
  await expect.poll(() => state.pageLoads).toBe(1);
  await expect(page.locator('[role=alert]')).toHaveCount(0);
});
