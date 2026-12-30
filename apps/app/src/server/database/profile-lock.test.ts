import { afterEach, expect, it } from 'bun:test';
import { dirname, join } from 'node:path';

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

it('a live server keeps the profile even when it stops answering', async () => {
  const database = await profile();
  const server = await openElsewhere(database);

  server.kill('SIGSTOP');

  expect(await profileHeld(database)).toBe(true);
  await expect(openOwnedStore({ database })).rejects.toMatchObject({ code: 'ELOCKED' });
});
