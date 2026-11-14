import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AppManifest } from '@visor/shared/app-manifest';

import { checkTools, linkTool, shellPath, type ToolRunner } from './tool-check';

const cleanup: string[] = [];

afterEach(async () => {
  for (const path of cleanup.splice(0)) await rm(path, { recursive: true, force: true });
});

const folder = async () => {
  const path = await mkdtemp(join(tmpdir(), 'visor-tools-'));

  cleanup.push(path);

  return path;
};

test('each tool is installed or not, signed in where it has a sign-in, with what to run', async () => {
  const calls: string[] = [];

  const run: ToolRunner = async (command, args) => {
    calls.push([command, ...args].join(' '));

    if (command === 'jira') return { ok: false, output: '' };

    if (command === 'gh' && args[0] === 'auth') return { ok: false, output: '' };

    return { ok: true, output: `${command} 1.2.3\nmore` };
  };

  const checks = await checkTools({
    run,
    executables: { visor: '/opt/bin/visor' },
    platform: 'darwin',
  });

  expect(checks).toEqual([
    { tool: 'git', installed: true, version: 'git 1.2.3' },
    {
      tool: 'gh',
      installed: true,
      signedIn: false,
      version: 'gh 1.2.3',
      fix: 'gh auth login --web',
    },
    { tool: 'jira', installed: false, fix: 'brew install ankitpokhrel/jira-cli/jira-cli' },
    { tool: 'visor', installed: true, version: '/opt/bin/visor 1.2.3' },
  ]);

  // The configured visor runs, and a tool that isn't installed is never asked about its sign-in.
  expect(calls).toContain('/opt/bin/visor --version');
  expect(calls).not.toContain('jira me');
});

test('on Linux, a missing tool points at the system’s packages rather than Xcode or Homebrew', async () => {
  const run: ToolRunner = async (command) =>
    command === 'visor' ? { ok: true, output: 'visor 1.0.0' } : { ok: false, output: '' };

  const fixes = (await checkTools({ run, platform: 'linux' })).map((check) => check.fix);

  expect(fixes.slice(0, 3)).toEqual([
    "Install git with your system's package manager.",
    'Install gh from cli.github.com/packages.',
    'Install jira-cli from github.com/ankitpokhrel/jira-cli/releases.',
  ]);
});

const manifest: AppManifest = { providers: ['anthropic', 'github-copilot'] };

test('a release offers its visor for Terminal', async () => {
  const bundled = await folder();
  const home = await folder();

  await writeFile(join(bundled, 'visor'), '');

  const run: ToolRunner = async (command) => ({ ok: true, output: `${command} 3.0.0` });
  // Neither is on the owner's own PATH, so both run from the app.
  const checks = await checkTools({ run, bundled, manifest, ownCli: '' });

  expect(checks.find((check) => check.tool === 'visor')).toMatchObject({
    bundled: true,
    linkable: true,
  });
  expect(checks.map((check) => check.tool)).toEqual(['git', 'gh', 'jira', 'visor']);

  // Terminal's PATH lacks ~/.local/bin, so the link says what to add.
  const readPath = async () => '/usr/bin:/bin';
  const bundle = { tools: bundled, manifest };
  const linked = await linkTool('visor', bundle, { home, readPath });

  expect(await readlink(linked.path)).toBe(join(bundled, 'visor'));
  expect(linked.addToPath?.line).toBe('export PATH="$HOME/.local/bin:$PATH"');
  await expect(linkTool('visor', bundle, { home, readPath })).rejects.toThrow('already exists');
  await expect(linkTool('visor', { tools: bundled }, { home, readPath })).rejects.toThrow();
});

test("runs the owner's VISOR_CLI_PATH visor, and reports one it can't use", async () => {
  const bundled = await folder();
  const own = join(await folder(), 'visor');

  await writeFile(join(bundled, 'visor'), '');
  await writeFile(own, '#!/bin/sh\n', { mode: 0o755 });

  const calls: string[] = [];

  const run: ToolRunner = async (command) => {
    calls.push(command);

    return { ok: true, output: `${command} 3.0.0` };
  };

  const visor = async (ownCli: string) =>
    (await checkTools({ run, bundled, manifest, ownCli })).find((check) => check.tool === 'visor');

  // The terminal link would be the bundled copy, which isn't the one Visor runs.
  expect(await visor(own)).toEqual({ tool: 'visor', installed: true, version: `${own} 3.0.0` });
  expect(calls).toContain(own);
  expect(await visor('bin/visor')).toEqual({
    tool: 'visor',
    installed: false,
    fix: "VISOR_CLI_PATH has to be an absolute path, and bin/visor isn't.",
  });
});

test("with ~/.local/bin already on Terminal's PATH, the link needs nothing more", async () => {
  const bundled = await folder();
  const home = await folder();

  await writeFile(join(bundled, 'visor'), '');

  const linked = await linkTool(
    'visor',
    { tools: bundled, manifest },
    { home, readPath: async () => `${join(home, '.local/bin')}:/usr/bin` },
  );

  expect(linked.addToPath).toBeUndefined();
});

test('a release without providers offers its visor for Terminal, and a checkout lists it', async () => {
  const bundled = await folder();

  await writeFile(join(bundled, 'visor'), '');

  const run: ToolRunner = async (command) => ({ ok: true, output: command });

  const checks = await checkTools({
    run,
    ownCli: '',
    bundled,
    manifest: {},
  });

  expect(checks.map((check) => check.tool)).toEqual(['git', 'gh', 'jira', 'visor']);
  expect(checks.find((check) => check.tool === 'visor')).toMatchObject({
    bundled: true,
    linkable: true,
  });
  expect((await checkTools({ run, ownCli: '' })).map((check) => check.tool)).toEqual([
    'git',
    'gh',
    'jira',
    'visor',
  ]);
});

test("Terminal's PATH comes from the login shell, past anything its profile prints", async () => {
  const run: ToolRunner = async () => ({
    ok: true,
    output: 'Welcome back!\n__VISOR_PATH__/a/bin:/b/bin__VISOR_PATH__\n',
  });

  expect(await shellPath(run, '/bin/zsh')).toBe('/a/bin:/b/bin');
});
