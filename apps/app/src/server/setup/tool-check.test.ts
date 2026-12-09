import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AppManifest } from '@visor/shared/build/app-manifest';
import { requireTestHome } from '@visor/testing/isolation/isolation';

import { checkTools, linkTool } from './tool-check';
import type { ToolRunner } from './tool-check';

const testHome = requireTestHome();
const testShell = process.env.SHELL;
const cleanup: string[] = [];

afterEach(async () => {
  process.env.HOME = testHome;

  if (testShell === undefined) delete process.env.SHELL;
  else process.env.SHELL = testShell;

  for (const path of cleanup.splice(0)) await rm(path, { recursive: true, force: true });
});

const directory = async () => {
  const path = await mkdtemp(join(tmpdir(), 'visor-tools-'));

  cleanup.push(path);

  return path;
};

// oxlint-disable-next-line visor/comments -- login shells print profile output before the command runs
// The owner's home, and a login shell whose profile greets them before it reports Terminal's PATH.
const terminal = async (path: (home: string) => string) => {
  const home = await directory();
  const shell = join(await directory(), 'zsh');

  await writeFile(
    shell,
    `#!/bin/sh\necho 'Welcome back!'\nPATH='${path(home)}' /bin/sh -c "$2"\n`,
    { mode: 0o755 },
  );
  process.env.HOME = home;
  process.env.SHELL = shell;

  return home;
};

test('each tool is installed or not, signed in where it has a sign-in, with what to run', async () => {
  const own = join(await directory(), 'visor');
  const calls: string[] = [];

  await writeFile(own, '#!/bin/sh\n', { mode: 0o755 });

  const run: ToolRunner = async (command, args) => {
    calls.push([command, ...args].join(' '));

    if (command === 'jira') return { ok: false, output: '' };

    if (command === 'gh' && args[0] === 'auth') return { ok: false, output: '' };

    return { ok: true, output: `${command} 1.2.3\nmore` };
  };

  const checks = await checkTools({ run, ownCli: own, platform: 'darwin' });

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
    { tool: 'visor', installed: true, version: `${own} 1.2.3` },
  ]);

  expect(calls).toContain(`${own} --version`);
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
  const bundled = await directory();

  await writeFile(join(bundled, 'visor'), '');

  const run: ToolRunner = async (command) => ({ ok: true, output: `${command} 3.0.0` });
  const checks = await checkTools({ run, bundled, manifest, ownCli: '' });

  expect(checks.find((check) => check.tool === 'visor')).toMatchObject({
    bundled: true,
    linkable: true,
  });
  expect(checks.map((check) => check.tool)).toEqual(['git', 'gh', 'jira', 'visor']);

  // Terminal's PATH lacks ~/.local/bin, so the link says what to add.
  const home = await terminal(() => '/usr/bin:/bin');
  const bundle = { tools: bundled, manifest };
  const linked = await linkTool('visor', bundle);

  expect(linked.path).toBe(join(home, '.local/bin/visor'));
  expect(await readlink(linked.path)).toBe(join(bundled, 'visor'));
  expect(linked.addToPath).toEqual({
    line: 'export PATH="$HOME/.local/bin:$PATH"',
    profile: '~/.zshrc',
  });
  await expect(linkTool('visor', bundle)).rejects.toThrow('already exists');
  await expect(linkTool('visor', { tools: bundled })).rejects.toThrow();
});

test("runs the owner's VISOR_CLI_PATH visor, and reports one it can't use", async () => {
  const bundled = await directory();
  const own = join(await directory(), 'visor');

  await writeFile(join(bundled, 'visor'), '');
  await writeFile(own, '#!/bin/sh\n', { mode: 0o755 });

  const calls: string[] = [];

  const run: ToolRunner = async (command) => {
    calls.push(command);

    return { ok: true, output: `${command} 3.0.0` };
  };

  const visor = async (ownCli: string) =>
    (await checkTools({ run, bundled, manifest, ownCli })).find((check) => check.tool === 'visor');

  expect(await visor(own)).toEqual({ tool: 'visor', installed: true, version: `${own} 3.0.0` });
  expect(calls).toContain(own);
  expect(await visor('bin/visor')).toEqual({
    tool: 'visor',
    installed: false,
    fix: "VISOR_CLI_PATH has to be an absolute path, and bin/visor isn't.",
  });
});

test("with ~/.local/bin already on the login shell's PATH, the link needs nothing more", async () => {
  const bundled = await directory();

  await writeFile(join(bundled, 'visor'), '');
  await terminal((home) => `${join(home, '.local/bin')}:/usr/bin`);

  const linked = await linkTool('visor', { tools: bundled, manifest });

  expect(linked.addToPath).toBeUndefined();
});

test('a release without providers offers its visor for Terminal, and a checkout lists it', async () => {
  const bundled = await directory();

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
