import { expect, test } from '@playwright/test';

import { openSettled } from './browser';
import { timed } from './interactions';

const SLOW_MS = 150;

const page = (body: string) => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(`<!doctype html><div class="app-shell">${body}</div>`, {
        headers: { 'content-type': 'text/html' },
      }),
  });

  return { url: server.url.href, [Symbol.asyncDispose]: () => server.stop(true) };
};

test('times a slow click from input to the next paint, and the handler that made it slow', async ({
  browser,
}) => {
  await using server = page(
    `<button style="width: 200px; height: 80px" onclick="const end = performance.now() + ${SLOW_MS}; while (performance.now() < end);">Slow</button>`,
  );

  const { page: opened, close } = await openSettled(server.url, { browser });

  try {
    const samples = await timed(opened, 'Clicking', () => opened.mouse.click(100, 40));

    expect(samples).toHaveLength(1);
    expect(samples[0]?.duration).toBeGreaterThanOrEqual(SLOW_MS);
    expect(samples[0]?.processing).toBeGreaterThanOrEqual(SLOW_MS);
  } finally {
    await close();
  }
});

test('fails an input that never reached the page', async ({ browser }) => {
  await using server = page('<p>Nothing to press</p>');

  const { page: opened, close } = await openSettled(server.url, { browser });

  try {
    await expect(timed(opened, 'Nothing', async () => {})).rejects.toThrow('never landed');
  } finally {
    await close();
  }
});
