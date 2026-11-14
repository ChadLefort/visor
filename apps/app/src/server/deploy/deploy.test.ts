import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { DeployEvent } from '@visor/shared/deploy';

import { createDeploy, DeployError, type DeployJson, deployJson } from './deploy';

const dispatch = {
  tag: '3.4.0',
  env: 'qa',
  apps: ['db'],
  workflow: 'deploy-db.yml',
  command: 'gh …',
};

// A CLI that offers deploys, answering through `run`.
const deployThrough = (run: DeployJson) => createDeploy(run, async () => true);

const answering =
  (...lines: unknown[]): DeployJson =>
  async (_request, onLine) => {
    lines.forEach(onLine);
  };

test('each read asks visor once and refuses an answer it can’t read', async () => {
  const requests: unknown[] = [];

  const options = {
    repo: 'acme/stack',
    apps: ['db'],
    envs: ['prod', 'qa'],
    tags: ['3.4.0'],
    production: ['prod'],
    kinds: { db: 'database' as const },
  };

  const deploy = deployThrough(async (request, onLine) => {
    requests.push(request);
    onLine({ type: 'options', ...options });
  });

  expect(await deploy.options()).toEqual(options);
  expect(requests).toEqual([{ version: 1, action: 'options' }]);

  // An older visor says nothing about production or what its apps are, so none are marked.
  const { production: _production, kinds: _kinds, ...older } = options;

  expect(await deployThrough(answering({ type: 'options', ...older })).options()).toEqual({
    ...older,
    production: [],
    kinds: {},
  });

  const runs = deployThrough(
    answering({ type: 'runs', runs: [{ ...dispatch, runId: 7, url: 'u' }] }),
  );

  expect(await runs.runs()).toEqual([{ ...dispatch, runId: 7, url: 'u' }]);

  const garbled = deployThrough(answering({ type: 'options', ...options, apps: ['db', 3] }));

  await expect(garbled.options()).rejects.toThrow('didn’t answer');
});

test('a plan asks with the selection, and visor’s reason comes back as the error', async () => {
  const requests: unknown[] = [];

  const deploy = deployThrough(async (request, onLine) => {
    requests.push(request);
    onLine({ type: 'plan', dispatches: [dispatch], production: false, migrations: true });
  });

  const selection = { groups: [{ tag: '3.4.0', apps: ['db'] }], envs: ['qa'] };

  expect(await deploy.plan(selection)).toEqual({
    dispatches: [dispatch],
    production: false,
    migrations: true,
  });
  expect(requests).toEqual([{ version: 1, ...selection, action: 'plan' }]);

  const refused = deployThrough(
    answering({ type: 'error', code: 'INVALID_PLAN', message: 'Invalid tag "../main".' }),
  );

  await expect(refused.plan(selection)).rejects.toThrow(new DeployError('Invalid tag "../main".'));
  await expect(deployThrough(answering()).plan(selection)).rejects.toThrow('didn’t answer');
});

test('a dispatch confirms, streams each workflow it can read, and says so when visor stops short', async () => {
  const requests: unknown[] = [];
  const events: DeployEvent[] = [];
  const selection = { groups: [{ tag: '3.4.0', apps: ['db'] }], envs: ['qa'] };

  const deploy = deployThrough(async (request, onLine) => {
    requests.push(request);
    onLine({ type: 'result', index: 0, dispatch, status: 'dispatched', runId: 11, url: 'u' });
    onLine({ type: 'progress' });
    onLine({ type: 'result', index: 1, dispatch, status: 'queued', runId: 12 });
    onLine({ type: 'done', dispatched: 1, failed: 0, stopped: false });
  });

  await deploy.dispatch(selection, (event) => events.push(event));
  expect(requests).toEqual([{ version: 1, ...selection, action: 'dispatch', confirm: true }]);
  expect(events).toEqual([
    { type: 'result', index: 0, dispatch, status: 'dispatched', runId: 11, url: 'u' },
    { type: 'done', dispatched: 1, failed: 0, stopped: false },
  ]);

  const cut: DeployEvent[] = [];

  await deployThrough(
    answering({ type: 'result', index: 0, dispatch, status: 'failed', error: 'HTTP 422' }),
  ).dispatch(selection, (event) => cut.push(event));
  expect(cut.at(-1)).toEqual({ type: 'error', message: 'visor stopped before it finished.' });
});

test('whether deploys are available comes from the check it was given', async () => {
  expect(await createDeploy(answering(), async () => true).status()).toEqual({ available: true });
  expect(await createDeploy(answering(), async () => false).status()).toEqual({
    available: false,
  });
});

test('one deploy goes out at a time, and the next can go once it’s done', async () => {
  const selection = { groups: [{ tag: '3.4.0', apps: ['db'] }], envs: ['qa'] };
  let finish = () => {};
  let calls = 0;

  const deploy = deployThrough(async (_request, onLine) => {
    calls += 1;
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    onLine({ type: 'done', dispatched: 1, failed: 0, stopped: false });
  });

  const first = deploy.dispatch(selection, () => {});

  expect(deploy.busy()).toBe(true);
  await expect(deploy.dispatch(selection, () => {})).rejects.toThrow('already going out');
  finish();
  await first;
  expect(deploy.busy()).toBe(false);
  expect(calls).toBe(1);

  const second = deploy.dispatch(selection, () => {});

  finish();
  await second;
  expect(calls).toBe(2);
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

// A stand-in visor that answers `line`, then keeps running as if still sending workflows. It's
// given by path, so the real one is never asked to deploy.
const withVisor = async (
  line: string,
  check: (deploy: ReturnType<typeof createDeploy>, pid: () => Promise<number>) => Promise<void>,
) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-deploy-'));
  const command = join(folder, 'visor');
  const pidFile = join(folder, 'pid');

  await writeFile(
    command,
    `#!/bin/sh\necho $$ > '${pidFile}'\nprintf '%s\\n' '${line}'\nexec sleep 30\n`,
    { mode: 0o755 },
  );

  try {
    await check(deployThrough(deployJson(() => command)), async () =>
      Number(await readFile(pidFile, 'utf8')),
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};

test('a dispatch that can’t read visor stops it before the next deploy can go', async () => {
  const selection = { groups: [{ tag: '3.4.0', apps: ['db'] }], envs: ['qa'] };

  await withVisor('not json', async (deploy, pid) => {
    await expect(deploy.dispatch(selection, () => {})).rejects.toThrow('did not answer in JSON');
    expect(deploy.busy()).toBe(false);
    expect(alive(await pid())).toBe(false);
  });

  const result = { type: 'result', index: 0, dispatch, status: 'dispatched', runId: 11 };

  await withVisor(JSON.stringify(result), async (deploy, pid) => {
    const failing = deploy.dispatch(selection, () => {
      throw new Error('listener broke');
    });

    await expect(failing).rejects.toThrow('listener broke');
    expect(deploy.busy()).toBe(false);
    expect(alive(await pid())).toBe(false);
  });
});
