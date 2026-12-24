import { expect, test } from 'bun:test';
import { chmod, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { freshDirectory } from '@visor/shared/profile/profile-directories.node';
import { exists } from '@visor/shared/profile/profile-files.node';

import { restore, stash } from './fresh';
import { pretendProfile, recordingVisor, temporaryDirectory } from './profile.fixture';

const put = async (path: string, text = 'yours') => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
};

const read = (path: string) => readFile(path, 'utf8');

const putCommand = async (path: string) => {
  await put(path, '#!/bin/sh\n');
  await chmod(path, 0o755);
};

test('a no-pi stash sets everything aside and restore puts it back, keeping the trial', async () => {
  await using home = await temporaryDirectory();
  await using elsewhere = await temporaryDirectory();

  await put(join(home.path, '.config/visor/config.json'));
  await put(join(home.path, '.pi/agent/auth.json'));
  await put(join(home.path, '.agents/skills/a.md'));
  await putCommand(join(home.path, 'bin/pi'));
  await putCommand(join(elsewhere.path, 'pi'));

  const { profile } = pretendProfile(home.path, {
    path: [join(home.path, 'bin'), elsewhere.path].join(':'),
  });

  await stash(profile, 'no-pi');

  for (const gone of ['.config/visor', '.pi', '.agents', 'bin/pi']) {
    expect(await exists(join(home.path, gone))).toBe(false);
  }

  expect(await exists(join(elsewhere.path, 'pi'))).toBe(true);

  await put(join(home.path, '.config/visor/config.json'), 'the trial');
  await restore(profile);

  expect(await read(join(home.path, '.config/visor/config.json'))).toBe('yours');
  expect(await read(join(home.path, '.pi/agent/auth.json'))).toBe('yours');
  expect(await exists(join(home.path, 'bin/pi'))).toBe(true);

  const kept = await readdir(freshDirectory(home.path));

  expect(kept).toHaveLength(1);
  expect(kept[0]).toStartWith('trial-');

  const trial = join(freshDirectory(home.path), kept[0] ?? '');
  const manifest = await read(join(trial, 'manifest.tsv'));

  const item = manifest
    .split('\n')
    .find((line) => line.startsWith(join(home.path, '.config/visor')));

  expect(await read(join(trial, item?.split('\t')[1] ?? '', 'config.json'))).toBe('the trial');
});

test('restore finishes a stash that stopped half way', async () => {
  await using home = await temporaryDirectory();

  const stashed = join(freshDirectory(home.path), 'stash-20261120-090000');
  const config = join(home.path, '.config/visor');
  const pi = join(home.path, '.pi');

  // The profile was moved, and Pi's line was written but its move never happened.
  await put(join(stashed, 'item-01/config.json'));
  await put(join(pi, 'agent/auth.json'));
  await writeFile(join(stashed, 'scenario'), 'no-pi\n');
  await writeFile(join(stashed, 'manifest.tsv'), `${config}\titem-01\n${pi}\titem-02\n`);

  const { profile } = pretendProfile(home.path);

  await restore(profile);

  expect(await read(join(config, 'config.json'))).toBe('yours');
  expect(await read(join(pi, 'agent/auth.json'))).toBe('yours');
  expect(await exists(stashed)).toBe(false);
});

test('refuses a manifest it did not write, before touching anything', async () => {
  await using home = await temporaryDirectory();

  const stashed = join(freshDirectory(home.path), 'stash-20261120-090000');

  await put(join(stashed, 'item-01/config.json'));
  await writeFile(join(stashed, 'manifest.tsv'), `${home.path}/../x\titem-01\n`);

  await expect(restore(pretendProfile(home.path).profile)).rejects.toThrow(
    "isn't one this tool wrote",
  );
  expect(await exists(join(stashed, 'item-01/config.json'))).toBe(true);
});

test('a with-pi stash leaves a plain Pi and carries renewed sign-ins back', async () => {
  await using home = await temporaryDirectory();

  const agent = join(home.path, '.pi/agent');

  await put(
    join(agent, 'auth.json'),
    JSON.stringify({ anthropic: { token: 'old' }, openai: { token: 'kept' } }),
  );
  await put(join(agent, 'models.json'), '{}');
  await put(join(agent, 'settings.json'), '{}');
  await put(join(agent, 'extensions/one.ts'));

  const { profile } = pretendProfile(home.path);

  await stash(profile, 'with-pi');

  expect((await readdir(agent)).sort()).toEqual(['auth.json', 'models.json']);
  expect((await stat(join(agent, 'auth.json'))).mode & 0o777).toBe(0o600);

  await writeFile(
    join(agent, 'auth.json'),
    JSON.stringify({
      anthropic: { token: 'renewed' },
      openai: { token: 'kept' },
      google: { token: 'trial only' },
    }),
  );

  await restore(profile);

  expect(JSON.parse(await read(join(agent, 'auth.json')))).toEqual({
    anthropic: { token: 'renewed' },
    openai: { token: 'kept' },
  });
  expect(await exists(join(agent, 'extensions/one.ts'))).toBe(true);
});

test('each platform sets aside only its own directories', async () => {
  await using home = await temporaryDirectory();

  const mac = join(home.path, 'Library/Application Support/dev.visor.desktop/data');
  const released = join(home.path, 'Library/Application Support/dev.visor.native/data');
  const cache = join(home.path, '.cache/visor/usage.json');

  await put(mac);
  await put(released);
  await put(cache);

  const { profile } = pretendProfile(home.path, { platform: 'linux' });

  await stash(profile, 'no-pi');

  expect(await exists(mac)).toBe(true);
  expect(await exists(cache)).toBe(false);

  await restore(profile);

  const onMac = pretendProfile(home.path, { platform: 'darwin' }).profile;

  await stash(onMac, 'no-pi');

  expect(await exists(mac)).toBe(false);
  expect(await exists(released)).toBe(false);
  expect(await exists(cache)).toBe(false);
});

test('refuses a second stash while one is in place', async () => {
  await using home = await temporaryDirectory();

  await put(join(home.path, '.config/visor/config.json'));

  const { profile } = pretendProfile(home.path);

  await stash(profile, 'no-pi');
  await expect(stash(profile, 'no-pi')).rejects.toThrow('already stashed');
});

test('a stash leaves Visor stopped for first launch, and restore starts it again', async () => {
  await using home = await temporaryDirectory();

  await put(join(home.path, '.config/visor/config.json'));

  const { calls, visor } = recordingVisor();
  const { profile } = pretendProfile(home.path, { visor });

  await stash(profile, 'no-pi');

  expect(calls).toEqual(['stop']);

  await restore(profile);

  expect(calls).toEqual(['stop', 'stop', 'start']);
});
