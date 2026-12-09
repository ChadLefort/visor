import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { copyLocal, parseDestination, remoteCommands } from './copy-integration';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const tempDirectory = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-ha-copy-'));

  directories.push(directory);

  return directory;
};

test('host:path goes over SSH, and anything else is a local directory', () => {
  expect(parseDestination('ha@homeassistant:/config')).toEqual({
    kind: 'remote',
    host: 'ha@homeassistant',
    path: '/config',
  });
  expect(parseDestination('/srv/ha/config')).toEqual({ kind: 'local', path: '/srv/ha/config' });
  expect(parseDestination('./ha:config').kind).toBe('local');
  expect(() => parseDestination(undefined)).toThrow('configuration.yaml');
  expect(() => parseDestination('  ')).toThrow('configuration.yaml');
});

test('replaces the integration in a local config directory, leaving the rest alone', async () => {
  const config = await tempDirectory();
  const old = join(config, 'custom_components', 'visor');

  await writeFile(join(config, 'configuration.yaml'), 'default_config:\n');
  await mkdir(join(config, 'custom_components', 'other'), { recursive: true });
  await mkdir(old, { recursive: true });
  await writeFile(join(old, 'stale.py'), '');
  await mkdir(join(old, '__pycache__'));
  await writeFile(join(old, '__pycache__', 'api.cpython-314.pyc'), '');

  const target = await copyLocal(config);
  const files = await readdir(target);

  expect(files).toContain('manifest.json');
  expect(files).not.toContain('stale.py');
  expect(files).toContain('__pycache__');
  expect((await readdir(join(config, 'custom_components'))).sort()).toEqual(['other', 'visor']);
  expect(JSON.parse(await readFile(join(target, 'manifest.json'), 'utf8')).domain).toBe('visor');
});

test('refuses a directory that is not a Home Assistant config directory', async () => {
  const directory = await tempDirectory();

  await expect(copyLocal(directory)).rejects.toThrow('no configuration.yaml');
  expect(await readdir(directory)).toEqual([]);
});

test('over SSH it quotes a config path holding a single quote for the remote shell', () => {
  const [, host, script] = remoteCommands(
    { host: 'ha', path: "/home/o'neil/config/" },
    '/src/visor',
  ).unpack;

  expect(host).toBe('ha');
  expect(script).not.toContain("o'neil");
  expect(script).toContain(String.raw`test -f '/home/o'\''neil/config/configuration.yaml'`);
  expect(script).toContain(String.raw`tar -xzf - -C '/home/o'\''neil/config/custom_components'`);
});
