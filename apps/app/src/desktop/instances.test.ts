import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { desktopInstances, readDesktopInstances } from './instances';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const profile = async (config: string) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-instances-'));

  roots.push(root);
  await writeFile(join(root, 'local.json'), config);

  return root;
};

test('reads valid instances from Settings and skips anything else', async () => {
  const root = await profile(
    JSON.stringify({
      version: 1,
      settings: {
        instanceName: 'MacBook',
        instanceColor: '#c586c0',
        instanceIcon: 'apple',
        instances: [
          { name: 'Tower', url: 'https://visor-tower.example.com' },
          { name: 'Path', url: 'https://pi.example.com/path' },
          'nope',
        ],
      },
    }),
  );

  expect(await readDesktopInstances(root)).toEqual({
    name: 'MacBook',
    color: '#c586c0',
    icon: 'apple',
    instances: [{ name: 'Tower', url: 'https://visor-tower.example.com' }],
  });
  expect(await readDesktopInstances(await profile('{'))).toEqual({ instances: [] });
  expect(await readDesktopInstances('/nowhere')).toEqual({ instances: [] });
});

test('this computer always comes first and never twice', () => {
  const origin = 'http://127.0.0.1:3141';

  expect(
    desktopInstances(origin, [
      { name: 'Loop', url: origin },
      { name: 'Tower', url: 'https://visor-tower.example.com' },
    ]),
  ).toEqual([
    { name: 'This computer', url: origin },
    { name: 'Tower', url: 'https://visor-tower.example.com' },
  ]);
  expect(
    desktopInstances(origin, [], { name: 'MacBook', color: '#c586c0', icon: 'laptop' }),
  ).toEqual([{ name: 'MacBook', url: origin, color: '#c586c0', icon: 'laptop' }]);
  expect(desktopInstances(origin, [], { name: 'MacBook', color: '#c586c0' })).toEqual([
    { name: 'MacBook', url: origin, color: '#c586c0' },
  ]);
});
