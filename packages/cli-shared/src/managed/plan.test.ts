import { afterEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  containerPackageCommands,
  getInstallCommand,
  getPackageBinaryCommand,
  getPackageManager,
  getPackageManagerLockfile,
  getRebuildCommand,
  getUpgradeCommand,
  planServices,
} from '@visor/cli-shared/managed/plan';

const tempDirs: string[] = [];

const createTempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'package-manager-'));

  tempDirs.push(dir);

  return dir;
};

afterEach(() => {
  tempDirs.splice(0).forEach((dir) => {
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('package manager detection', () => {
  it.each([
    ['bun.lock', 'bun'],
    ['bun.lockb', 'bun'],
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['package-lock.json', 'npm'],
  ] as const)('detects %s', (lockfile, manager) => {
    const cwd = createTempDir();

    writeFileSync(join(cwd, lockfile), '');

    expect(getPackageManager(cwd)).toBe(manager);
    expect(getPackageManagerLockfile(cwd)).toBe(lockfile);
  });

  it('prefers packageManager declaration', () => {
    const cwd = createTempDir();

    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ packageManager: 'pnpm@10.0.0' }));
    writeFileSync(join(cwd, 'bun.lock'), '');

    expect(getPackageManager(cwd)).toBe('pnpm');
    expect(getInstallCommand(cwd)).toEqual({ command: 'pnpm', args: ['install'], manager: 'pnpm' });
  });

  it.each([
    [undefined, 'yarn.lock', ['install', '--frozen-lockfile']],
    ['yarn@1.22.22', 'yarn.lock', ['install', '--frozen-lockfile']],
    ['yarn@4.0.0', 'yarn.lock', ['install', '--immutable']],
    ['pnpm@10.0.0', 'yarn.lock', ['install']],
    [undefined, 'package-lock.json', ['ci']],
  ] as const)(
    'with packageManager %p and %s, a frozen install runs %p',
    (packageManager, lockfile, args) => {
      const cwd = createTempDir();

      writeFileSync(join(cwd, 'package.json'), JSON.stringify({ packageManager }));
      writeFileSync(join(cwd, lockfile), '');

      expect(getInstallCommand(cwd, { frozen: true }).args).toEqual([...args]);
    },
  );

  it('detects the workspace package manager from a nested package', () => {
    const cwd = createTempDir();
    const packageDirectory = join(cwd, 'packages', 'ui');

    mkdirSync(packageDirectory, { recursive: true });
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ packageManager: 'pnpm@11.15.1' }));
    writeFileSync(join(cwd, 'pnpm-lock.yaml'), '');

    expect(getPackageManager(packageDirectory)).toBe('pnpm');
    expect(getPackageManagerLockfile(packageDirectory)).toBe('../../pnpm-lock.yaml');
    expect(getPackageBinaryCommand(packageDirectory, 'nx', ['reset'])).toEqual({
      command: 'pnpm',
      args: ['exec', 'nx', 'reset'],
      manager: 'pnpm',
    });
  });

  it('detects a Bun workspace from a nested package', () => {
    const cwd = createTempDir();
    const packageDirectory = join(cwd, 'packages', 'ui');

    mkdirSync(packageDirectory, { recursive: true });
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ packageManager: 'bun@1.3.14' }));
    writeFileSync(join(cwd, 'bun.lock'), '');

    expect(getPackageManager(packageDirectory)).toBe('bun');
    expect(getPackageManagerLockfile(packageDirectory)).toBe('../../bun.lock');
    expect(getPackageBinaryCommand(packageDirectory, 'nx', ['reset'])).toEqual({
      command: 'bunx',
      args: ['--no-install', 'nx', 'reset'],
      manager: 'bun',
    });
  });

  it('detects pnpm from the workspace manifest without a lockfile', () => {
    const cwd = createTempDir();
    const packageDirectory = join(cwd, 'packages', 'ui');

    mkdirSync(packageDirectory, { recursive: true });
    writeFileSync(join(cwd, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');

    expect(getPackageManager(packageDirectory)).toBe('pnpm');
    expect(getPackageManagerLockfile(packageDirectory)).toBeNull();
  });

  it.each([
    ['bun.lock', { command: 'bunx', args: ['--no-install', 'nx', 'reset'], manager: 'bun' }],
    [
      'package-lock.json',
      { command: 'npx', args: ['--no-install', 'nx', 'reset'], manager: 'npm' },
    ],
    ['pnpm-lock.yaml', { command: 'pnpm', args: ['exec', 'nx', 'reset'], manager: 'pnpm' }],
    ['yarn.lock', { command: 'yarn', args: ['exec', 'nx', 'reset'], manager: 'yarn' }],
  ] as const)('uses the %s package binary runner', (lockfile, expected) => {
    const cwd = createTempDir();

    writeFileSync(join(cwd, lockfile), '');

    expect(getPackageBinaryCommand(cwd, 'nx', ['reset'])).toEqual<unknown>(expected);
  });

  it('uses manager-specific rebuild commands', () => {
    const npmDir = createTempDir();
    const pnpmDir = createTempDir();
    const bunDir = createTempDir();

    writeFileSync(join(npmDir, 'package-lock.json'), '');
    writeFileSync(join(pnpmDir, 'pnpm-lock.yaml'), '');
    writeFileSync(join(bunDir, 'bun.lock'), '');

    expect(getRebuildCommand(npmDir, 'bcrypt')).toEqual({
      command: 'npm',
      args: ['rebuild', 'bcrypt', '--ignore-scripts=false'],
    });
    expect(getRebuildCommand(pnpmDir, 'bcrypt')).toEqual({
      command: 'pnpm',
      args: ['rebuild', 'bcrypt'],
    });
    expect(getRebuildCommand(bunDir, 'bcrypt')).toBeNull();
  });
});

