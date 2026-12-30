import { editorInfo, EditorPreferencesSchema, EditorTargetSchema } from '@visor/shared/code/editor';
import type { EditorId, EditorPreferences, EditorTarget } from '@visor/shared/code/editor';
import * as z from 'zod';

import { resolveEditorBinary } from './editor-binary';
import { runEditorCommand } from './editor-command';
import type { EditorCommand, EditorRunner } from './editor-command';
import { refuseWorkspaceFile, uriPath } from './editor-path';

export const installedEditors = async (
  resolve: (binary: string) => Promise<string> = resolveEditorBinary,
): Promise<EditorId[]> => {
  const [code, zed] = await Promise.allSettled([resolve('code'), resolve('zed')]);

  return [
    ...(code.status === 'fulfilled' ? (['vscode'] as const) : []),
    ...(zed.status === 'fulfilled' ? (['zed'] as const) : []),
  ];
};

type EditorLaunchOptions = {
  origin: string;
  home: string;
  preferences: EditorPreferences;
  target: EditorTarget;
  run?: EditorRunner;
};

const vscodeCommand = ({ project, file, line }: EditorTarget, ssh?: string): EditorCommand => {
  refuseWorkspaceFile(file);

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

export const launchEditor = async ({
  origin,
  home,
  preferences,
  target,
  run = runEditorCommand,
}: EditorLaunchOptions) => {
  if (
    !z.validate(EditorPreferencesSchema, preferences) ||
    !z.validate(EditorTargetSchema, target)
  ) {
    throw new Error('Invalid editor target or preferences.');
  }

  const { editor, hosts } = preferences;

  if (editor === 'system' || editor === 'neovim') {
    throw new Error(
      `${editorInfo(editor).name} opens projects only in the Mac app. Choose VS Code or Zed in Settings → Editor.`,
    );
  }

  const remote = origin !== home;
  const mapping = remote ? hosts.find((host) => host.origin === origin) : undefined;

  if (remote && !mapping) {
    throw new Error(
      'Add an SSH host for this instance in Settings → Editor. Remote paths are never opened locally.',
    );
  }

  const command = editor === 'vscode' ? vscodeCommand : zedCommand;

  await run(command(target, mapping?.ssh));
};
