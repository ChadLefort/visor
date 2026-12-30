import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, readdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { releaseFiles } from '../release/release-files';
import { git } from '../repo';
import { buildMacFiles, unfinished } from './build-mac-files';

const names = releaseFiles('0.1.0').mac;
const [dmg = '', terminal = ''] = names;

const temporary = temporaryDirectories('visor-build-mac-files-');

const commit = (repository: string, message: string) => {
  git(repository, ['add', '-A']);
  git(repository, [
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.test',
    'commit',
    '-qm',
    message,
  ]);

  return git(repository, ['rev-parse', 'HEAD'])?.trim() ?? '';
};

const setUp = async () => {
  const root = await temporary();
  const repository = join(root, 'repository');
  const directory = join(root, 'files');

  await mkdir(repository);
  git(repository, ['init', '-q']);
  await Bun.write(join(repository, '.gitignore'), 'desktop-release\n');
  await Bun.write(join(repository, 'source.txt'), 'tagged');

  const tagged = commit(repository, 'tagged');

  await Bun.write(join(repository, 'source.txt'), 'later');
  commit(repository, 'later');

  const built: string[] = [];
  const symbolsSent: string[] = [];

  const build = async (wanted: readonly string[], breaks?: string) =>
    buildMacFiles({
      names: wanted,
      version: '0.1.0',
      commit: tagged,
      directory,
      repository,
      signing: { APPLE_ID: 'ada', APPLE_APP_PASSWORD: 'secret' },
      run: async (command, cwd, env) => {
        const name = command.includes('mac:release')
          ? dmg
          : command.includes('terminal:package')
            ? terminal
            : undefined;

        if (!name) {
          expect(env).not.toHaveProperty('APPLE_APP_PASSWORD');

          if (command.includes('ios:dsyms') && command.includes('--mac')) {
            for (const path of command.filter((argument) => isAbsolute(argument))) {
              symbolsSent.push(...(await readdir(path).catch(() => [])));
            }
          }

          return;
        }

        if (name === breaks) throw new Error('Apple is away.');

        const source = await Bun.file(join(cwd, 'source.txt')).text();
        const digest = new Bun.CryptoHasher('sha256').update(source).digest('hex');
        const path = join(cwd, 'apps/app/desktop-release', name);

        built.push(name);

        if (name === dmg) {
          const derived = command[command.indexOf('--derived-data') + 1] ?? '';

          await Bun.write(join(derived, 'Build/Products/Release/VisorMac.app.dSYM'), 'symbols');
        }

        await Bun.write(path, source);
        await Bun.write(`${path}.sha256`, `${digest}  ${name}\n`);
      },
    });

  return { repository, directory, build, built, symbolsSent };
};

test('builds the tagged commit, whatever the clone has checked out, and cleans up', async () => {
  const { repository, directory, build } = await setUp();

  await Bun.write(join(repository, 'source.txt'), 'not committed');
  await build(names);

  expect(await Bun.file(join(directory, dmg)).text()).toBe('tagged');
  expect(await unfinished(names, directory)).toEqual([]);
  expect(existsSync(join(directory, 'checkout'))).toBe(false);
  expect(git(repository, ['worktree', 'list'])?.trim().split('\n')).toHaveLength(1);
});

test('after a failure only what is left builds, from the tagged commit again', async () => {
  const { directory, build, built } = await setUp();

  await expect(build(names, terminal)).rejects.toThrow('Apple is away.');
  expect(await unfinished(names, directory)).toEqual([terminal]);

  await Bun.write(join(directory, 'checkout/source.txt'), 'changed since');
  await build([terminal]);

  expect(built).toEqual([dmg, terminal]);
  expect(await Bun.file(join(directory, terminal)).text()).toBe('tagged');
});

test('a file cut short counts as not built', async () => {
  const { directory, build } = await setUp();

  await build(names);
  await Bun.write(join(directory, dmg), 'tag');

  expect(await unfinished(names, directory)).toEqual([dmg]);
});

test("a new Mac app's crash symbols go to Sentry before they're deleted, and only with it", async () => {
  const { build, symbolsSent } = await setUp();

  await build([terminal]);
  expect(symbolsSent).toEqual([]);

  await build([dmg]);
  expect(symbolsSent).toEqual(['VisorMac.app.dSYM']);
});
