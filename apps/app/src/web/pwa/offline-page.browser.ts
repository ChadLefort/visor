import type { Page } from '@playwright/test';
import { RECOVERY_KEY } from '@visor/shared/instances';
import { expect, test as base } from '@visor/testing/browser.fixture';

import { serviceWorker } from './documents';
import { pwaResponse } from './routes.server';

// As the app's persisted stores keep a value.
const kept = (state: object) => JSON.stringify({ state, version: 1 });

const save = (page: Page, value: string) =>
  page.evaluate(([key, saved]) => localStorage.setItem(key, saved), [RECOVERY_KEY, value] as const);

// This instance, which serves the service worker and a page that registers it until it's taken
// offline, and another that answers with its real public icon, the one the page loads to probe it.
const instances = () => {
  const state = { offline: false, peerOffline: false };

  const peer = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) =>
      state.peerOffline
        ? new Response('Bad Gateway', { status: 502 })
        : (pwaResponse(request, new URL(request.url).origin) ??
          new Response('Not found', { status: 404 })),
  });

  const home = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      if (state.offline) return new Response('Bad Gateway', { status: 503 });

      if (new URL(request.url).pathname === '/sw.js')
        return new Response(serviceWorker, {
          headers: { 'Content-Type': 'text/javascript', 'Service-Worker-Allowed': '/' },
        });

      return new Response(
        '<body>Online<script>navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then(() => document.body.dataset.ready = "true");</script></body>',
        { headers: { 'Content-Type': 'text/html' } },
      );
    },
  });

  return {
    state,
    home: home.url.origin,
    peer: peer.url.origin,
    stop: () => {
      home.stop(true);
      peer.stop(true);
    },
  };
};

const test = base.extend<{ servers: ReturnType<typeof instances> }>({
  servers: async ({}, use) => {
    const servers = instances();

    await use(servers);
    servers.stop();
  },
});

test('recovers a cold PWA launch with safe saved-instance links and the original destination', async ({
  page,
  servers,
}) => {
  const { state, home, peer } = servers;
  const instancesList = page.locator('#instances');
  const retry = page.locator('#retry');

  await page.goto(home);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  const saved = [
    { name: 'Home', url: home },
    { name: 'Other Mac', url: peer },
    { name: 'Unsafe', url: 'javascript:alert(1)' },
    { name: 'Credentials', url: 'https://user:secret@example.test' },
  ];

  await save(
    page,
    kept({
      instances: saved,
      resume: {
        page: '/chat/local-1',
        instance: { url: peer, page: '/chat/remote-2?diff=branch' },
      },
    }),
  );
  state.offline = true;
  await page.goto(home);
  await expect(instancesList.locator('a')).toHaveAttribute(
    'href',
    `${peer}/chat/remote-2?diff=branch`,
  );
  await expect(page.locator('h1')).toHaveText('Home is not responding');
  await expect(retry).toHaveAttribute('href', '/chat/local-1');
  await expect(instancesList.locator('li')).toHaveCount(1);
  await expect(page.locator('body')).toContainText('last viewed');
  await expect(page.locator('body')).toContainText('Reachable');

  state.peerOffline = true;
  await page.locator('#check').click();
  await expect(page.locator('body')).toContainText('Not reachable from this device');
  await expect(instancesList.locator('a')).not.toHaveAttribute('href');

  await page.goto(`${home}/development/TASK-1?view=diff`);
  await expect(retry).toHaveAttribute('href', '/development/TASK-1?view=diff');
  state.offline = false;
  await retry.click();
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  expect(await page.evaluate(() => location.pathname + location.search)).toBe(
    '/development/TASK-1?view=diff',
  );

  await save(page, '{bad-json');
  state.offline = true;
  await page.reload();
  await expect(retry).toBeAttached();
  await expect(page.locator('#no-instances')).toHaveJSProperty('hidden', false);
});
