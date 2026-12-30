import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import config from '../electrobun.config';
import { silentInstall } from './silent-installer';

const temporary = temporaryDirectories('visor-silent-installer-');

const START = 'ELECTROBUN_HEADLESS_CONFIG_V1_START';
const ROOM = 8 + 1024 * 1024;

const slot = Buffer.concat([
  Buffer.from(START),
  Buffer.alloc(ROOM),
  Buffer.from('ELECTROBUN_HEADLESS_CONFIG_V1_END'),
]);

const installer = Buffer.concat([Buffer.from(`MZ ${START} in the code, then `), slot]);

const settingsIn = (program: Uint8Array) => {
  const bytes = Buffer.from(program);
  const at = bytes.lastIndexOf(START) + START.length;
  const length = Number(bytes.readBigUInt64LE(at));

  return JSON.parse(bytes.toString('utf8', at + 8, at + 8 + length)) as Record<string, unknown>;
};

const built = async (hash: string) => {
  const directory = await temporary();

  const write = (name: string, value: string) =>
    Bun.write(join(directory, `stable-win-x64-${name}`), value);

  await write(
    'update.json',
    '{"schemaVersion":1,"identifier":"dev.visor.desktop","channel":"stable","version":"1.2.3","hash":"abc","platform":"win","arch":"x64","artifact":{"file":"stable-win-x64-Visor.tar.zst"}}',
  );
  await write('checksum.json', `{"hash":"${hash}","tarSha256":"${'d'.repeat(64)}","tarSize":1024}`);
  await write('Visor.tar.zst', 'the app');

  return directory;
};

test('the installer fetches the app from its own release, and knows it by its checksum', async () => {
  const files = await silentInstall(await built('abc'), '1.2.3', async () => installer);
  const [name = ''] = Object.keys(files);

  expect(Object.keys(files)).toEqual([
    'Visor-1.2.3-windows-x64-silent.exe',
    'stable-win-x64-update.json',
    'stable-win-x64-Visor.tar.zst',
  ]);
  expect(files[name]).toHaveLength(installer.length);
  expect(settingsIn(files[name] ?? new Uint8Array())).toEqual({
    schemaVersion: 1,
    name: 'Visor',
    identifier: 'dev.visor.desktop',
    channel: 'stable',
    platform: 'win',
    arch: 'x64',
    baseUrl: 'https://github.com/ChadLefort/visor/releases/download/v1.2.3',
  });
  expect(JSON.parse(String(files['stable-win-x64-update.json']))).toMatchObject({
    hash: 'abc',
    artifact: {
      file: 'stable-win-x64-Visor.tar.zst',
      tarSha256: 'd'.repeat(64),
      tarSize: 1024,
    },
  });
});

test('the app names the address the installer looks for, without which it refuses the app', async () => {
  const { version } = config.app;
  const files = await silentInstall(await built('abc'), version, async () => installer);

  expect(settingsIn(Object.values(files)[0] ?? new Uint8Array()).baseUrl).toBe(
    config.release.baseUrl,
  );
});

test('refuses what two builds left behind, and an installer without one place for its settings', async () => {
  await expect(silentInstall(await built('def'), '1.2.3', async () => installer)).rejects.toThrow(
    'two different builds',
  );

  for (const program of [Buffer.from(START), Buffer.concat([installer, slot])]) {
    await expect(silentInstall(await built('abc'), '1.2.3', async () => program)).rejects.toThrow(
      'exactly once',
    );
  }
});
