import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { cliBuild, cliExecutable, cliInUse } from './executable';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

test('source and bundled server modules resolve this checkout’s dist binary', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-cli-path-'));

  directories.push(root);
  await mkdir(join(root, 'apps', 'cli'), { recursive: true });
  await writeFile(join(root, 'apps', 'cli', 'package.json'), '{}');

  for (const module of ['src/server/cli', 'dist/server/assets']) {
    expect(cliExecutable({ from: join(root, module), bundled: '', named: '' })).toBe(
      join(root, 'apps', 'cli', 'dist', 'visor'),
    );
  }
});

test('packaged programs come from the app bundle without VISOR_CLI_PATH', () => {
  expect(
    cliExecutable({
      from: '/unrelated',
      bundled: '/Applications/Visor.app/Contents/Resources/app/bin',
      named: '',
    }),
  ).toBe('/Applications/Visor.app/Contents/Resources/app/bin/visor');
  expect(() => cliExecutable({ from: '/', bundled: '', named: '' })).toThrow('bun run cli:build');
});

test('VISOR_CLI_PATH names the visor the app runs, in place of the bundled or checkout one', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-cli-own-'));
  const own = join(root, 'my-visor');

  directories.push(root);
  await writeFile(own, '#!/bin/sh\n', { mode: 0o755 });

  expect(
    cliExecutable({ from: '/unrelated', bundled: '/Applications/Visor.app/bin', named: own }),
  ).toBe(own);
  expect(cliExecutable({ from: '/', bundled: '', named: own })).toBe(own);
  expect(await cliInUse({ from: '/', bundled: '', named: own })).toEqual({
    source: 'own',
    path: own,
  });
});

test('an unusable VISOR_CLI_PATH is an error, never another visor', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-cli-own-'));
  const plain = join(root, 'plain');

  directories.push(root);
  await writeFile(plain, 'not a program', { mode: 0o644 });

  const cases = [
    ['visor', 'has to be an absolute path'],
    ['~/bin/visor', 'has to be an absolute path'],
    [join(root, 'missing'), "doesn't exist"],
    [root, "isn't a file"],
    [plain, "isn't executable"],
  ] as const;

  for (const [named, problem] of cases) {
    const places = { from: '/', bundled: '/Applications/Visor.app/bin', named };

    expect(() => cliExecutable(places)).toThrow(problem);
    expect(await cliBuild(() => cliExecutable(places))).toBe(undefined);
    expect(await cliInUse(places)).toEqual({
      source: 'own',
      path: named,
      problem: expect.stringContaining(problem),
    });
  }
});

test('the build key follows the named file, so a rebuilt visor is asked again', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-cli-own-'));
  const own = join(root, 'visor');

  directories.push(root);
  await writeFile(own, '#!/bin/sh\n', { mode: 0o755 });

  const places = { from: '/', bundled: '', named: own };
  const first = await cliBuild(() => cliExecutable(places));

  await writeFile(own, '#!/bin/sh\necho rebuilt\n', { mode: 0o755 });

  const second = await cliBuild(() => cliExecutable(places));

  expect(first?.executable).toBe(own);
  expect(second?.build).not.toBe(first?.build);
});

test('says which visor is in use, and when the bundled or checkout one is missing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-cli-path-'));

  directories.push(root);
  await mkdir(join(root, 'apps', 'cli', 'dist'), { recursive: true });
  await writeFile(join(root, 'apps', 'cli', 'package.json'), '{}');

  expect(await cliInUse({ from: root, bundled: '', named: '' })).toEqual({
    source: 'checkout',
    problem: expect.stringContaining('bun run cli:build'),
  });
  expect(await cliInUse({ from: root, bundled: join(root, 'bin') })).toEqual({
    source: 'bundled',
    problem: expect.stringContaining('Reinstall Visor'),
  });

  await writeFile(join(root, 'apps', 'cli', 'dist', 'visor'), '#!/bin/sh\n', { mode: 0o755 });
  expect(await cliInUse({ from: root, bundled: '', named: '' })).toEqual({ source: 'checkout' });
});
