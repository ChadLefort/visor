import { expect, test } from '@visor/testing/browser/browser.fixture';

const FIXTURE = new URL('./EventStreamMultiplex.fixture.tsx', import.meta.url);

const STREAM_PATHS = [
  '/api/events?desktop=1',
  '/api/push/notices?desktop=1',
  '/api/needs/events?timeZone=UTC',
  '/api/code/changes?folder=%2Frepo',
  '/api/code/lsp/events?folder=%2Frepo&language=typescript',
  '/api/code/lsp/events?folder=%2Frepo&language=copilot',
  '/api/terminals/home/events',
  '/api/tickets/AP-1/events',
];

test('eight concurrent event streams share one HTTP/1.1 connection without stalling file reads', async ({
  page,
  openFixture,
  fixtureServer,
}) => {
  const writers = new Map<string, WritableStreamDefaultWriter<string>>();
  const aborted = new Set<string>();
  let parentConnections = 0;

  page.on('request', (request) => {
    const url = new URL(request.url());

    if (request.method() === 'GET' && url.pathname === '/api/streams') {
      parentConnections += 1;
    }
  });

  await page.unroute('**/api/**');
  fixtureServer.handlers.push((request) => {
    const url = new URL(request.url);
    const full = `${url.pathname}${url.search}`;

    if (url.pathname === '/api/code/file') {
      return Response.json({
        path: url.searchParams.get('path'),
        text: 'export const ok = true;\n',
      });
    }

    if (STREAM_PATHS.includes(full)) {
      const pipe = new TransformStream<string, string>();

      writers.set(full, pipe.writable.getWriter());
      request.signal.addEventListener('abort', () => {
        aborted.add(full);
      });

      return new Response(pipe.readable.pipeThrough(new TextEncoderStream()), {
        headers: { 'content-type': 'text/event-stream' },
      });
    }

    return undefined;
  });

  await openFixture(FIXTURE);
  await expect(page.locator('#root')).toHaveText('ready');

  const count = await page.evaluate((paths) => window.openStreams(paths), STREAM_PATHS);

  expect(count).toBe(8);
  expect(parentConnections).toBe(1);

  const file = await page.evaluate(() => window.fetchFile('apps/board-api/src/rewards/rewards.ts'));

  expect(file).toEqual({
    status: 200,
    body: { path: 'apps/board-api/src/rewards/rewards.ts', text: 'export const ok = true;\n' },
  });

  await writers.get(STREAM_PATHS[0])?.write('event: update\ndata: dash\n\n');
  await writers.get(STREAM_PATHS[5])?.write('event: update\ndata: copilot\n\n');
  await writers.get(STREAM_PATHS[7])?.write('event: update\ndata: ticket\n\n');

  await expect
    .poll(() => page.evaluate(() => window.receivedEvents()))
    .toMatchObject({
      [STREAM_PATHS[0]]: ['dash'],
      [STREAM_PATHS[5]]: ['copilot'],
      [STREAM_PATHS[7]]: ['ticket'],
    });

  await page.evaluate(() => window.closeStream(4));
  await expect.poll(() => aborted.has(STREAM_PATHS[4])).toBe(true);
  expect(aborted.has(STREAM_PATHS[5])).toBe(false);
  expect(parentConnections).toBe(1);
});
