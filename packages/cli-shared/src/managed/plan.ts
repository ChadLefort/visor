import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import { singleQuote } from '@visor/shared/terminal/shell-quote';

import { readPackageJson } from './package-json';
import { ManagedError } from './provider';
import type { ManagedProvider } from './provider';

type PackageManager = 'bun' | 'npm' | 'pnpm' | 'yarn';

const LOCKFILES: Array<{ file: string; manager: PackageManager }> = [
  { file: 'bun.lock', manager: 'bun' },
  { file: 'bun.lockb', manager: 'bun' },
  { file: 'pnpm-lock.yaml', manager: 'pnpm' },
  { file: 'yarn.lock', manager: 'yarn' },
  { file: 'package-lock.json', manager: 'npm' },
];

const getDeclaredPackageManager = (
  cwd: string,
): { manager: PackageManager; declaration: string } | null => {
  const declaration = readPackageJson(cwd)?.packageManager;
  const name = typeof declaration === 'string' ? declaration.split('@')[0] : '';

  return name === 'bun' || name === 'npm' || name === 'pnpm' || name === 'yarn'
    ? { manager: name, declaration: String(declaration) }
    : null;
};

const packageSelection = (cwd: string): { manager: PackageManager; declaration?: string } => {
  let directory = resolve(cwd);

  while (true) {
    const declared = getDeclaredPackageManager(directory);

    if (declared) return declared;

    if (existsSync(join(directory, 'pnpm-workspace.yaml'))) return { manager: 'pnpm' };

    const lockfileManager = LOCKFILES.find(({ file }) =>
      existsSync(join(directory, file)),
    )?.manager;

    if (lockfileManager) return { manager: lockfileManager };

    const parent = dirname(directory);

    if (parent === directory) return { manager: 'npm' };

    directory = parent;
  }
};

export const getPackageManager = (cwd: string): PackageManager => packageSelection(cwd).manager;

export const getPackageManagerLockfile = (cwd: string): string | null => {
  const manager = getPackageManager(cwd);
  const startDirectory = resolve(cwd);
  let directory = startDirectory;

  while (true) {
    const lockfile = LOCKFILES.find(
      ({ file, manager: owner }) => owner === manager && existsSync(join(directory, file)),
    )?.file;

    if (lockfile) return relative(startDirectory, join(directory, lockfile)) || lockfile;

    const declared = getDeclaredPackageManager(directory);

    const isWorkspaceRoot =
      declared?.manager === manager ||
      (manager === 'pnpm' && existsSync(join(directory, 'pnpm-workspace.yaml')));

    if (isWorkspaceRoot) return null;

    const parent = dirname(directory);

    if (parent === directory) return null;

    directory = parent;
  }
};

// oxlint-disable-next-line visor/comments -- package managers' frozen installs refuse to touch the lockfile
/** A frozen install fails instead of rewriting the lockfile. */
export const getInstallCommand = (cwd: string, { frozen = false } = {}) => {
  const { manager, declaration } = packageSelection(cwd);

  if (!frozen || !getPackageManagerLockfile(cwd)) {
    return { command: manager, args: ['install'], manager };
  }

  if (manager === 'npm') return { command: manager, args: ['ci'], manager };

  const berry = manager === 'yarn' && declaration && !declaration.startsWith('yarn@1.');

  return {
    command: manager,
    args: ['install', berry ? '--immutable' : '--frozen-lockfile'],
    manager,
  };
};

export const getPackageBinaryCommand = (cwd: string, binary: string, args: string[] = []) => {
  const manager = getPackageManager(cwd);

  if (manager === 'bun') {
    return { command: 'bunx', args: ['--no-install', binary, ...args], manager };
  }

  if (manager === 'npm') {
    return { command: 'npx', args: ['--no-install', binary, ...args], manager };
  }

  return { command: manager, args: ['exec', binary, ...args], manager };
};

export const getRebuildCommand = (cwd: string, packageName: string) => {
  const manager = getPackageManager(cwd);

  if (manager === 'npm') {
    return { command: 'npm', args: ['rebuild', packageName, '--ignore-scripts=false'] };
  }

  if (manager === 'pnpm') {
    return { command: 'pnpm', args: ['rebuild', packageName] };
  }

  return null;
};

export const containerPackageCommands = (workspace: string) => {
  const { manager, declaration } = packageSelection(workspace);
  const { command, args } = getInstallCommand(workspace, { frozen: true });
  const install = [command, ...args].join(' ');
  const dev = [manager, 'run', 'dev', ...(manager === 'npm' ? ['--'] : [])];

  if (manager === 'bun') {
    const version = declaration?.slice('bun@'.length) ?? '1.3.3';

    return {
      install: `command -v bun >/dev/null || npm install --global ${singleQuote(`bun@${version}`)}; ${install}`,
      dev,
    };
  }

  if (manager === 'npm') return { install, dev };

  return { install: `corepack enable && ${install}`, dev };
};

export const getUpgradeCommand = (cwd: string, name: string, version: string, isDev: boolean) => {
  const { manager } = packageSelection(cwd);
  const args = [manager === 'npm' ? 'install' : 'add', `${name}@${version}`];

  if (manager === 'pnpm' && existsSync(join(cwd, 'pnpm-workspace.yaml'))) args.push('-w');

  if (isDev) args.push(manager === 'npm' ? '--save-dev' : '--dev');

  return { command: manager, args };
};

export const planServices = (provider: Pick<ManagedProvider, 'services'>, requested: string[]) => {
  const ordered: string[] = [];
  const visiting = new Set<string>();

  const visit = (id: string) => {
    const service = provider.services.find((item) => item.id === id);

    if (!service) throw new ManagedError(`Unknown service: ${id}`);

    if (ordered.includes(id)) return;

    if (visiting.has(id)) throw new ManagedError(`Cyclic service dependency: ${id}`);

    visiting.add(id);
    service.dependencies.forEach(visit);
    visiting.delete(id);
    ordered.push(id);
  };

  requested.forEach(visit);

  return ordered;
};
