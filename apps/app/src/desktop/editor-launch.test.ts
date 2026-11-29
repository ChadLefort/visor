import { expect, test } from 'bun:test';

import { EditorPreferencesSchema, EditorTargetSchema } from '@visor/shared/code/editor';
import type { EditorPreferences } from '@visor/shared/code/editor';
import * as z from 'zod';

import { launchEditor, runEditorCommand } from './editor-launch';
import type { EditorCommand, EditorRunner } from './editor-launch';

const home = 'http://127.0.0.1:3141';
const origin = 'https://remote.example:3141';
const target = { project: '/home/me/my project', file: '/home/me/my project/src/a b.ts', line: 42 };
const hosts = [{ origin, ssh: 'work-alias', herdrMachine: 'prepared-work' }];

const fixture = (editor: EditorPreferences['editor'], remote = true) => {
  const commands: EditorCommand[] = [];

  const run: EditorRunner = async (command) => {
    commands.push(command);

    return JSON.stringify({ result: { root_pane: { pane_id: 'pane-123' } } });
  };

  const options = {
    origin: remote ? origin : home,
    home,
    preferences: { editor, hosts },
    target,
    run,
  };

  return { commands, options };
};

test('VS Code opens the SSH project and selected file in one remote window', async () => {
  const { commands, options } = fixture('vscode');

  await launchEditor(options);
  expect(commands).toEqual([
    {
      binary: 'code',
      args: [
        '--new-window',
        '--remote',
        'ssh-remote+work-alias',
        '--folder-uri',
        'vscode-remote://ssh-remote+work-alias/home/me/my%20project',
        '--goto',
        '/home/me/my project/src/a b.ts:42',
      ],
    },
  ]);
});

test('VS Code never replaces the selected project with a workspace-file launch', async () => {
  const { commands, options } = fixture('vscode');

  await expect(
    launchEditor({
      ...options,
      target: { ...target, file: `${target.project}/other.code-workspace` },
    }),
  ).rejects.toThrow('workspace switch');
  expect(commands).toEqual([]);
});

test('SSH mappings are exact instance origins, never an inferred HTTP hostname or local path', async () => {
  const { commands, options } = fixture('vscode');

  options.preferences.hosts = [
    { origin: 'https://remote.example', ssh: 'other-host', herdrMachine: 'other' },
  ];
  await expect(launchEditor(options)).rejects.toThrow('Add an SSH host');
  expect(commands).toEqual([]);
});

test('System default refuses remote files even with a mapping', async () => {
  const { commands, options } = fixture('system');

  await expect(launchEditor(options)).rejects.toThrow('cannot open remote projects');
  expect(commands).toEqual([]);
});

test('Zed opens the selected SSH file and line without forcing a new workspace', async () => {
  const { commands, options } = fixture('zed');

  await launchEditor(options);
  await launchEditor({ ...options, target: { project: target.project, file: target.file } });
  await launchEditor({ ...options, target: { project: target.project } });
  expect(commands).toEqual([
    { binary: 'zed', args: ['ssh://work-alias/home/me/my%20project/src/a%20b.ts:42:1'] },
    { binary: 'zed', args: ['ssh://work-alias/home/me/my%20project/src/a%20b.ts'] },
    { binary: 'zed', args: ['--new', 'ssh://work-alias/home/me/my%20project'] },
  ]);
});

test('Zed keeps remote file URI characters and literal position suffixes separate from the requested line', async () => {
  const { commands, options } = fixture('zed');
  const file = `${target.project}/src/é #?%:42`;

  await launchEditor({ ...options, target: { ...target, file } });
  expect(commands).toEqual([
    {
      binary: 'zed',
      args: ['ssh://work-alias/home/me/my%20project/src/%C3%A9%20%23%3F%25%3A42:42:1'],
    },
  ]);
  expect(commands[0]?.args).not.toContain(target.project);
  expect(commands[0]?.args).not.toContain(file);
});

test('Herdr creates a workspace at the project root, then Neovim in the returned pane over the saved machine', async () => {
  const { commands, options } = fixture('herdr');

  await launchEditor({
    ...options,
    target: { ...target, file: "/home/me/my project/src/a'$(touch nope).ts" },
  });
  expect(commands).toEqual([
    {
      binary: 'herdr',
      args: [
        '--machine',
        'prepared-work',
        'workspace',
        'create',
        '--cwd',
        target.project,
        '--label',
        'my project',
        '--focus',
      ],
    },
    {
      binary: 'herdr',
      args: [
        '--machine',
        'prepared-work',
        'pane',
        'run',
        'pane-123',
        String.raw`nvim +42 -- '/home/me/my project/src/a'\''$(touch nope).ts'`,
      ],
    },
  ]);
  expect(
    commands.some((command) => command.args.includes('--remote') || command.args.includes('add')),
  ).toBe(false);
});

