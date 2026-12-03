import { hostname } from 'node:os';

import { EditorPreferencesSchema, EDITORS, EditorTargetSchema } from '@visor/shared/code/editor';
import type { EditorId, EditorPreferences, EditorTarget } from '@visor/shared/code/editor';
import * as z from 'zod';

import { capture } from '~/server/processes/capture';

import { resolveEditorBinary } from './editor-binary';

const EDITOR_BINARIES: Record<EditorId, string[]> = {
  system: [],
  vscode: ['code'],
  zed: ['zed'],
  neovim: ['MultiplexerLinks'],
};

const MACOS_ONLY = new Set<EditorId>(['system', 'neovim']);

export const installedEditors = async ({
  platform = process.platform,
  resolve = resolveEditorBinary,
}: {
  platform?: NodeJS.Platform;
  resolve?: (binary: string) => Promise<string>;
} = {}): Promise<EditorId[]> => {
  const available = await Promise.all(
    EDITORS.map(async ({ id }) => {
      if (MACOS_ONLY.has(id) && platform !== 'darwin') return false;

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

type NeovimLaunch = {
  remote: boolean;
  localHost: string;
  platform: NodeJS.Platform;
  run: EditorRunner;
};

type EditorLaunchOptions = {
  origin: string;
  home: string;
  preferences: EditorPreferences;
  target: EditorTarget;
  run?: EditorRunner;
  platform?: NodeJS.Platform;
  localHost?: string;
};

const uriPath = (value: string) => value.split('/').map(encodeURIComponent).join('/');

export const runEditorCommand: EditorRunner = async ({ binary, args }) => {
  const executable = await resolveEditorBinary(binary);

  const result = await capture([executable, ...args], {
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
    throw new Error(`${binary} could not open the project. Check its installation and SSH setup.`);
  }

  return result.stdout;
};

const openSystem = async (target: EditorTarget, platform: NodeJS.Platform, run: EditorRunner) => {
  if (platform !== 'darwin') {
    throw new Error(
      'System default text-editor launching is available on macOS. Choose VS Code or Zed on this computer instead.',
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

const LINKS_LOCAL_NAMES = ['localhost', '127.0.0.1'];

const shortName = (name: string) => name.split('.')[0] ?? name;

const linkHost = (host: string | undefined, localHost: string) => {
  if (!host) {
    throw new Error(
      'This instance didn’t report its machine name. Update Visor there to open its files in Neovim.',
    );
  }

  const local = localHost.toLowerCase();

  // oxlint-disable-next-line visor/comments
  // Multiplexer Links opens a link with no host, or with one of these names, as a file on this Mac.
  if ([...LINKS_LOCAL_NAMES, local, shortName(local)].includes(host.toLowerCase())) {
    throw new Error(
      `This instance reports the name ${host}, which Multiplexer Links reads as this computer. Remote paths are never opened locally.`,
    );
  }

  return host;
};

const openNeovim = async (
  { file, line, host }: EditorTarget,
  { remote, localHost, platform, run }: NeovimLaunch,
) => {
  if (platform !== 'darwin') {
    throw new Error('Neovim opens through Multiplexer Links, which runs on macOS.');
  }

  if (!file) throw new Error('Neovim opens files, not whole projects. Choose a file instead.');

  const query: [string, string][] = [['path', file]];

  if (line !== undefined) query.push(['line', String(line)]);

  if (remote) query.push(['host', linkHost(host, localHost)]);

  const params = query.map(([key, value]) => `${key}=${encodeURIComponent(value)}`);

  await run({ binary: '/usr/bin/open', args: [`multiplexer-links://nvim?${params.join('&')}`] });
};

export const launchEditor = async ({
  origin,
  home,
  preferences,
  target,
  run = runEditorCommand,
  platform = process.platform,
  localHost = hostname(),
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
      'System default cannot open remote projects. Choose VS Code, Zed or Neovim in Settings → Editor. No files were downloaded.',
    );
  }

  if (editor === 'neovim') return openNeovim(target, { remote, localHost, platform, run });

  if (remote && !mapping) {
    throw new Error(
      'Add an SSH host for this instance in Settings → Editor. Remote paths are never opened locally.',
    );
  }

  switch (editor) {
    case 'system':
      return openSystem(target, platform, run);
    case 'vscode':
      await run(vscodeCommand(target, mapping?.ssh));

      return;
    case 'zed':
      await run(zedCommand(target, mapping?.ssh));
  }
};
