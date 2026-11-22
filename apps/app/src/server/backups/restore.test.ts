import { expect, test } from 'bun:test';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { exists, moveEntry } from '@visor/shared/profile-files.node';
import { backupsFolder } from '@visor/shared/profile-folders.node';

import { createBackup } from './backups';
import { pretendPlace, put, read, temporaryHome } from './backups.fixture';
import { restoreFromBackup } from './restore';

const replacedFolder = async (home: string) =>
  join(
    backupsFolder(home),
    (await readdir(backupsFolder(home))).find((entry) => entry.startsWith('replaced-')) ?? '',
  );

test('restore swaps each entry, keeping what was there in replaced-, and leaves the rest alone', async () => {
  await using home = await temporaryHome();

  const profile = join(home.path, '.config/visor');
  const agent = join(home.path, '.pi/agent');

  await put(join(profile, 'state.sqlite'), 'before');
  await put(join(agent, 'auth.json'), 'signed in then');

  const place = pretendPlace(home.path);
  const { name, folder } = await createBackup(place, 'manual');

  await put(join(profile, 'state.sqlite'), 'after');
  // A write-ahead log from now must never sit beside the older database.
  await put(join(profile, 'state.sqlite-wal'), 'newer pages');
  await put(join(profile, 'backend.log'), 'log');
  await put(join(agent, 'auth.json'), 'signed in now');
  await put(join(agent, 'sessions/one.jsonl'), 'terminal session');

  const { replaced } = await restoreFromBackup(place, name);

  expect(await read(join(profile, 'state.sqlite'))).toBe('before');
  expect(await exists(join(profile, 'state.sqlite-wal'))).toBe(false);
  expect(await read(join(agent, 'auth.json'))).toBe('signed in then');
  // What the backup leaves out stays where it is.
  expect(await read(join(profile, 'backend.log'))).toBe('log');
  expect(await read(join(agent, 'sessions/one.jsonl'))).toBe('terminal session');

  expect(await read(join(replaced, '.config/visor/state.sqlite'))).toBe('after');
  expect(await read(join(replaced, '.config/visor/state.sqlite-wal'))).toBe('newer pages');
  expect(await read(join(replaced, '.pi/agent/auth.json'))).toBe('signed in now');
  expect(await read(join(folder, '.config/visor/state.sqlite'))).toBe('before');
  expect(await exists(`${profile}.restoring`)).toBe(false);
});

test("a backup without Pi's folder leaves sign-ins alone, and an old whole one gives back only what Visor uses", async () => {
  await using home = await temporaryHome();

  const agent = join(home.path, '.pi/agent');
  const old = join(backupsFolder(home.path), '20261101-080000');

  await put(join(old, '.config/visor/config.json'), 'old');
  await put(join(home.path, '.pi/agent/auth.json'), 'mine');

  const place = pretendPlace(home.path);

  await restoreFromBackup(place, '20261101-080000');

  expect(await read(join(agent, 'auth.json'))).toBe('mine');

  const whole = join(backupsFolder(home.path), '20261102-080000');

  await put(join(whole, '.pi/agent/auth.json'), 'whole');
  await put(join(whole, '.pi/agent/sessions/old.jsonl'), 'old session');
  await put(join(agent, 'sessions/new.jsonl'), 'new session');

  await restoreFromBackup(place, '20261102-080000');

  expect(await read(join(agent, 'auth.json'))).toBe('whole');
  expect(await readdir(join(agent, 'sessions'))).toEqual(['new.jsonl']);
});

// A profile and a Pi folder backed up as "then" and changed to "now", with the backup's name.
const changedSinceBackup = async (home: string) => {
  const place = pretendPlace(home);

  await put(join(home, '.config/visor/config.json'), 'then');
  await put(join(home, '.pi/agent/auth.json'), 'then');

  const { name } = await createBackup(place, 'manual');

  await put(join(home, '.config/visor/config.json'), 'now');
  await put(join(home, '.pi/agent/auth.json'), 'now');

  return { place, name };
};

// Moves as usual, except into `target`: the first `times` tries there fail.
const failingInto = (target: string, times: number) => {
  let left = times;

  return async (from: string, to: string) => {
    if (to === target && left-- > 0) throw new Error('The disk said no.');

    await moveEntry(from, to);
  };
};

test('a restore that fails part way puts back everything it moved', async () => {
  await using home = await temporaryHome();

  const { place, name } = await changedSinceBackup(home.path);
  const auth = join(home.path, '.pi/agent/auth.json');

  // The profile goes in, then the backup's sign-ins can't land, after the current ones moved aside.
  await expect(restoreFromBackup(place, name, failingInto(auth, 1))).rejects.toThrow(
    'put back as it was',
  );

  expect(await read(join(home.path, '.config/visor/config.json'))).toBe('now');
  expect(await read(auth)).toBe('now');
  expect(await exists(join(home.path, '.config/visor.restoring'))).toBe(false);
  // The copies it had made are kept with the rest, never deleted.
  expect(await exists(join(await replacedFolder(home.path), 'unfinished'))).toBe(true);
});

test('a restore that cannot move something back says where it is', async () => {
  await using home = await temporaryHome();

  const { place, name } = await changedSinceBackup(home.path);
  const auth = join(home.path, '.pi/agent/auth.json');

  await expect(restoreFromBackup(place, name, failingInto(auth, 2))).rejects.toThrow(
    "couldn't be moved back",
  );

  expect(await read(join(await replacedFolder(home.path), '.pi/agent/auth.json'))).toBe('now');
  expect(await read(join(home.path, '.config/visor/config.json'))).toBe('now');
});

test('restore takes only a backup by its name, and waits out a fresh-user trial', async () => {
  await using home = await temporaryHome();

  const place = pretendPlace(home.path);

  await mkdir(join(home.path, 'elsewhere/.config/visor'), { recursive: true });
  await expect(restoreFromBackup(place, '../elsewhere')).rejects.toThrow('no backup named');

  await put(join(home.path, '.config/visor/config.json'), '{}');

  const { name } = await createBackup(place, 'manual');

  await mkdir(join(home.path, '.visor-fresh-user/stash-20261120-080000'), { recursive: true });
  await expect(restoreFromBackup(place, name)).rejects.toThrow('fresh-user trial');
});
