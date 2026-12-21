import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { safeEnvironment } from './environment';
import { captureGit, filterOverrides, gitEnvironment } from './git';

test('editor subprocesses inherit only the tool environment', () => {
  expect(
    safeEnvironment({
      PATH: '/tools',
      HOME: '/fixture',
      TMPDIR: '/tmp',
      GH_TOKEN: 'secret',
      GIT_CONFIG_GLOBAL: '/config/git',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_PARAMETERS: 'evil',
    }),
  ).toEqual({
    PATH: '/tools',
    HOME: '/fixture',
    TMPDIR: '/tmp',
    LANG: 'en_US.UTF-8',
    GIT_CONFIG_GLOBAL: '/config/git',
    GIT_CONFIG_NOSYSTEM: '1',
  });
});

test('Git inherits authentication, configuration and proxy settings without repository overrides', () => {
  const source = {
    UNSET: undefined,
    PATH: '/tools',
    HOME: '/fixture',
    TMPDIR: '/tmp',
    LANG: 'C',
    SSH_AUTH_SOCK: '/agent.sock',
    XDG_CONFIG_HOME: '/config',
    HTTPS_PROXY: 'http://proxy:8080',
    NO_PROXY: 'localhost',
    GH_TOKEN: 'secret',
    AWS_SECRET_ACCESS_KEY: 'secret',
    GIT_DIR: '/other',
    GIT_WORK_TREE: '/other',
    GIT_COMMON_DIR: '/other',
    GIT_INDEX_FILE: '/other/index',
    GIT_OBJECT_DIRECTORY: '/other/objects',
    GIT_ALTERNATE_OBJECT_DIRECTORIES: '/other/objects',
    GIT_IMPLICIT_WORK_TREE: '0',
    GIT_GRAFT_FILE: '/other/grafts',
    GIT_SHALLOW_FILE: '/other/shallow',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_REPLACE_REF_BASE: 'refs/other',
    GIT_PREFIX: 'other/',
    GIT_INTERNAL_SUPER_PREFIX: 'other/',
    GIT_NAMESPACE: 'other',
    GIT_EXEC_PATH: '/other/bin',
    GIT_EXTERNAL_DIFF: 'evil',
    GIT_LITERAL_PATHSPECS: '1',
    GIT_GLOB_PATHSPECS: '1',
    GIT_NOGLOB_PATHSPECS: '1',
    GIT_ICASE_PATHSPECS: '1',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'core.fsmonitor',
    GIT_CONFIG_VALUE_0: 'evil',
    GIT_CONFIG_PARAMETERS: 'evil',
    GIT_CONFIG: '/other/config',
    GIT_CONFIG_GLOBAL: '/config/git',
    GIT_CONFIG_SYSTEM: '/config/system',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_SSH_COMMAND: 'ssh -F /config/ssh',
    GIT_ASKPASS: '/tools/git-askpass',
    SSH_ASKPASS: '/tools/ssh-askpass',
    NODE_OPTIONS: '--max-old-space-size=4096',
    LD_PRELOAD: '/tools/preload.so',
    DYLD_INSERT_LIBRARIES: '/tools/preload.dylib',
    GIT_NO_LAZY_FETCH: '0',
  };

  expect(gitEnvironment(source)).toEqual({
    PATH: '/tools',
    HOME: '/fixture',
    TMPDIR: '/tmp',
    LANG: 'C',
    SSH_AUTH_SOCK: '/agent.sock',
    XDG_CONFIG_HOME: '/config',
    HTTPS_PROXY: 'http://proxy:8080',
    NO_PROXY: 'localhost',
    GH_TOKEN: 'secret',
    AWS_SECRET_ACCESS_KEY: 'secret',
    GIT_SSH_COMMAND: 'ssh -F /config/ssh',
    GIT_ASKPASS: '/tools/git-askpass',
    SSH_ASKPASS: '/tools/ssh-askpass',
    NODE_OPTIONS: '--max-old-space-size=4096',
    LD_PRELOAD: '/tools/preload.so',
    DYLD_INSERT_LIBRARIES: '/tools/preload.dylib',
    GIT_CONFIG_GLOBAL: '/config/git',
    GIT_CONFIG_SYSTEM: '/config/system',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_NO_LAZY_FETCH: '0',
  });
  expect(source.GIT_NO_LAZY_FETCH).toBe('0');
});

test('shared Git commands allow normal partial-clone lazy fetching', () => {
  expect(gitEnvironment({})).not.toHaveProperty('GIT_NO_LAZY_FETCH');
});

test('glob pathspecs match when the parent environment makes pathspecs literal', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'git-pathspecs-'));

  process.env.GIT_LITERAL_PATHSPECS = '1';

  try {
    await Bun.write(join(directory, 'app/icon.svg'), '<svg />');
    await captureGit(['init', '-q'], { cwd: directory });
    await captureGit(['add', '.'], { cwd: directory });

    const { stdout } = await captureGit(['ls-files', '--', ':(glob)**/icon.svg'], {
      cwd: directory,
    });

    expect(stdout.trim()).toBe('app/icon.svg');
  } finally {
    delete process.env.GIT_LITERAL_PATHSPECS;
    await rm(directory, { recursive: true, force: true });
  }
});

test('filterOverrides encodes filter names containing = and merges with existing GIT_CONFIG_COUNT', () => {
  const existing = {
    CUSTOM: 'keep',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'user.name',
    GIT_CONFIG_VALUE_0: 'Owner',
  };

  expect(filterOverrides('filter.a=b.clean\0filter.a=b.required\0', existing)).toEqual({
    CUSTOM: 'keep',
    GIT_CONFIG_COUNT: '4',
    GIT_CONFIG_KEY_0: 'user.name',
    GIT_CONFIG_VALUE_0: 'Owner',
    GIT_CONFIG_KEY_1: 'filter.a=b.clean',
    GIT_CONFIG_VALUE_1: '',
    GIT_CONFIG_KEY_2: 'filter.a=b.process',
    GIT_CONFIG_VALUE_2: '',
    GIT_CONFIG_KEY_3: 'filter.a=b.required',
    GIT_CONFIG_VALUE_3: 'false',
  });

  expect(filterOverrides('user.name\0', existing)).toEqual(existing);
});
