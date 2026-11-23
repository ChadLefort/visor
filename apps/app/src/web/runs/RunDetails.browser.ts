import type { Page } from '@playwright/test';
import { expect, fakeBackend, sheetSettled, test } from '@visor/testing/browser.fixture';

import { activitySnapshot } from '@/web/conversation/activity-data.fixture';

type Snapshot = ReturnType<typeof activitySnapshot>;

// The server lists the chat's App as a site and leaves out its API.
const sites = {
  sites: [
    {
      id: 'proj-5011.app.example.localhost',
      title: 'Bookshop',
      localUrl: 'http://proj-5011.app.example.localhost/',
      running: true,
      owner: { key: 'chat-fixture', label: 'chat-fixture', service: 'App' },
    },
  ],
};

const resourceRequest = (snapshot: Snapshot, changes: unknown[]) => async (request: Request) => {
  const path = new URL(request.url).pathname;

  if (path === '/api/sites') return Response.json(sites);

  if (path.endsWith('/phone')) {
    const input = (await request.json()) as { service: string };

    changes.push(input);

    if (changes.length === 1)
      return Response.json({ error: 'Start store-api first.' }, { status: 409 });

    const port = input.service === 'web' ? 3101 : 3100;

    snapshot.ticket.phone = [
      ...(snapshot.ticket.phone ?? []),
      {
        service: input.service,
        urls: [`http://10.0.1.2:${port}`, `http://10.0.0.2:${port}`],
      },
    ];

    return Response.json(snapshot);
  }

  if (path.endsWith('/workspace-runtime')) {
    const input = (await request.json()) as { workspaceRuntime: 'host' | 'container' };

    changes.push(input);
    snapshot.ticket.workspaceRuntime = input.workspaceRuntime;

    return Response.json(snapshot);
  }

  if (path === '/api/tickets/chat-fixture') return Response.json(snapshot);

  if (path === '/api/planning/chat-fixture') return Response.json({ todos: [], events: [] });

  if (path.endsWith('/links'))
    return Response.json({ jira: { state: 'unavailable', reason: 'Fixture' } });

  if (path.endsWith('/cache-misses')) return Response.json({ count: 0, cost: 0 });

  return Response.json({});
};

const resourceSnapshot = (phone: boolean) => {
  const snapshot = activitySnapshot('waiting', '2026-01-01T00:00:00Z');

  Object.assign(snapshot.ticket, {
    key: 'chat-fixture',
    kind: 'chat',
    repository: '/repo/site',
    workspaceRuntime: 'host',
    services: [
      { service: 'App', origin: 'http://proj-5011.app.example.localhost' },
      { service: 'API', origin: 'http://proj-5011.api.example.localhost' },
    ],
    container: { project: 'bookshop-proj-5011' },
    links: [
      { kind: 'url', target: 'https://example.com/preview', title: 'Preview' },
      { kind: 'container', target: 'extra-db', title: 'Database' },
    ],
  });

  if (phone)
    Object.assign(snapshot.ticket, {
      workspace: '/repo/worktrees/change',
      branch: 'change',
      container: undefined,
      services: [
        { service: 'store-client', kind: 'client', origin: 'http://store.localhost' },
        { service: 'web', kind: 'client', origin: 'http://web.localhost' },
        { service: 'store-api', kind: 'api', origin: 'http://api.localhost' },
      ],
    });

  return snapshot;
};

// The fake backend for the run, with the changes the page asked it for.
const fakeRun = async (page: Page, phone = false) => {
  const changes: unknown[] = [];

  await fakeBackend(page, resourceRequest(resourceSnapshot(phone), changes));

  return changes;
};

const fitsWidth = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

const evidence = (page: Page) => page.locator('.evidence-panel');

// A menu takes clicks and keys once focus is inside it: a popover's at once, a phone's sheet once
// it has slid in.
const menuSettled = async (page: Page) => {
  await expect(page.getByRole('menu')).toBeVisible();

  if ((page.viewportSize()?.width ?? 0) < 500) await sheetSettled(page);
  else await expect(page.locator('[role=menu]:focus-within')).toBeAttached();

  return page.getByRole('menu');
};

