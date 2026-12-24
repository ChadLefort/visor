import { existsSync } from 'node:fs';
import { cp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { withoutNotaryCredentials } from '@visor/app/desktop/notary-credentials';
import { RELEASE } from '@visor/app/desktop/stage-layout';
import { macDmgName } from '@visor/shared/build/desktop-runtime';
import { terminalPackageName } from '@visor/shared/build/terminal-package.node';

import { git, ROOT } from '../repo';
import { checkedDigest } from './file-checksums';
import type { Signing } from './requirements';

type Run = (command: string[], cwd: string, env: NodeJS.ProcessEnv) => Promise<void>;

const runIn: Run = async (command, cwd, env) => {
  const child = Bun.spawn(command, {
    cwd,
    env,
    stdin: 'ignore',
    stdout: 'inherit',
    stderr: 'inherit',
  });

  if ((await child.exited) !== 0) throw new Error(`${command.slice(1).join(' ')} failed.`);
};

const isExactly = (checkout: string, commit: string) =>
  existsSync(checkout) &&
  git(checkout, ['rev-parse', 'HEAD'])?.trim() === commit &&
  git(checkout, ['status', '--porcelain']) === '';

const removeCheckout = async (checkout: string, repository: string) => {
  git(repository, ['worktree', 'remove', '--force', checkout]);
  await rm(checkout, { recursive: true, force: true });
};

const prepareCheckout = async (checkout: string, commit: string, repository: string) => {
  if (isExactly(checkout, commit)) return;

  if (git(repository, ['cat-file', '-e', `${commit}^{commit}`]) === undefined) {
    throw new Error(`This clone doesn't have the tagged commit ${commit}: git fetch --tags.`);
  }

  await removeCheckout(checkout, repository);

  const added = git(repository, ['worktree', 'add', '--force', '--detach', checkout, commit]);

  if (added === undefined || !isExactly(checkout, commit)) {
    throw new Error(`Git couldn't check out ${commit} in ${checkout}.`);
  }
};

export const unfinished = async (names: readonly string[], directory: string) => {
  const digests = await Promise.all(names.map((name) => checkedDigest(join(directory, name))));

  return names.filter((_, index) => !digests[index]);
};

type Build = {
  names: readonly string[];
  version: string;
  commit: string;
  directory: string;
  signing: Signing;
  repository?: string;
  run?: Run;
};

/**
 * Builds the files in a worktree of the tagged commit, each kept in `directory` once it's whole. The
 * worktree stays after a failure, so the next try compiles only what's left, and goes once all are built.
 */
export const buildMacFiles = async (build: Build) => {
  const { names, version, commit, directory, signing, repository = ROOT, run = runIn } = build;
  const checkout = join(directory, 'checkout');
  const derivedData = join(directory, 'derived-data');
  const bun = process.execPath;
  const env = { ...process.env, ...signing.env };

  const commands: Record<string, string[]> = {
    [macDmgName(version)]: ['mac:release', ...signing.options, '--derived-data', derivedData],
    [terminalPackageName(version, 'macos-arm64')]: [
      '--cwd',
      'apps/app',
      'terminal:package',
      '--release',
      'macos-arm64',
    ],
  };

  await mkdir(directory, { recursive: true });
  await prepareCheckout(checkout, commit, repository);
  await run([bun, 'install', '--frozen-lockfile'], checkout, withoutNotaryCredentials(env));
  await run([bun, 'run', 'notices:check'], checkout, withoutNotaryCredentials(env));

  for (const name of names) {
    const command = commands[name];

    if (!command) throw new Error(`Nothing on this Mac builds ${name}.`);

    await run([bun, 'run', ...command], checkout, env);

    for (const file of [name, `${name}.sha256`]) {
      await cp(join(checkout, 'apps/app', RELEASE, file), join(directory, file));
    }
  }

  await removeCheckout(checkout, repository);
  await rm(derivedData, { recursive: true, force: true });
};
