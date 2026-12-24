import { afterEach, expect, it } from 'bun:test';
import { utimes } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import lockfile from 'proper-lockfile';

import { childHome, removeChildHomes } from '~/lib/processes/bun-child.fixture';

import { openOwnedStore } from './owned-store';
import { profileHeld } from './profile-lock';

const children: Bun.Subprocess[] = [];

afterEach(async () => {
  for (const child of children.splice(0)) {
    child.kill('SIGKILL');
    await child.exited;
  }

  await removeChildHomes();
});

const profile = async () => join(await childHome('visor-profile-lock-'), 'state.sqlite');

const openElsewhere = async (database: string) => {
  const module = new URL('./owned-store.ts', import.meta.url).href;

  const child = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      '--eval',
      `
        const { openOwnedStore } = await import(${JSON.stringify(module)});
        // Kept, as a server keeps its store: one nothing refers to is collected, file handle and all.
        globalThis.store = await openOwnedStore({ database: process.env.VISOR_DATABASE, create: true });
        console.log('open');
        setInterval(() => {}, 1000);
      `,
    ],
    {
      env: { PATH: process.env.PATH, HOME: dirname(database), VISOR_DATABASE: database },
      stdout: 'pipe',
      stderr: 'inherit',
    },
  );

  children.push(child);

  const { value } = await child.stdout.getReader().read();

  expect(new TextDecoder().decode(value)).toContain('open');

  return child;
};

it('a killed server leaves the profile free at once', async () => {
  const database = await profile();
  const server = await openElsewhere(database);

  expect(await profileHeld(database)).toBe(true);

  server.kill('SIGKILL');
  await server.exited;

  expect(await profileHeld(database)).toBe(false);

  const store = await openOwnedStore({ database });

  expect(await profileHeld(database)).toBe(true);
  await store.close();
});

it('a live server keeps the profile even when its lock looks abandoned', async () => {
  const database = await profile();
  const server = await openElsewhere(database);
  const longAgo = new Date(Date.now() - 60_000);

  server.kill('SIGSTOP');
  await utimes(`${database}.lock`, longAgo, longAgo);

  expect(await profileHeld(database)).toBe(true);
  await expect(openOwnedStore({ database })).rejects.toMatchObject({ code: 'ELOCKED' });
});

it('an older Visor that only holds the lock directory is not pushed out', async () => {
  const database = await profile();

  await (await openOwnedStore({ database, create: true })).close();

  const release = await lockfile.lock(database, { realpath: false });

  expect(await profileHeld(database)).toBe(true);
  await expect(openOwnedStore({ database })).rejects.toMatchObject({ code: 'ELOCKED' });

  await release();

  const store = await openOwnedStore({ database });

  await store.close();
});