describe('service planning', () => {
  const provider = {
    services: [
      { id: 'database', kind: 'api' as const, dependencies: [], setupFiles: [] },
      { id: 'api', kind: 'api' as const, dependencies: ['database'], setupFiles: [] },
      { id: 'web', kind: 'client' as const, dependencies: ['api'], setupFiles: [] },
    ],
  };

  it('starts prerequisites before their dependents and includes each service once', () => {
    expect(planServices(provider, ['web', 'api', 'web'])).toEqual(['database', 'api', 'web']);
  });

  it('rejects unknown services and cycles before launching anything', () => {
    expect(() => planServices(provider, ['unknown'])).toThrow('Unknown service: unknown');
    expect(() =>
      planServices({ services: [{ ...provider.services[0], dependencies: ['database'] }] }, [
        'database',
      ]),
    ).toThrow('Cyclic service dependency: database');
  });
});

describe('container package commands', () => {
  it('uses a declared manager instead of a stale lockfile from another manager', () => {
    const cwd = createTempDir();

    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ packageManager: 'pnpm@10.0.0' }));
    writeFileSync(join(cwd, 'bun.lock'), '');
    expect(containerPackageCommands(cwd)).toEqual({
      install: 'corepack enable && pnpm install',
      dev: ['pnpm', 'run', 'dev'],
    });
  });

  it('uses the ancestor workspace manager and its lockfile', () => {
    const cwd = createTempDir();
    const nested = join(cwd, 'packages', 'ui');

    mkdirSync(nested, { recursive: true });
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ packageManager: 'yarn@4.0.0' }));
    writeFileSync(join(cwd, 'yarn.lock'), '');
    expect(containerPackageCommands(nested)).toEqual({
      install: 'corepack enable && yarn install --immutable',
      dev: ['yarn', 'run', 'dev'],
    });
  });

  it('uses ordinary install without a lockfile and quotes the declared Bun version', () => {
    const cwd = createTempDir();

    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ packageManager: 'bun@1.4.4' }));
    expect(containerPackageCommands(cwd)).toEqual({
      install: "command -v bun >/dev/null || npm install --global 'bun@1.4.4'; bun install",
      dev: ['bun', 'run', 'dev'],
    });
  });
});

describe('package upgrades', () => {
  it.each([
    ['pnpm@11.22.0', '-w'],
    ['yarn@1.22.22', undefined],
    ['yarn@4.0.0', undefined],
    ['bun@1.4.4', undefined],
    ['npm@11.0.0', undefined],
  ] as const)('targets the workspace root with %s', (packageManager, rootFlag) => {
    const cwd = createTempDir();
    const manager = packageManager.split('@')[0];

    writeFileSync(
      join(cwd, 'package.json'),
      JSON.stringify({
        packageManager,
        private: true,
        workspaces: ['packages/*'],
        devDependencies: { typescript: '5.8.0' },
      }),
    );

    if (manager === 'pnpm') {
      writeFileSync(join(cwd, 'pnpm-workspace.yaml'), 'packages: [packages/*]');
    }

    expect(getUpgradeCommand(cwd, 'typescript', '5.9.0', true)).toEqual<unknown>({
      command: manager,
      args: [
        manager === 'npm' ? 'install' : 'add',
        'typescript@5.9.0',
        ...(rootFlag ? [rootFlag] : []),
        manager === 'npm' ? '--save-dev' : '--dev',
      ],
    });

    const nested = join(cwd, 'packages', 'app');

    mkdirSync(nested, { recursive: true });
    writeFileSync(join(nested, 'package.json'), '{}');
    expect(getUpgradeCommand(nested, 'typescript', '5.9.0', false)).toEqual<unknown>({
      command: manager,
      args: [manager === 'npm' ? 'install' : 'add', 'typescript@5.9.0'],
    });
  });

  it('does not add a root flag to a standalone pnpm project', () => {
    const cwd = createTempDir();

    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ packageManager: 'pnpm@11.22.0' }));
    expect(getUpgradeCommand(cwd, 'react', '19.0.0', false)).toEqual({
      command: 'pnpm',
      args: ['add', 'react@19.0.0'],
    });
  });
});
