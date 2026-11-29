import { basename } from 'node:path';

import { EditorPreferencesSchema, EDITORS, EditorTargetSchema } from '@visor/shared/code/editor';
import type { EditorId, EditorPreferences, EditorTarget } from '@visor/shared/code/editor';
import { singleQuote } from '@visor/shared/shell-quote';
import * as z from 'zod';

import { capture } from '~/server/processes/capture';

import { resolveEditorBinary } from './editor-binary';

const EDITOR_BINARIES: Record<EditorId, string[]> = {
  system: [],
  vscode: ['code'],
  zed: ['zed'],
  herdr: ['herdr', 'nvim'],
};

export const installedEditors = async ({
  platform = process.platform,
  resolve = resolveEditorBinary,
}: {
  platform?: NodeJS.Platform;
  resolve?: (binary: string) => Promise<string>;
} = {}): Promise<EditorId[]> => {
  const available = await Promise.all(
    EDITORS.map(async ({ id }) => {
      if (id === 'system') return platform === 'darwin';

      try {
        await Promise.all(EDITOR_BINARIES[id].map((binary) => resolve(binary)));

        return true;
      } catch {
        return false;
      }
    }),
  );

  return EDITORS.filter((_, index) => available[index]).map(({ id }) => id);
};

export type EditorCommand = { binary: string; args: string[] };

export type EditorRunner = (command: EditorCommand) => Promise<string>;

type EditorLaunchOptions = {
  origin: string;
  home: string;
  preferences: EditorPreferences;
  target: EditorTarget;
  run?: EditorRunner;
  platform?: NodeJS.Platform;
};

const uriPath = (value: string) => value.split('/').map(encodeURIComponent).join('/');

export const runEditorCommand: EditorRunner = async ({ binary, args }) => {
  const executable = await resolveEditorBinary(binary);

  const result = await capture([executable, ...args], {
    env: { ...process.env, HERDR_ENV: undefined, HERDR_PANE_ID: undefined },
    timeout: 15_000,
    maxBuffer: 1024 * 1024,
  }).catch(() => {
    throw new Error(`Could not launch ${binary}. Check that it is installed on this computer.`);
  });

  // Past the output limit it's stopped too, and that's a failed open rather than a slow one.
  if (result.signal !== null && !result.overLimit) {
    throw new Error(
      'The editor launcher timed out. Check the editor or SSH connection and try again.',
    );
  }

  if (!result.ok) {
    throw new Error(
      `${binary} could not open the project. Check its installation and SSH setup; for Herdr, connect the saved machine first.`,
    );
  }

  return result.stdout;
};

const paneId = (output: string) => {
  let parsed: unknown;

  try {
    parsed = JSON.parse(output);
  } catch {
    throw new Error('Herdr returned an invalid workspace response. Update Herdr and try again.');
  }

  if (parsed && typeof parsed === 'object' && 'result' in parsed) {
    const result = parsed.result;

    if (result && typeof result === 'object' && 'root_pane' in result) {
      const pane = result.root_pane;

      if (
        pane &&
        typeof pane === 'object' &&
        'pane_id' in pane &&
        typeof pane.pane_id === 'string' &&
        /^[A-Za-z0-9:_-]{1,200}$/.test(pane.pane_id)
      ) {
        return pane.pane_id;
      }
    }
  }

  throw new Error('Herdr did not return a workspace pane. Update Herdr and try again.');
};

const openSystem = async (target: EditorTarget, platform: NodeJS.Platform, run: EditorRunner) => {
  if (platform !== 'darwin') {
    throw new Error(
      'System default text-editor launching is available on macOS. Choose VS Code, Zed or Herdr on this computer instead.',
    );
  }

  await run({ binary: '/usr/bin/open', args: ['-b', 'com.apple.finder', target.project] });

  // The text-editor association never executes a .command file through its normal association.
  if (target.file) await run({ binary: '/usr/bin/open', args: ['-t', target.file] });
};

const vscodeCommand = ({ project, file, line }: EditorTarget, ssh?: string): EditorCommand => {
  if (file && /\.code-workspace$/i.test(file)) {
    throw new Error(
      'VS Code treats this file as a workspace switch. Open the whole project instead, then open the file inside the editor.',
    );
  }

  const args = ['--new-window'];

  if (ssh) {
    const authority = `ssh-remote+${ssh}`;

    args.push(
      '--remote',
      authority,
      '--folder-uri',
      `vscode-remote://${authority}${uriPath(project)}`,
    );
  } else args.push(project);

  if (file) args.push('--goto', `${file}:${line ?? 1}`);

  return { binary: 'code', args };
};

const zedCommand = ({ project, file, line }: EditorTarget, ssh?: string): EditorCommand => {
  // Zed accepts only one SSH path; let its normal open behavior choose the window for a file.
  if (ssh && file) {
    const position = line === undefined ? '' : `:${line}:1`;

    return { binary: 'zed', args: [`ssh://${ssh}${uriPath(file)}${position}`] };
  }

  const args = ['--new', ssh ? `ssh://${ssh}${uriPath(project)}` : project];

  if (file) args.push(`${file}:${line ?? 1}`);

  return { binary: 'zed', args };
};

const openHerdr = async (
  { project, file, line }: EditorTarget,
  run: EditorRunner,
  machine?: string,
) => {
  const prefix = machine ? ['--machine', machine] : [];

  const created = await run({
    binary: 'herdr',
    args: [
      ...prefix,
      'workspace',
      'create',
      '--cwd',
      project,
      '--label',
      basename(project),
      '--focus',
    ],
  });

  const id = paneId(created);

  const command = [
    'nvim',
    ...(file ? [`+${line ?? 1}`, '--', singleQuote(file)] : ['--', singleQuote(project)]),
  ].join(' ');

  await run({ binary: 'herdr', args: [...prefix, 'pane', 'run', id, command] });
};

export const launchEditor = async ({
  origin,
  home,
  preferences,
  target,
  run = runEditorCommand,
  platform = process.platform,
}: EditorLaunchOptions) => {
  if (
    !z.validate(EditorPreferencesSchema, preferences) ||
    !z.validate(EditorTargetSchema, target)
  ) {
    throw new Error('Invalid editor target or preferences.');
  }

  const remote = origin !== home;
  const mapping = remote ? preferences.hosts.find((host) => host.origin === origin) : undefined;
  const { editor } = preferences;

  if (remote && editor === 'system') {
    throw new Error(
      'System default cannot open remote projects over SSH. Choose VS Code, Zed or Herdr in Settings → Editor. No files were downloaded.',
    );
  }

  if (remote && !mapping) {
    throw new Error(
      'Add an SSH host for this instance in Settings → Editor. Remote paths are never opened locally.',
    );
  }

  if (remote && editor === 'herdr' && !mapping?.herdrMachine) {
    throw new Error(
      'Set this instance’s existing Herdr machine label in Settings → Editor. Prepare and connect it in Herdr first; Visor never installs a remote Herdr server.',
    );
  }

  switch (editor) {
    case 'system':
      return openSystem(target, platform, run);
    case 'herdr':
      return openHerdr(target, run, mapping?.herdrMachine);
    case 'vscode':
      await run(vscodeCommand(target, mapping?.ssh));

      return;
    case 'zed':
      await run(zedCommand(target, mapping?.ssh));
  }
};
