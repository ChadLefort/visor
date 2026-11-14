import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import type { DeployEvent, DeployPlan, DeploySelection } from '@visor/shared/deploy';
import { eventually } from '@visor/testing/eventually.fixture';

import { clearDispatch, dispatchState as read, LOST, startDispatch } from './dispatch-store';

// The deploy's stream as the backend sends it: a JSON line for each event the test writes.
const deployStream = () => {
  const encoder = new TextEncoder();
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;

  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      stream = controller;
    },
  });

  return {
    response: new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } }),
    write: (event: DeployEvent) => stream?.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)),
    end: () => stream?.close(),
    fail: () => stream?.error(new TypeError('Load failed')),
  };
};

// What reached the backend, which answers each deploy with `response`.
const sent: unknown[] = [];

const backend = (response: Response) =>
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(new URL(String(input), 'http://visor.test'), init);
        const { pathname } = new URL(request.url);

        if (request.method !== 'POST' || pathname !== '/api/deploy/dispatch')
          throw new Error(`Unexpected ${request.method} ${pathname}`);

        sent.push(await request.json());

        return response;
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );

const selection: DeploySelection = { groups: [{ tag: '2.1.0', apps: ['db'] }], envs: ['prod'] };

const dispatch = {
  tag: '2.1.0',
  env: 'prod',
  apps: ['db'],
  workflow: 'deploy-db.yml',
  command: '',
};

const plan: DeployPlan = { dispatches: [dispatch], production: true, migrations: true };

afterEach(() => {
  mock.restore();
  sent.length = 0;
  clearDispatch();
});

test('a deploy goes out once, however quickly the second start comes', async () => {
  const stream = deployStream();

  backend(stream.response);

  const settled = mock(() => {});
  const first = startDispatch(selection, plan, settled);
  const second = startDispatch(selection, plan, settled);

  expect(read()).toMatchObject({ selection, plan, running: true });
  stream.write({ type: 'result', index: 0, dispatch, status: 'dispatched', runId: 7 });
  stream.write({ type: 'done', dispatched: 1, failed: 0, stopped: false });
  stream.end();
  await Promise.all([first, second]);

  expect(sent).toEqual([selection]);
  expect(settled).toHaveBeenCalledTimes(1);
  // The plan it went out with stays, so its results show without planning it again.
  expect(read()).toMatchObject({
    plan,
    running: false,
    dispatching: { results: [{ runId: 7 }], done: { dispatched: 1 } },
  });

  // Still locked to what went out, until the owner plans another.
  await startDispatch(selection, plan, settled);
  expect(sent).toHaveLength(1);
  clearDispatch();
  expect(read()).toEqual({ running: false });
});

test('a running deploy can’t be cleared from under itself', async () => {
  const stream = deployStream();

  backend(stream.response);

  const running = startDispatch(selection, plan, () => {});

  clearDispatch();
  expect(read().selection).toEqual(selection);
  stream.write({ type: 'done', dispatched: 0, failed: 0, stopped: false });
  stream.end();
  await running;
  expect(read()).toMatchObject({ selection, running: false });
});

test('a stream that breaks midway says some workflows may have started, keeping what came', async () => {
  const stream = deployStream();

  backend(stream.response);

  const running = startDispatch(selection, plan, () => {});

  stream.write({ type: 'result', index: 0, dispatch, status: 'dispatched', runId: 7 });
  // The break comes after Visor has read the first result.
  await eventually(() => read().dispatching?.results.length);
  stream.fail();
  await running;

  expect(read().dispatching).toMatchObject({ error: LOST, results: [{ runId: 7 }] });
});

test('a stream that ends without visor’s summary says so too', async () => {
  const stream = deployStream();

  backend(stream.response);

  const running = startDispatch(selection, plan, () => {});

  stream.write({ type: 'result', index: 0, dispatch, status: 'dispatched', runId: 7 });
  stream.end();
  await running;

  expect(read().dispatching).toMatchObject({ error: LOST, results: [{ runId: 7 }] });
});

test('a deploy refused before it streamed says why, since nothing started', async () => {
  backend(Response.json({ error: 'This visor doesn’t deploy.' }, { status: 404 }));

  await startDispatch(selection, plan, () => {});

  expect(read().dispatching).toEqual({ results: [], error: 'This visor doesn’t deploy.' });
});
