import { expect, it } from 'bun:test';

import { createInstanceList } from '~/server/settings/instance-list';
import { defaultSettings } from '~/server/settings/settings';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import type { InstancesReport } from '../instances/check-report';
import { startControlFixture } from './control.fixture';

const REPORT: InstancesReport = {
  self: { name: 'Cake', sharing: 'off', group: 'not linked' },
  members: [],
  nearby: [],
};

it('hands over the newer release the backend found, or none', async () => {
  const release = {
    title: 'Version 0.2.0 is out',
    url: 'https://github.com/ChadLefort/visor/releases/tag/v0.2.0',
    command: 'brew upgrade --cask visor',
  };

  const found: { release?: typeof release } = {};
  const { client } = await startControlFixture({ newRelease: () => found.release });

  expect(await client.newRelease()).toBeUndefined();
  found.release = release;
  expect(await client.newRelease()).toEqual(release);
});

it('waits for an instances check that outlasts the other calls and reads its report', async () => {
  const outlasted = Promise.withResolvers<void>();

  const { client } = await startControlFixture(
    {
      instances: async () => {
        await outlasted.promise;

        return REPORT;
      },
      usage: async () => {
        await outlasted.promise;

        return [];
      },
    },
    { callMs: 200 },
  );

  const report = client.instances();

  await expect(client.usage()).rejects.toThrow('Local backend control could not be verified.');
  outlasted.resolve();
  expect(await report).toEqual(REPORT);
});

const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };
const joined = { name: 'Mac M1', url: 'https://visor-m1.local:3141' };

const heldList = (settings: ReturnType<typeof createMemorySettings>) => {
  const list = createInstanceList(settings);
  const held = Promise.withResolvers<void>();

  return {
    held: held.promise,
    instanceList: {
      next: (tag: string | undefined, signal: AbortSignal) => {
        const next = list.next(tag, signal);

        if (tag) held.resolve();

        return next;
      },
    },
  };
};

it('answers an old instance list at once and holds a current one until it changes', async () => {
  const settings = createMemorySettings({ ...defaultSettings(), instances: [tower] });
  const { held, instanceList } = heldList(settings);
  const { client } = await startControlFixture({ instanceList });
  const first = await client.instanceList();

  expect(first.list).toEqual({ instances: [tower] });

  const waiting = client.instanceList(first.tag);

  await held;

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
  const { client } = await startControlFixture({
    instanceList: createInstanceList(
      createMemorySettings({ ...defaultSettings(), instances: [tower] }),
    ),
    listHoldMs: 50,
  });

  const first = await client.instanceList();

  expect(await client.instanceList(first.tag)).toEqual(first);
});

it('lets a call waiting for the instance list go as the backend closes', async () => {
  const { held, instanceList } = heldList(
    createMemorySettings({ ...defaultSettings(), instances: [tower] }),
  );

  const { client, control } = await startControlFixture({ instanceList });
  const waiting = client.instanceList((await client.instanceList()).tag).catch(() => undefined);

  await held;

  const closing = Date.now();

  await control.close();
  await waiting;
  expect(Date.now() - closing).toBeLessThan(2000);
});