const linksMenu = async (page: Page) => {
  await page.locator('.run-header').getByRole('button', { name: 'Links', exact: true }).click();

  return menuSettled(page);
};

const expectResourcesAtWidth = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 900 });
  expect(await fitsWidth(page)).toBe(true);
  await expect(page.locator('.container-chip').first()).toHaveAttribute(
    'title',
    'bookshop-proj-5011',
  );
  await expect(page.locator('.context-property a[target="_blank"]')).toHaveCount(2);
  await expect(evidence(page)).toContainText('extra-db');

  const menu = await linksMenu(page);

  await expect(menu.locator('[href="https://example.com/preview"]')).toBeAttached();
  await expect(menu.locator('[href="http://proj-5011.app.example.localhost/"]')).toHaveAttribute(
    'target',
    '_blank',
  );
  await expect(menu).not.toContainText('proj-5011.api');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
};

const changeRuntime = async (page: Page) => {
  await page.getByRole('button', { name: 'Workspace runtime: Host' }).click();
  await menuSettled(page);
  await page.locator('[role="menuitemradio"][data-key="container"]').click();
  await expect(
    page.getByRole('button', { name: 'Workspace runtime: Dev container' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Prepare fixture worktree', exact: true }).click();
  await expect(page.locator('button[aria-label^="Workspace runtime:"]')).toHaveCount(0);
  await expect(evidence(page)).toContainText('Dev container');
};

test('header and details expose resources at desktop and phone widths, and lock the chat runtime', async ({
  page,
  openFixture,
}) => {
  const changes = await fakeRun(page);

  await openFixture(new URL('./RunDetails.fixture.tsx', import.meta.url));
  await expect(page.locator('.run-header .container-chip').first()).toBeVisible();

  for (const width of [1280, 390]) await expectResourcesAtWidth(page, width);

  await changeRuntime(page);
  expect(changes).toEqual([{ workspaceRuntime: 'container' }]);
});

const openPhoneFromDetails = async (page: Page) => {
  const storeClient = page.locator('button[aria-label="Open store-client on phone"]');

  await expect(storeClient).toBeVisible();
  await expect(page.locator('[aria-label="Open store-api on phone"]')).toHaveCount(0);
  await storeClient.click();

  // The failure is a toast, and its Try again asks again.
  const failed = page.getByRole('alertdialog', { name: "Couldn't open store-client on the phone" });

  await expect(failed).toContainText('Start store-api first.');
  await failed.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.context-property a[href="http://10.0.1.2:3100"]')).toBeAttached();
  await expect(page.locator('.context-property a[href="http://10.0.0.2:3100"]')).toHaveAttribute(
    'target',
    '_blank',
  );
  await expect(evidence(page)).toContainText('store-client on phone');
  await expect(failed).toHaveCount(0);
};

const openPhoneFromHeader = async (page: Page) => {
  const menu = await linksMenu(page);

  await expect(menu.locator('[href="http://10.0.1.2:3100"]')).toContainText(
    'store-client on phone',
  );
  // Its name is the label it shows, so the aria-label it carries finds it.
  await menu.locator('[aria-label="Open web on phone"]').click();
  await expect(page.locator('.context-property a[href="http://10.0.1.2:3101"]')).toBeAttached();
};

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 900 }, isMobile: true });

  test('phone actions show errors, update both resource views and fit a phone screen', async ({
    page,
    openFixture,
  }) => {
    const changes = await fakeRun(page, true);

    await openFixture(new URL('./RunDetails.fixture.tsx', import.meta.url));
    await openPhoneFromDetails(page);
    await openPhoneFromHeader(page);
    expect(changes).toEqual([
      { service: 'store-client' },
      { service: 'store-client' },
      { service: 'web' },
    ]);

    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await fitsWidth(page)).toBe(true);
    }
  });
});
