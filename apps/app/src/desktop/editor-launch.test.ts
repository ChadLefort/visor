import { expect, test } from 'bun:test';

import { EditorPreferencesSchema, EditorTargetSchema } from '@visor/shared/code/editor';
import type { EditorPreferences } from '@visor/shared/code/editor';
import * as z from 'zod';

import type { EditorCommand, EditorRunner } from './editor-command';
import { launchEditor } from './editor-launch';

const home = 'http://127.0.0.1:3141';
const origin = 'https://remote.example:3141';

const target = {
  project: '/home/me/my project',
  file: '/home/me/my project/src/a b.ts',
  line: 42,
};

const hosts = [{ origin, ssh: 'work-alias' }];

const fixture = (editor: EditorPreferences['editor'], remote = true) => {
  const commands: EditorCommand[] = [];

  const run: EditorRunner = async (command) => {
    commands.push(command);

    return '';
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

  options.preferences.hosts = [{ origin: 'https://remote.example', ssh: 'other-host' }];
  await expect(launchEditor(options)).rejects.toThrow('Add an SSH host');
  expect(commands).toEqual([]);
});

test('a saved Mac editor asks for another choice instead of doing nothing', async () => {
  for (const editor of ['system', 'neovim'] as const) {
    for (const remote of [true, false]) {
      const { commands, options } = fixture(editor, remote);

      await expect(launchEditor(options)).rejects.toThrow('Choose VS Code or Zed');
      expect(commands).toEqual([]);
    }
  }
});

test('Zed opens the selected SSH file and line without forcing a new workspace', async () => {
  const { commands, options } = fixture('zed');

  await launchEditor(options);
  await launchEditor({ ...options, target: { ...target, line: undefined } });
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

test('local launches preserve the root and file as individual arguments without a shell', async () => {
  for (const editor of ['vscode', 'zed'] as const) {
    const { commands, options } = fixture(editor, false);

    await launchEditor(options);
    expect(commands[0]?.args).toContain(target.project);
    expect(commands[0]?.args).toContain(`${target.file}:42`);
    expect(commands[0]?.args).not.toContain('--remote');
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
  expect(
    z.parse(EditorPreferencesSchema, {
      editor: 'vscode',
      hosts: [{ origin, ssh: 'work-alias', machine: 'old' }],
      command: 'sh',
    }),
  ).toEqual({ editor: 'vscode', hosts: [{ origin, ssh: 'work-alias' }] });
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

  expect(z.validate(EditorTargetSchema, { ...target, host: 'cake' })).toBe(false);

  for (const line of [-1, 0, 1.5, Infinity, 10_000_001]) {
    expect(z.validate(EditorTargetSchema, { ...target, line })).toBe(false);
  }
});
