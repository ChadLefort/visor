// In a real browser: the bench opens a page only once the app has rendered and gone quiet.
import { expect, test } from '@playwright/test';

import { openSettled, timed } from './browser';

const SLOW_MS = 150;

const serving = (fetch: (request: Request) => Response | Promise<Response>) => {
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch });

  return { url: server.url.href, [Symbol.asyncDispose]: () => server.stop(true) };
};

const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html' } });

test('opens a rendered and settled app page', async ({ browser }) => {
  await using server = serving(() => html('<!doctype html><div class="app-shell">Rendered</div>'));

  const { page, close } = await openSettled(server.url, { browser });

  expect(await page.evaluate('document.querySelector(".app-shell").textContent')).toBe('Rendered');
  await close();
});

test('opens the settings workspace with its main inside the settings shell', async ({
  browser,
}) => {
  await using server = serving(() =>
    html(
      '<!doctype html><div class="settings-page"><main class="settings-main">Settings</main></div>',
    ),
  );

  const { page, close } = await openSettled(server.url, {
    browser,
    loadTimeout: 5000,
    settleTimeout: 1500,
  });

  expect(await page.evaluate('document.querySelector(".settings-main").textContent')).toBe(
    'Settings',
  );
  await close();
});

test('fails navigation errors', async ({ browser }) => {
  await expect(openSettled('http://127.0.0.1:1', { browser })).rejects.toThrow('navigation failed');
});

test('fails when the load event misses its deadline', async ({ browser }) => {
  await using server = serving((request) =>
    new URL(request.url).pathname === '/hung'
      ? new Promise<Response>(() => {})
      : html('<!doctype html><div class="app-shell">Rendered</div><img src="/hung">'),
  );

  await expect(openSettled(server.url, { browser, loadTimeout: 250 })).rejects.toThrow(
    'did not load within',
  );
});

test('requires an app selector rather than accepting a quiet blank page', async ({ browser }) => {
  await using server = serving(() => html('<!doctype html><p>Wrong page</p>'));

  await expect(
    openSettled(server.url, { browser, loadTimeout: 5000, settleTimeout: 100 }),
  ).rejects.toThrow('did not render the app');
});

test('fails when the DOM never settles', async ({ browser }) => {
  await using server = serving(() =>
    html(
      '<!doctype html><div class="app-shell"></div><script>setInterval(() => document.querySelector(".app-shell").textContent = Date.now(), 20)</script>',
    ),
  );

  await expect(
    openSettled(server.url, { browser, loadTimeout: 5000, settleTimeout: 1500 }),
  ).rejects.toThrow('DOM did not settle');
});

const shell = (body: string) =>
  serving(() => html(`<!doctype html><div class="app-shell">${body}</div>`));

test('times a slow click from input to the next paint, and the handler that made it slow', async ({
  browser,
}) => {
  await using server = shell(
    `<button style="width: 200px; height: 80px" onclick="const end = performance.now() + ${SLOW_MS}; while (performance.now() < end);">Slow</button>`,
  );

  const { page, close } = await openSettled(server.url, { browser });

  try {
    const samples = await timed(page, 'Clicking', () => page.mouse.click(100, 40));

    expect(samples).toHaveLength(1);
    expect(samples[0]?.duration).toBeGreaterThanOrEqual(SLOW_MS);
    expect(samples[0]?.processing).toBeGreaterThanOrEqual(SLOW_MS);
  } finally {
    await close();
  }
});

test('fails an input that never reached the page', async ({ browser }) => {
  await using server = shell('<p>Nothing to press</p>');

  const { page, close } = await openSettled(server.url, { browser });

  try {
    await expect(timed(page, 'Nothing', async () => {})).rejects.toThrow('never landed');
  } finally {
    await close();
  }
});
