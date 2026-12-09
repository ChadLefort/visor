import { expect, test } from 'bun:test';

import type { SettingsValues } from '@visor/shared/settings/settings';

import { createInstanceList } from './instance-list';
import { defaultSettings } from './settings';
import { createMemorySettings } from './settings.fixture';

const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };
const joined = { name: 'Mac M1', url: 'https://visor-m1.local:3141' };

const saving =
  (settings: ReturnType<typeof createMemorySettings>) =>
  async (change: Partial<SettingsValues>) => {
    const saved = await settings.read();

    await settings.update({ revision: saved.revision, settings: { ...saved.settings, ...change } });
  };

test('only a save that changes the instance list is heard: a join, a rename, a leave', async () => {
  const settings = createMemorySettings({ ...defaultSettings(), instances: [tower] });
  const save = saving(settings);
  const list = createInstanceList(settings);
  const heard: unknown[] = [];
  const { promise: allHeard, resolve } = Promise.withResolvers<void>();

  list.watch(({ list: changed }) => {
    heard.push(changed);

    if (heard.length === 3) resolve();
  });

  await save({ instances: [tower, joined] });
  await save({ eventReminder: '30m' });
  await save({ instanceName: 'Studio' });
  await save({ instanceName: 'Studio' });
  await save({ instances: [joined] });
  await allHeard;

  expect(heard).toEqual([
    { instances: [tower, joined] },
    { name: 'Studio', instances: [tower, joined] },
    { name: 'Studio', instances: [joined] },
  ]);
});

test('asking for the next list answers at once for an old tag, then waits for a change or the end', async () => {
  const settings = createMemorySettings({ ...defaultSettings(), instances: [tower] });
  const save = saving(settings);
  const list = createInstanceList(settings);
  const first = await list.next(undefined, new AbortController().signal);

  expect(first.list).toEqual({ instances: [tower] });

  const ended = new AbortController();
  const unchanged = list.next(first.tag, ended.signal);

  ended.abort();
  expect(await unchanged).toEqual(first);
  expect(await list.next(first.tag, ended.signal)).toEqual(first);

  const waiting = list.next(first.tag, new AbortController().signal);

  await save({ eventReminder: '30m' });
  await save({ instances: [tower, joined] });

  const next = await waiting;

  expect(next.list).toEqual({ instances: [tower, joined] });
  expect(next.tag).not.toBe(first.tag);
});
