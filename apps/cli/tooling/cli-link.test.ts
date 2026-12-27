import { afterEach, beforeEach, expect, it } from 'bun:test';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { manageCliLink } from './cli-link';

let root: string;
let repo: string;
let bin: string;
let skills: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'pi-cli-install-'));
  repo = join(root, 'checkout');
  bin = join(root, 'bin');
  skills = join(root, 'skills');
  await mkdir(bin);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const binary = () => join(repo, 'apps/cli/dist/visor');
const run = (...args: string[]) => manageCliLink(args, repo, bin, skills);

const build = async () => {
  await mkdir(join(repo, 'apps/cli/dist'), { recursive: true });
  await writeFile(binary(), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
};

it('installs visor, is idempotent and uninstalls its own link', async () => {
  await build();
  expect(await run('install')).toContain('Installed');
  expect(await readlink(join(bin, 'visor'))).toBe(binary());
  expect(await run('install')).toContain('Already installed');
  expect(await run('uninstall')).toContain('Removed');
  expect(await run('uninstall')).toContain('Not installed');
});

it('adds the visor-cli skill with the link and removes it with the link', async () => {
  const skill = join(skills, 'visor-cli/SKILL.md');

  await build();
  expect(await run('install')).toContain(`Added the visor-cli skill in ${skills}`);
  expect(await readFile(skill, 'utf8')).toContain('name: visor-cli');
  expect(await run('install')).toContain('Left alone the visor-cli skill');
  expect(await run('uninstall')).toContain(`Removed the visor-cli skill in ${skills}`);
  expect(await lstat(join(skills, 'visor-cli')).catch(() => null)).toBeNull();
});

it('keeps a visor-cli skill the owner changed or made, on install and uninstall', async () => {
  const skill = join(skills, 'visor-cli/SKILL.md');

  await build();
  await run('install');
  await writeFile(skill, 'changed');
  await run('install');
  expect(await run('uninstall')).toContain('Left alone');
  expect(await readFile(skill, 'utf8')).toBe('changed');

  await rm(skills, { recursive: true });
  await mkdir(join(skills, 'visor-cli'), { recursive: true });
  await writeFile(skill, 'my own');
  expect(await run('install')).toContain('Left alone');
  await run('uninstall');
  expect(await readFile(skill, 'utf8')).toBe('my own');
});

it('still links visor when the skill cannot be written', async () => {
  await build();
  await writeFile(skills, 'a file, not a folder');
  expect(await run('install')).toContain("Couldn't change the visor-cli skill");
  expect(await readlink(join(bin, 'visor'))).toBe(binary());
});

it.each([[], ['install', 'visor'], ['install', 'other'], ['uninstall', 'cl'], ['remove']])(
  'rejects malformed arguments %j',
  async (...args) => {
    await expect(run(...args)).rejects.toThrow('Usage:');
  },
);

it('requires an executable binary and points to the build command', async () => {
  await expect(run('install')).rejects.toThrow('bun run cli:build');
  await build();
  await chmod(binary(), 0o644);
  await expect(run('install')).rejects.toThrow('Missing executable');
  expect(await lstat(join(bin, 'visor')).catch(() => null)).toBeNull();
});

it('refuses to overwrite a regular file and leaves it on uninstall', async () => {
  await build();
  await writeFile(join(bin, 'visor'), 'foreign');
  await expect(run('install')).rejects.toThrow('Refusing to overwrite');
  expect(await run('uninstall')).toContain('untouched');
  expect(await readFile(join(bin, 'visor'), 'utf8')).toBe('foreign');
});

it.each([false, true])(
  'protects another checkout link, including a missing target (%s)',
  async (missing) => {
    await build();

    const foreign = join(root, 'another-checkout', 'apps/cli/dist/visor');

    if (!missing) {
      await mkdir(join(root, 'another-checkout', 'apps/cli/dist'), { recursive: true });
      await writeFile(foreign, 'foreign');
    }

    const target = relative(bin, foreign);

    await symlink(target, join(bin, 'visor'));
    await expect(run('install')).rejects.toThrow('Refusing to overwrite');
    expect(await run('uninstall')).toContain('untouched');
    expect(await readlink(join(bin, 'visor'))).toBe(target);
  },
);

it.each([false, true])(
  'recognizes relative owned links with or without the dist directory (%s)',
  async (missing) => {
    await build();
    await symlink(relative(bin, binary()), join(bin, 'visor'));

    if (missing) await rm(join(repo, 'apps/cli/dist'), { recursive: true });
    else expect(await run('install')).toContain('Already installed');

    expect(await run('uninstall')).toContain('Removed');
  },
);

it('recognizes relative links through a symlinked checkout and bin directory', async () => {
  await build();
  await symlink(repo, join(root, 'checkout-alias'));

  const aliases = join(root, 'aliases');

  await mkdir(aliases);
  await symlink(bin, join(aliases, 'bin'));
  await symlink('../checkout-alias/apps/cli/dist/visor', join(bin, 'visor'));

  expect(await manageCliLink(['uninstall'], repo, join(aliases, 'bin'))).toContain('Removed');
});

it.each([
  [false, false],
  [false, true],
  [true, false],
  [true, true],
])(
  'protects foreign symlink/.. targets (absolute=%s, missing binary=%s)',
  async (absolute, missingBinary) => {
    await build();

    const foreign = join(root, 'foreign');

    await mkdir(join(foreign, 'child'), { recursive: true });
    await mkdir(join(foreign, 'apps/cli/dist'), { recursive: true });
    await symlink(join(foreign, 'child'), join(repo, 'hop'));

    if (!missingBinary) await writeFile(join(foreign, 'apps/cli/dist/visor'), 'foreign');

    const target = `${absolute ? repo : '../checkout'}/hop/../apps/cli/dist/visor`;

    await symlink(target, join(bin, 'visor'));
    await expect(run('install')).rejects.toThrow('Refusing to overwrite');
    expect(await run('uninstall')).toContain('untouched');
    expect(await readlink(join(bin, 'visor'))).toBe(target);
  },
);

it.each([
  [false, false],
  [false, true],
  [true, false],
  [true, true],
])(
  'recognizes owned symlink/.. targets (absolute=%s, missing binary=%s)',
  async (absolute, missingBinary) => {
    await build();
    await mkdir(join(repo, 'child'));
    await mkdir(join(root, 'detour'));
    await symlink(join(repo, 'child'), join(root, 'detour/hop'));

    const target = `${absolute ? root : '..'}/detour/hop/../apps/cli/dist/visor`;

    await symlink(target, join(bin, 'visor'));

    if (missingBinary) await rm(binary());
    else expect(await run('install')).toContain('Already installed');

    expect(await run('uninstall')).toContain('Removed');
  },
);

it.each([false, true])(
  'protects symlink/.. targets with a missing intermediate destination (absolute=%s)',
  async (absolute) => {
    await build();
    await symlink(join(root, 'missing-foreign/child'), join(repo, 'hop'));

    const target = `${absolute ? repo : '../checkout'}/hop/../apps/cli/dist/visor`;

    await symlink(target, join(bin, 'visor'));
    await expect(run('install')).rejects.toThrow('Refusing to overwrite');
    expect(await readlink(join(bin, 'visor'))).toBe(target);
    expect(await run('uninstall')).toContain('untouched');
    expect(await readlink(join(bin, 'visor'))).toBe(target);
  },
);

it('does not create a bin directory on uninstall', async () => {
  const absent = join(root, 'absent');

  expect(await manageCliLink(['uninstall'], repo, absent, skills)).toContain('Not installed');
  expect(await lstat(absent).catch(() => null)).toBeNull();
});

// Through Bun.spawn rather than Bun.$, whose children the isolation guard can't see.
const script = async (...args: string[]) => {
  const child = Bun.spawn([process.execPath, 'run', ...args], {
    env: { ...process.env, BIN_DIR: bin, HOME: root },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { stdout, stderr, code };
};

it('runs the package scripts with an isolated BIN_DIR', async () => {
  const result = await script('cli:uninstall');

  expect(result.code).toBe(0);
  expect(result.stdout).toContain(join(bin, 'visor'));

  const invalid = await script('cli:install', 'invalid');

  expect(invalid.code).toBe(1);
  expect(invalid.stderr).toContain('Usage:');
});
