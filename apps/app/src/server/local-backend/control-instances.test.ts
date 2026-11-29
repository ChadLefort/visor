import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { createInstanceList } from '~/server/settings/instance-list';
import { defaultSettings } from '~/server/settings/settings';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import type { InstancesReport } from '../instances/check-report';
import { connectBackend, startBackendControl } from './control';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const REPORT: InstancesReport = {
  self: { name: 'Cake', sharing: 'off', group: 'not linked' },
  members: [],
  nearby: [],
};

type Answers = Pick<Parameters<typeof startBackendControl>[0], 'instances' | 'instanceList'>;

const fixture = async (answers: Answers = {}) => {
  const root = await realpath(await mkdtemp('/tmp/pbi-'));
  const database = join(root, 'state.sqlite');

  const control = await startBackendControl({
    root,
    database,
    origin: 'http://127.0.0.1:3141',
    assertOwner: async () => {},
    issueClaim: async () => ({ claim: 'fixture', expiresAt: Date.now() + 30_000 }),
    shutdown: async () => {},
    ...answers,
  });

  cleanup.push(async () => {
    await control.close();
    await rm(root, { recursive: true, force: true });
  });

  const client = await connectBackend({ root, database });

  if (!client) throw new Error('The fixture backend is not answering.');

  return Object.assign(client, { close: control.close });
};

// Longer than the three seconds other control calls get, as a check waiting on an instance that's
// away takes.
it('waits for a slow instances check and reads its report', async () => {
  const client = await fixture({
    instances: async () => {
      await Bun.sleep(3500);

      return REPORT;
    },
  });

  expect(await client.instances()).toEqual(REPORT);
});

it('says so when this backend has no instances check', async () => {
  const client = await fixture();

  await expect(client.instances()).rejects.toThrow('The instances check is unavailable.');
});

const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };
const joined = { name: 'Mac M1', url: 'https://visor-m1.local:3141' };

it('answers an old instance list at once and holds a current one until it changes', async () => {
  const settings = createMemorySettings({ ...defaultSettings(), instances: [tower] });
  const instanceList = createInstanceList(settings);
  const client = await fixture({ instanceList });
  const first = await client.instanceList();

  expect(first.list).toEqual({ instances: [tower] });

  const waiting = client.instanceList(first.tag);

  await Bun.sleep(50);

  const saved = await settings.read();

  await settings.update({
    revision: saved.revision,
    settings: { ...saved.settings, instances: [tower, joined] },
  });
  expect((await waiting).list).toEqual({ instances: [tower, joined] });
});

// Bun ends a connection that has sent nothing for ten seconds, so a call held the whole time
// still has to come back with its answer.
it('answers a current instance list unchanged once nothing changed for a while', async () => {
  const client = await fixture({
    instanceList: createInstanceList(
      createMemorySettings({ ...defaultSettings(), instances: [tower] }),
    ),
  });

  const first = await client.instanceList();

  expect(await client.instanceList(first.tag)).toEqual(first);
}, 15_000);

// The backend's close waits for the calls it's answering, so one waiting for a change ends first.
it('lets a call waiting for the instance list go as the backend closes', async () => {
  const client = await fixture({
    instanceList: createInstanceList(
      createMemorySettings({ ...defaultSettings(), instances: [tower] }),
    ),
  });

  const held = client.instanceList((await client.instanceList()).tag).catch(() => undefined);

  await Bun.sleep(50);

  const closing = Date.now();

  await client.close();
  await held;
  expect(Date.now() - closing).toBeLessThan(2000);
});
