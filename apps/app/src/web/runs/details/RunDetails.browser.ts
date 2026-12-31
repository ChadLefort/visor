import type { Locator, Page } from '@playwright/test';
import { expect, fakeBackend, sheetSettled, test } from '@visor/testing/browser/browser.fixture';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';

type Snapshot = ReturnType<typeof activitySnapshot>;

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

    if (changes.length === 1) {
      return Response.json({ error: 'Start store-api first.' }, { status: 409 });
    }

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

  if (path === '/api/tickets/chat-fixture') return Response.json(snapshot);

  if (path === '/api/planning/chat-fixture') return Response.json({ todos: [], events: [] });

  if (path.endsWith('/links')) {
    return Response.json({ jira: { state: 'unavailable', reason: 'Fixture' } });
  }

  if (path.endsWith('/cache-misses')) {
    return Response.json({ count: 0, cost: 0, costLabel: '$0.00' });
  }

  return Response.json({});
};

const resourceSnapshot = (phone: boolean) => {
  const snapshot = activitySnapshot('waiting', '2026-01-01T00:00:00Z');

  Object.assign(snapshot.ticket, {
    key: 'chat-fixture',
    kind: 'chat',
    repository: '/repo/site',
    workspaceRuntime: 'vm',
    services: [
      { service: 'App', origin: 'http://proj-5011.app.example.localhost' },
      { service: 'API', origin: 'http://proj-5011.api.example.localhost' },
    ],
    links: [
      { kind: 'url', target: 'https://example.com/preview', title: 'Preview' },
      { kind: 'container', target: 'extra-db', title: 'Database' },
    ],
  });

  if (phone) {
    Object.assign(snapshot.ticket, {
      workspace: '/repo/worktrees/change',
      workspaceRuntime: 'host',
      branch: 'change',
      services: [
        { service: 'store-client', kind: 'client', origin: 'http://store.localhost' },
        { service: 'web', kind: 'client', origin: 'http://web.localhost' },
        { service: 'store-api', kind: 'api', origin: 'http://api.localhost' },
      ],
    });
  }

  return snapshot;
};

const fakeRun = async (page: Page, phone = false) => {
  const changes: unknown[] = [];

  await fakeBackend(page, resourceRequest(resourceSnapshot(phone), changes));

  return changes;
};

const fitsWidth = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

const evidence = (page: Page) => page.locator('.evidence-panel');

const linkedMenu = async (page: Page) => {
  await page.locator('.run-header').getByRole('button', { name: 'Everything linked' }).click();

  const menu = page.getByRole('dialog', { name: 'Linked', exact: true });

  await expect(menu).toBeVisible();

  return menu;
};

const expectResources = async (page: Page, within: Locator) => {
  await expect(within).toContainText('example.com/preview');
  await expect(within).toContainText('proj-5011.app.example.localhost/');
  await expect(within).toContainText('extra-db');
  await expect(within).not.toContainText('proj-5011.api');
  expect(await fitsWidth(page)).toBe(true);
};

for (const width of [1280, 390]) {
  test(`the header's menu and the details list the same resources at ${width}`, async ({
    page,
    openFixture,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await fakeRun(page);
    await openFixture(new URL('./RunDetails.fixture.tsx', import.meta.url));

    const listed = evidence(page).getByRole('list', { name: 'Linked' });

    await expect(listed.locator('[href="https://example.com/preview"]')).toHaveAttribute(
      'target',
      '_blank',
    );
    await expectResources(page, listed);
    await expectResources(page, await linkedMenu(page));
  });
}

const openPhone = (within: Locator, service: string) =>
  within.getByRole('button', { name: `Open ${service} on phone` });

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 900 }, isMobile: true });

  test('phone actions show errors and update the details and the menu', async ({
    page,
    openFixture,
  }) => {
    const changes = await fakeRun(page, true);

    await openFixture(new URL('./RunDetails.fixture.tsx', import.meta.url));
    await expect(openPhone(evidence(page), 'store-api')).toHaveCount(0);
    await openPhone(evidence(page), 'store-client').click();

    const failed = page.getByRole('alertdialog', {
      name: "Couldn't open store-client on the phone",
    });

    await expect(failed).toContainText('Start store-api first.');
    await failed.getByRole('button', { name: 'Try again' }).click();
    await expect(evidence(page).locator('[href="http://10.0.0.2:3100"]')).toContainText(
      'store-client on phone',
    );
    await expect(failed).toHaveCount(0);

    const menu = await linkedMenu(page);

    await expect(menu).toContainText('10.0.1.2:3100');
    await sheetSettled(page);
    await menu.getByRole('row', { name: 'Open web on phone' }).click();
    await expect(evidence(page).locator('[href="http://10.0.1.2:3101"]')).toBeAttached();
    expect(changes).toEqual([
      { service: 'store-client' },
      { service: 'store-client' },
      { service: 'web' },
    ]);
  });
});
