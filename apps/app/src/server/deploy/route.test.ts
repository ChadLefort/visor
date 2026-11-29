import { expect, test } from 'bun:test';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { createDeploy } from '~/server/deploy/deploy';
import type { DeployJson } from '~/server/deploy/deploy';
import { createDeployRoutes } from '~/server/deploy/route';

const dispatch = {
  tag: '3.4.0',
  env: 'prod',
  apps: ['api'],
  workflow: 'deploy.yml',
  command: 'gh …',
};

const fixture = (available = true) => {
  const requests: Record<string, unknown>[] = [];

  const visor: DeployJson = async (request, onLine) => {
    requests.push(request);

    if (request.action === 'plan') {
      onLine({ type: 'plan', dispatches: [], production: true, migrations: false });
    }

    if (request.action === 'dispatch') {
      onLine({ type: 'result', index: 0, dispatch, status: 'dispatched', runId: 5 });
      onLine({ type: 'done', dispatched: 1, failed: 0, stopped: false });
    }
  };

  const app = { deploy: createDeploy(visor, async () => available) };

  return { requests, routes: mountRoutes('/api', createDeployRoutes(app)) };
};

const post = (path: string, body: unknown) =>
  new Request(`http://127.0.0.1:3141${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const selection = { groups: [{ tag: ' 3.4.0 ', apps: ['api'] }], envs: ['prod'] };

test('when the CLI doesn’t deploy every deploy route says so, and visor is never asked', async () => {
  const { requests, routes } = fixture(false);
  const response = await routes.fetch(post('/api/deploy/plan', selection));

  expect(response?.status).toBe(404);
  expect(requests).toEqual([]);
});

test('a plan passes a tidy selection to visor and refuses one it can’t send', async () => {
  const { requests, routes } = fixture();
  const response = await routes.fetch(post('/api/deploy/plan', selection));

  expect(await response?.json()).toEqual({ dispatches: [], production: true, migrations: false });
  expect(requests[0]).toMatchObject({
    groups: [{ tag: '3.4.0', apps: ['api'] }],
    envs: ['prod'],
  });

  for (const body of [
    { groups: [], envs: ['qa'] },
    { groups: [{ tag: '', apps: ['db'] }], envs: ['qa'] },
    { groups: [{ tag: '1.0.0', apps: ['--repo=evil'] }], envs: ['qa'] },
    { groups: [{ tag: '1.0.0', apps: ['db'] }], envs: [] },
  ]) {
    expect((await routes.fetch(post('/api/deploy/plan', body))).status).toBe(400);
  }

  expect(requests).toHaveLength(1);
});

test('a dispatch streams each workflow as a line of JSON', async () => {
  const { requests, routes } = fixture();
  const response = await routes.fetch(post('/api/deploy/dispatch', selection));

  expect(response?.headers.get('Content-Type')).toBe('application/x-ndjson');

  const lines = (await response?.text())
    ?.trim()
    .split('\n')
    .map((line) => JSON.parse(line));

  expect(lines?.map((line) => line.type)).toEqual(['result', 'done']);
  expect(requests[0]).toMatchObject({ action: 'dispatch', confirm: true });
});

test('a second dispatch while one is going out is refused before anything streams', async () => {
  let finish = () => {};

  const app = {
    deploy: createDeploy(
      async (_request, onLine) => {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        onLine({ type: 'done', dispatched: 1, failed: 0, stopped: false });
      },
      async () => true,
    ),
  };

  const routes = mountRoutes('/api', createDeployRoutes(app));
  const first = await routes.fetch(post('/api/deploy/dispatch', selection));
  const second = await routes.fetch(post('/api/deploy/dispatch', selection));

  expect(second?.status).toBe(409);
  finish();
  expect(await first?.text()).toContain('"done"');
});

test('a failure after a workflow went out says more may have started', async () => {
  const app = {
    deploy: createDeploy(
      async (_request, onLine) => {
        onLine({ type: 'result', index: 0, dispatch, status: 'dispatched', runId: 5 });
        throw new Error('stdout closed');
      },
      async () => true,
    ),
  };

  const response = await mountRoutes('/api', createDeployRoutes(app)).fetch(
    post('/api/deploy/dispatch', selection),
  );

  const lines = (await response?.text())
    ?.trim()
    .split('\n')
    .map((line) => JSON.parse(line));

  expect(lines?.at(-1)).toMatchObject({
    type: 'error',
    message: expect.stringContaining('may have started'),
  });
});
