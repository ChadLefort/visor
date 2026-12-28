import { expect, test } from 'bun:test';

import { fakeGithub } from '@visor/shared/build/github.fixture';

import type { Install, UpdateItself } from './install';
import { createUpdater } from './updater';

const updater = (
  latest: string,
  updateItself: UpdateItself | undefined,
  { available = true, failed }: { available?: boolean; failed?: string } = {},
) => {
  const swaps: Install[] = [];

  const own = createUpdater({
    version: '0.1.0',
    installed: { updateItself, package: 'dnf' },
    restart: {
      status: () => ({ bootId: 'boot', available, restarting: false }),
      swap: (install) => swaps.push(install),
    },
    download: fakeGithub(latest).download,
    failed,
  });

  return { own, swaps };
};

test('it gets whatever GitHub calls the latest, once, and stays busy until it is replaced', async () => {
  const versions: string[] = [];

  const { own, swaps } = updater('0.2.0', async (version, { swap }) => {
    versions.push(version);
    swap(async () => {});
  });

  expect(own.status()).toMatchObject({ state: 'ready' });

  const first = own.update();

  expect(own.status().state).toBe('updating');
  await Promise.all([first, own.update()]);
  await own.update();

  expect(versions).toEqual(['0.2.0']);
  expect(swaps).toHaveLength(1);
  expect(own.status()).toMatchObject({ state: 'updating', to: '0.2.0' });
});

test('it leaves the folder it works in while that is replaced', async () => {
  const folders: string[] = [];
  const before = process.cwd();

  const { own, swaps } = updater('0.2.0', async (_version, { swap }) => {
    swap(async () => {
      folders.push(process.cwd());
    });
  });

  await own.update();
  await swaps[0]?.();
  expect(folders).toEqual(['/']);
  expect(process.cwd()).toBe(before);
});

test.each(['0.1.0', '0.0.9'])('a latest release of %s changes nothing', async (latest) => {
  const { own, swaps } = updater(latest, async (_version, { swap }) => swap(async () => {}));

  await own.update();
  expect(swaps).toHaveLength(0);
  expect(own.status()).toMatchObject({ state: 'ready' });
});

test('a failure stays until the next try, also one from before this start', async () => {
  let works = false;

  const { own } = updater(
    '0.2.0',
    async (_version, { report, swap }) => {
      report('downloading', 43);

      if (!works) throw new Error('No room on the disk.');

      swap(async () => {});
    },
    { failed: 'Homebrew couldn’t upgrade Visor.' },
  );

  expect(own.status().error).toBe('Homebrew couldn’t upgrade Visor.');
  await own.update();
  expect(own.status()).toMatchObject({
    state: 'ready',
    error: 'No room on the disk.',
    step: 'downloading',
    percent: 43,
  });

  works = true;
  await own.update();
  expect(own.status().error).toBeUndefined();
  expect(own.status()).toMatchObject({ step: 'installing' });
});

test('one that has to be updated by hand names its package, and the version once it knows', async () => {
  const { own } = updater('0.2.0', undefined);

  expect(own.status()).toEqual({ state: 'by-hand', package: 'dnf' });
  await own.update();
  expect(own.status()).toMatchObject({ state: 'by-hand', package: 'dnf', to: '0.2.0' });

  const noRestart = updater('0.2.0', async () => {}, { available: false });

  expect(noRestart.own.status().state).toBe('by-hand');
});
