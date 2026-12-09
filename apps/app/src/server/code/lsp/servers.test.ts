import { afterEach, expect, it } from 'bun:test';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { languageServer, noServerReason } from './servers';

const noCopilot = () => undefined;

const directories: string[] = [];

const scratch = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-servers-'));

  directories.push(directory);

  return directory;
};

afterEach(async () => {
  delete process.env.CARGO_HOME;
  delete process.env.CARGO_REGISTRY_TOKEN;
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

// Only the given paths exist, whatever's really installed on this computer.
const onlyThere =
  (...paths: string[]) =>
  async (path: string) =>
    paths.includes(path);

it('takes a language from the fixed list, never something to run', async () => {
  const lookup = { home: '/nobody', path: '/bin', executable: async () => true };

  for (const language of [
    '/bin/sh',
    'sh',
    '../../bin/sh',
    'rust --version',
    'constructor',
    '__proto__',
    'toString',
    '',
  ]) {
    expect(await languageServer(language, noCopilot, lookup)).toBeUndefined();
    expect(noServerReason(language)).toBeUndefined();
  }
});

it('finds a server on the owner’s PATH and no further for one that isn’t there', async () => {
  const found = await languageServer('go', noCopilot, {
    home: '/nobody',
    path: '/somewhere/bin:/other/bin',
    executable: onlyThere('/other/bin/gopls'),
  });

  expect(found?.command).toEqual(['/other/bin/gopls']);
  expect(found?.light).toBeFalsy();

  expect(
    await languageServer('go', noCopilot, {
      home: '/nobody',
      path: '/bin',
      executable: onlyThere(),
    }),
  ).toBeUndefined();
});

it('says what’s missing and how to get it, for the status line', () => {
  expect(noServerReason('rust')).toMatch(/Rust.*rust-analyzer/);
  expect(noServerReason('python')).toMatch(/Python.*pyright or basedpyright/);
});

it('takes pyright first, and basedpyright if that’s all that’s here', async () => {
  const lookup = (...paths: string[]) => ({
    home: '/nobody',
    path: '/tools',
    executable: onlyThere(...paths),
  });

  const both = await languageServer(
    'python',
    noCopilot,
    lookup('/tools/pyright-langserver', '/tools/basedpyright-langserver'),
  );

  const based = await languageServer('python', noCopilot, lookup('/tools/basedpyright-langserver'));

  expect(both?.command).toEqual(['/tools/pyright-langserver', '--stdio']);
  expect(based?.command).toEqual(['/tools/basedpyright-langserver', '--stdio']);
});

it('finds what launchd’s short PATH misses, where Homebrew and its own installer put it', async () => {
  const launchd = '/usr/bin:/bin:/usr/sbin:/sbin';

  const brewed = await languageServer('json', noCopilot, {
    home: '/nobody',
    path: launchd,
    executable: onlyThere('/opt/homebrew/bin/vscode-json-language-server'),
  });

  const installed = await languageServer('go', noCopilot, {
    home: '/Users/me',
    path: launchd,
    executable: onlyThere('/Users/me/go/bin/gopls'),
  });

  expect(brewed?.command[0]).toBe('/opt/homebrew/bin/vscode-json-language-server');
  expect(installed?.command[0]).toBe('/Users/me/go/bin/gopls');
  expect(installed?.env?.PATH?.split(':').at(-1)).toBe('/Users/me/go/bin');
});

it('won’t take a server from a relative PATH entry, which would be the project’s own file', async () => {
  const found = await languageServer('go', noCopilot, {
    home: '/nobody',
    path: '.:node_modules/.bin',
    executable: async (path) => path.endsWith('gopls') && !path.startsWith('/nobody'),
  });

  expect(found?.command[0]).toMatch(/^\//);
  expect(found?.command[0]).not.toContain('node_modules');
});

it('hands the server a PATH without relative entries, so what it runs can’t be the project’s', async () => {
  const path = process.env.PATH;

  process.env.PATH = '.:/usr/bin:node_modules/.bin';

  try {
    const found = await languageServer('go', noCopilot, {
      home: '/nobody',
      path: '/usr/local/bin',
      executable: async (candidate) => candidate === '/usr/local/bin/gopls',
    });

    expect(found?.env?.PATH).toBe('/usr/bin:/usr/local/bin');
  } finally {
    process.env.PATH = path;
  }
});

it('hands on where a toolchain is, and nothing secret beside it', async () => {
  process.env.CARGO_HOME = '/moved/cargo';
  process.env.CARGO_REGISTRY_TOKEN = 'do-not-share';

  const home = await scratch();
  const bin = join(home, '.cargo/bin');

  await mkdir(bin, { recursive: true });
  await writeFile(join(bin, 'rust-analyzer'), '#!/bin/sh\nexit 0\n');
  await chmod(join(bin, 'rust-analyzer'), 0o755);

  const found = await languageServer('rust', noCopilot, { home, path: '/usr/bin' });

  expect(found?.env?.CARGO_HOME).toBe('/moved/cargo');
  expect(JSON.stringify(found)).not.toContain('do-not-share');
});

it('takes rustup’s stub for a component that isn’t installed as no server', async () => {
  const home = await scratch();
  const bin = join(home, '.cargo/bin');

  await mkdir(bin, { recursive: true });
  await writeFile(join(bin, 'rust-analyzer'), '#!/bin/sh\nexit 1\n');
  await chmod(join(bin, 'rust-analyzer'), 0o755);

  expect(await languageServer('rust', noCopilot, { home, path: '/usr/bin' })).toBeUndefined();
});

it('keeps JSON, CSS and HTML out of the heavy servers’ one place', async () => {
  const lookup = { home: '/nobody', path: '/tools', executable: async () => true };

  for (const language of ['json', 'css', 'html']) {
    expect((await languageServer(language, noCopilot, lookup))?.light).toBe(true);
  }

  for (const language of ['python', 'go']) {
    expect((await languageServer(language, noCopilot, lookup))?.light).toBeFalsy();
  }

  expect((await languageServer('typescript', noCopilot))?.light).toBeFalsy();
});

it('runs the Copilot language server the app has, as a lane of its own', async () => {
  const found = await languageServer('copilot', () => '/profile/copilot/server');

  expect(found?.command).toEqual(['/profile/copilot/server', '--stdio']);
  expect(found?.provider).toBe('copilot');
  expect(found?.light).toBeFalsy();
  expect(await languageServer('copilot', noCopilot)).toBeUndefined();
  expect(noServerReason('copilot')).toMatch(/Download .* in Settings, Editor/);
});

it('probes the selected toolchain again when an executable at the same path changes', async () => {
  const home = await scratch();
  const bin = join(home, '.cargo/bin');
  const executable = join(bin, 'rust-analyzer');

  await mkdir(bin, { recursive: true });
  await writeFile(executable, '#!/bin/sh\nexit 0\n');
  await chmod(executable, 0o755);
  expect(await languageServer('rust', noCopilot, { home, path: '/usr/bin' })).toBeDefined();
  await writeFile(executable, '#!/bin/sh\nexit 1\n');
  expect(await languageServer('rust', noCopilot, { home, path: '/usr/bin' })).toBeUndefined();
});