test('Herdr refuses missing saved-machine mappings and malformed pane responses without sending a command', async () => {
  const { commands, options } = fixture('herdr');

  await expect(
    launchEditor({
      ...options,
      preferences: { editor: 'herdr', hosts: [{ origin, ssh: 'work-alias' }] },
    }),
  ).rejects.toThrow('existing Herdr machine label');
  expect(commands).toEqual([]);

  options.preferences.hosts = [{ origin, ssh: 'work-alias', herdrMachine: '' }];
  await expect(launchEditor(options)).rejects.toThrow('Invalid editor target or preferences');
  options.preferences.hosts = [{ origin, ssh: 'work-alias', herdrMachine: 'prepared-work' }];
  await expect(
    launchEditor({
      ...options,
      run: async (command) => {
        commands.push(command);

        return '{"result":{"root_pane":{"pane_id":"x;sh"}}}';
      },
    }),
  ).rejects.toThrow('did not return');
  expect(commands).toHaveLength(1);
});

test('local launches preserve the root and file as individual arguments without a shell', async () => {
  for (const editor of ['vscode', 'zed'] as const) {
    const { commands, options } = fixture(editor, false);

    await launchEditor(options);
    expect(commands[0]?.args).toContain(target.project);
    expect(commands[0]?.args).toContain(`${target.file}:42`);
    expect(commands[0]?.args).not.toContain('--remote');
  }

  const { commands, options } = fixture('system', false);

  await launchEditor({ ...options, platform: 'darwin' });
  expect(commands).toEqual([
    { binary: '/usr/bin/open', args: ['-b', 'com.apple.finder', target.project] },
    { binary: '/usr/bin/open', args: ['-t', target.file] },
  ]);
});

test('System default treats .command as text and never uses executable OS associations', async () => {
  const { commands, options } = fixture('system', false);
  const file = `${target.project}/run.command`;

  await launchEditor({ ...options, platform: 'darwin', target: { ...target, file } });
  expect(commands[1]).toEqual({ binary: '/usr/bin/open', args: ['-t', file] });
  commands.length = 0;
  await expect(
    launchEditor({ ...options, platform: 'linux', target: { ...target, file } }),
  ).rejects.toThrow('Choose VS Code, Zed or Herdr');
  expect(commands).toEqual([]);
});

test('existing Herdr machine labels with spaces remain one argv value', async () => {
  const { commands, options } = fixture('herdr');

  await launchEditor({
    ...options,
    preferences: {
      editor: 'herdr',
      hosts: [{ origin, ssh: 'work-alias', herdrMachine: 'iMac' }],
    },
  });
  expect(commands.map((command) => command.args.slice(0, 2))).toEqual([
    ['--machine', 'iMac'],
    ['--machine', 'iMac'],
  ]);

  for (const herdrMachine of ['', ' ', '-option', 'i\nMac', ' iMac', 'x'.repeat(101)]) {
    expect(
      z.validate(EditorPreferencesSchema, {
        editor: 'herdr',
        hosts: [{ origin, ssh: 'work-alias', herdrMachine }],
      }),
    ).toBe(false);
  }
});

test('launcher errors are reported instead of falling back to another editor or local file', async () => {
  const { commands, options } = fixture('vscode');

  await expect(
    launchEditor({
      ...options,
      run: async (command) => {
        commands.push(command);
        throw new Error('Editor unavailable');
      },
    }),
  ).rejects.toThrow('Editor unavailable');
  expect(commands).toHaveLength(1);
  await expect(
    runEditorCommand({ binary: '/definitely-not-installed/pi-editor', args: [] }),
  ).rejects.toThrow('Could not launch');
});

test('untrusted preferences, SSH options, target escapes and malformed lines are rejected', () => {
  for (const ssh of [
    '-oProxyCommand=sh',
    'host;sh',
    'host:2222',
    'ssh://user:secret@host',
    'host\nsh',
    '',
  ]) {
    expect(
      z.validate(EditorPreferencesSchema, { editor: 'vscode', hosts: [{ origin, ssh }] }),
    ).toBe(false);
  }

  expect(z.validate(EditorPreferencesSchema, { editor: 'custom command', hosts: [] })).toBe(false);
  expect(z.validate(EditorPreferencesSchema, { editor: 'vscode', hosts: [], command: 'sh' })).toBe(
    false,
  );
  expect(
    z.validate(EditorPreferencesSchema, {
      editor: 'vscode',
      hosts: [{ origin: 'https://user:secret@remote.example', ssh: 'host' }],
    }),
  ).toBe(false);
  expect(
    z.validate(EditorPreferencesSchema, { editor: 'vscode', hosts: [hosts[0], hosts[0]] }),
  ).toBe(false);

  for (const file of [
    '/etc/passwd',
    '/home/me/my project/../secret',
    '/home/me/my project/a\nfile',
    '/home/me/my project-other/file',
  ]) {
    expect(z.validate(EditorTargetSchema, { ...target, file })).toBe(false);
  }

  for (const line of [-1, 0, 1.5, Infinity, 10_000_001]) {
    expect(z.validate(EditorTargetSchema, { ...target, line })).toBe(false);
  }
});
